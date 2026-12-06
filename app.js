let mediaRecorder;
let audioChunks = [];
let grabando = false;
let historial = JSON.parse(localStorage.getItem('tutor_historial') || '[]');

window.onload = () => {
  document.getElementById('apiKey').value = localStorage.getItem('gemini_key') || '';
  const objGuardado = localStorage.getItem('tutor_objetivos');
  if (objGuardado) document.getElementById('objetivosHabla').value = objGuardado;
  document.getElementById('glosarioPersonal').value = localStorage.getItem('tutor_glosario') || '';
  actualizarEstadisticas();
};

function abrirConfig() {
  actualizarEstadisticas();
  document.getElementById('modalConfig').style.display = 'block';
}

function cerrarConfig() {
  document.getElementById('modalConfig').style.display = 'none';
}

function guardarConfig() {
  localStorage.setItem('gemini_key', document.getElementById('apiKey').value.trim());
  localStorage.setItem('tutor_objetivos', document.getElementById('objetivosHabla').value.trim());
  localStorage.setItem('tutor_glosario', document.getElementById('glosarioPersonal').value.trim());
  cerrarConfig();
}

async function alternarGrabacion() {
  const key = localStorage.getItem('gemini_key');
  if (!key) {
    alert('Primero ingresa tu clave API gratuita de Gemini en Ajustes.');
    abrirConfig();
    return;
  }

  const btn = document.getElementById('btnHablar');
  const estado = document.getElementById('estado');

  if (!grabando) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorder = new MediaRecorder(stream);
      audioChunks = [];

      mediaRecorder.ondataavailable = e => {
        if (e.data.size > 0) audioChunks.push(e.data);
      };
      mediaRecorder.onstop = procesarAudio;

      mediaRecorder.start();
      grabando = true;
      btn.classList.add('grabando');
      btn.innerText = '⏹️ TOCAR PARA ENVIAR';
      estado.innerText = 'Escuchando... habla con calma';
      document.getElementById('filaValidacion').style.display = 'none';
    } catch (err) {
      alert('Error al acceder al micrófono: ' + err.message);
    }
  } else {
    mediaRecorder.stop();
    mediaRecorder.stream.getTracks().forEach(t => t.stop());
    grabando = false;
    btn.classList.remove('grabando');
    btn.innerText = '🎙️ TOCAR PARA HABLAR';
    estado.innerText = 'Analizando audio...';
  }
}

async function procesarAudio() {
  const blob = new Blob(audioChunks, { type: 'audio/webm' });
  const reader = new FileReader();
  reader.readAsDataURL(blob);

  reader.onloadend = async () => {
    const base64Audio = reader.result.split(',')[1];
    const key = localStorage.getItem('gemini_key');
    const objetivos = localStorage.getItem('tutor_objetivos');
    const glosario = localStorage.getItem('tutor_glosario');

    const promptSistema = `Eres un tutor pedagógico y fuente de conocimiento real en ESPAÑOL para un usuario con ECNE (disartria).
REGLAS ESTRICTAS:
1. Escucha el audio en español con atención. Usa este glosario personal como referencia: [${glosario}].
2. Contexto y objetivos: [${objetivos}].
3. CERO CONDENSCENDENCIA: No uses frases vacías como "¡Qué campeón!" o "¡Excelente!" si hubo dificultad. Sé respetuoso, claro, directo y objetivo.
4. Responde primero a la pregunta o tema que propuso el usuario con información real, precisa y bien explicada.
5. Si detectaste alguna palabra difícil o mal articulada en su audio, elige UNA sola palabra clave para practicar y sepárala en sílabas con guiones.
6. Devuelve ÚNICAMENTE un objeto JSON válido con esta estructura exacta (sin markdown):
{
  "entendido": "Lo que entendiste que dijo el usuario",
  "respuesta": "Tu respuesta informativa + indicación breve y objetiva sobre cómo mejorar la articulación de la palabra clave",
  "palabra_silabas": "PA-LA-BRA (o vacío si todo fue totalmente claro)",
  "observacion_tecnica": "Breve nota interna de qué fonema costó"
}`;

    try {
      const url = 'https://googleapis.com' + key;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: promptSistema },
              { inline_data: { mime_type: 'audio/webm', data: base64Audio } }
            ]
          }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      });

      const data = await res.json();
      const textoJson = data.candidates[0].content.parts[0].text;
      const resultado = JSON.parse(textoJson);
      mostrarResultado(resultado);
    } catch (error) {
      document.getElementById('estado').innerText = 'Error de conexión o clave API.';
      console.error(error);
    }
  };
}

function mostrarResultado(res) {
  document.getElementById('estado').innerText = 'Entendí: "' + res.entendido + '"';
  document.getElementById('respuestaIA').innerText = res.respuesta;

  const cajaSilabas = document.getElementById('cajaSilabas');
  if (res.palabra_silabas && res.palabra_silabas.trim() !== '') {
    document.getElementById('textoSilabas').innerText = res.palabra_silabas.toUpperCase();
    cajaSilabas.style.display = 'block';
  } else {
    cajaSilabas.style.display = 'none';
  }

  document.getElementById('filaValidacion').style.display = 'flex';
  hablarTexto(res.respuesta);

  window.ultimaInteraccion = {
    fecha: new Date().toLocaleDateString(),
    entendido: res.entendido,
    palabra: res.palabra_silabas,
    nota: res.observacion_tecnica,
    acierto: null
  };
}

function registrarValidacion(acierto) {
  if (window.ultimaInteraccion) {
    window.ultimaInteraccion.acierto = acierto;
    historial.push(window.ultimaInteraccion);
    localStorage.setItem('tutor_historial', JSON.stringify(historial));
    window.ultimaInteraccion = null;
  }
  document.getElementById('filaValidacion').style.display = 'none';
  document.getElementById('estado').innerText = acierto
    ? 'Comprensión confirmada y guardada en progreso.'
    : 'Marcado para repetir. Toca el botón azul cuando estés listo.';
}

function hablarTexto(texto) {
  window.speechSynthesis.cancel();
  const voz = new SpeechSynthesisUtterance(texto);
  voz.lang = 'es-ES';
  voz.rate = 0.95;
  window.speechSynthesis.speak(voz);
}

function actualizarEstadisticas() {
  const total = historial.length;
  if (total === 0) return;
  const aciertos = historial.filter(h => h.acierto === true).length;
  const porcentaje = Math.round((aciertos / total) * 100);
  const ultimasNotas = historial.slice(-3).map(h => '• ' + h.fecha + ': ' + (h.nota || 'Sin observaciones')).join('<br>');

  document.getElementById('panelEstadisticas').innerHTML =
    '<strong>Progreso registrado:</strong><br>' +
    'Interacciones totales: ' + total + ' | Comprensión al 1er intento: ' + porcentaje + '%<br><br>' +
    '<strong>Últimas observaciones fonéticas:</strong><br>' + ultimasNotas;
}
