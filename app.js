let mediaRecorder;
let audioChunks = [];
let grabando = false;
let historial = JSON.parse(localStorage.getItem('tutor_historial') || '[]');
let nivel = parseInt(localStorage.getItem('tutor_nivel') || '1', 10);
let glosarioAprendido = JSON.parse(localStorage.getItem('tutor_glosario_auto') || '[]');
let palabraEnPractica = '';
let numeroIntento = 1;

const DESCRIPCION_NIVELES = {
  1: { titulo: 'Nivel 1: Palabras Base', regla: 'Palabras clave de 2 silabas con sonidos directos (P, B, M, T, D, L). Separa la palabra objetivo en silabas.', meta: 15, tasa: 75 },
  2: { titulo: 'Nivel 2: Palabras Largas y R suave', regla: 'Palabras de 3 o 4 silabas y sonidos L, N, S, R suave. Pide ritmo pausado silaba por silaba.', meta: 20, tasa: 75 },
  3: { titulo: 'Nivel 3: Silabas Trabadas y R fuerte', regla: 'Grupos consonanticos (PR, BR, TR, CL, GL) y R vibrante. Da una pista breve de posicion de lengua o labios.', meta: 25, tasa: 80 },
  4: { titulo: 'Nivel 4: Fluidez en Oraciones', regla: 'Evalua la claridad de la frase completa. Senala solo si el final perdio fuerza o aire.', meta: 999, tasa: 85 }
};

window.onload = () => {
  document.getElementById('apiKey').value = localStorage.getItem('gemini_key') || '';
  document.getElementById('nivelActual').value = nivel;
  const objGuardado = localStorage.getItem('tutor_objetivos');
  if (objGuardado) document.getElementById('objetivosHabla').value = objGuardado;
  sincronizarGlosarioTexto();
  actualizarBadgeNivel();
  actualizarEstadisticas();
};

function actualizarBadgeNivel() {
  document.getElementById('badgeNivel').innerText = DESCRIPCION_NIVELES[nivel].titulo;
}

function sincronizarGlosarioTexto() {
  const manual = localStorage.getItem('tutor_glosario_manual') || '';
  const autoTexto = glosarioAprendido.map(item => '• "' + item.dijo + '" -> "' + item.significado + '"').join('\n');
  document.getElementById('glosarioPersonal').value = manual || autoTexto;
}

function abrirConfig() {
  document.getElementById('nivelActual').value = nivel;
  actualizarEstadisticas();
  document.getElementById('modalConfig').style.display = 'block';
}

function cerrarConfig() {
  document.getElementById('modalConfig').style.display = 'none';
}

function guardarConfig() {
  localStorage.setItem('gemini_key', document.getElementById('apiKey').value.trim());
  nivel = parseInt(document.getElementById('nivelActual').value, 10);
  localStorage.setItem('tutor_nivel', nivel);
  localStorage.setItem('tutor_objetivos', document.getElementById('objetivosHabla').value.trim());
  localStorage.setItem('tutor_glosario_manual', document.getElementById('glosarioPersonal').value.trim());
  actualizarBadgeNivel();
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
      mediaRecorder.ondataavailable = e => { if (e.data.size > 0) audioChunks.push(e.data); };
      mediaRecorder.onstop = procesarAudio;
      mediaRecorder.start();
      grabando = true;
      btn.classList.add('grabando');
      btn.innerText = '⏹️ TOCAR PARA ENVIAR';
      estado.innerText = numeroIntento === 2 ? 'Intento 2 para: ' + palabraEnPractica + '. Habla pausado.' : 'Escuchando... habla con calma';
      document.getElementById('filaValidacion').style.display = 'none';
    } catch (err) {
      alert('Error al acceder al microfono: ' + err.message);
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
    const glosario = document.getElementById('glosarioPersonal').value;
    const infoNivel = DESCRIPCION_NIVELES[nivel];

    const contextoIntento = numeroIntento === 2
      ? 'INTENTO 2 de 2 para "' + palabraEnPractica + '". Por regla anti-fatiga NO pidas tercer intento. Valida el esfuerzo de forma neutra y deja "palabra_silabas" vacio.'
      : 'INTENTO 1. Si hay dificultad articuladora, elige UNA sola palabra clave acorde al ' + infoNivel.titulo + '.';

    const promptSistema = 'Eres un tutor pedagogico y fuente de conocimiento real en ESPANOL para un usuario con ECNE (disartria). ' +
      'NIVEL: ' + infoNivel.titulo + ' -> ' + infoNivel.regla + '. ' +
      'OBJETIVOS: [' + objetivos + ']. GLOSARIO: [' + glosario + ']. ESTADO: ' + contextoIntento + ' ' +
      'REGLAS: 1. Cero condescendencia ni elogios vacios. Tono respetuoso, directo y objetivo. ' +
      '2. Responde primero al tema propuesto con informacion real y precisa sin infantilizar. ' +
      '3. Corrige maximo UNA palabra por turno. 4. Recuerda marcar vocales con pausa si hubo atropellamiento. ' +
      'Devuelve SOLO JSON valido sin markdown: {"entendido":"","respuesta":"","palabra_silabas":"","observacion_tecnica":""}';

    try {
      const url = 'https://googleapis.com' + key;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptSistema }, { inline_data: { mime_type: 'audio/webm', data: base64Audio } }] }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      });
      const data = await res.json();
      const resultado = JSON.parse(data.candidates[0].content.parts[0].text);
      mostrarResultado(resultado);
    } catch (error) {
      document.getElementById('estado').innerText = 'Error de conexion o clave API.';
      console.error(error);
    }
  };
}

function mostrarResultado(res) {
  document.getElementById('estado').innerText = 'Entendi: "' + res.entendido + '"';
  document.getElementById('respuestaIA').innerText = res.respuesta;

  const cajaSilabas = document.getElementById('cajaSilabas');
  if (res.palabra_silabas && res.palabra_silabas.trim() !== '' && numeroIntento === 1) {
    palabraEnPractica = res.palabra_silabas.toUpperCase();
    document.getElementById('textoSilabas').innerText = palabraEnPractica;
    document.getElementById('tagIntento').innerText = 'Intento 1 de 2 — Practica esta palabra o confirma';
    cajaSilabas.style.display = 'block';
  } else {
    cajaSilabas.style.display = 'none';
    palabraEnPractica = '';
    numeroIntento = 1;
  }

  document.getElementById('filaValidacion').style.display = 'flex';
  hablarTexto(res.respuesta);

  window.ultimaInteraccion = {
    fecha: new Date().toLocaleDateString(),
    nivel: nivel,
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
    if (acierto && window.ultimaInteraccion.palabra) {
      aprenderEnGlosario(window.ultimaInteraccion.entendido, window.ultimaInteraccion.palabra);
    }
    verificarAscensoNivel();
    window.ultimaInteraccion = null;
  }

  document.getElementById('filaValidacion').style.display = 'none';

  if (!acierto && palabraEnPractica !== '' && numeroIntento === 1) {
    numeroIntento = 2;
    document.getElementById('tagIntento').innerText = 'Intento 2 de 2 (ultimo intento para evitar fatiga)';
    document.getElementById('estado').innerText = 'Toca el boton azul para el intento 2 de: ' + palabraEnPractica;
  } else {
    numeroIntento = 1;
    palabraEnPractica = '';
    document.getElementById('cajaSilabas').style.display = 'none';
    document.getElementById('estado').innerText = acierto ? 'Confirmado y guardado en progreso.' : 'Seguimos adelante. Toca el boton azul cuando quieras.';
  }
}

function aprenderEnGlosario(frase, palabraClave) {
  const limpio = palabraClave.replace(/-/g, '').toLowerCase();
  if (!glosarioAprendido.some(g => g.significado === limpio) && limpio.length > 2) {
    glosarioAprendido.push({ dijo: frase, significado: limpio });
    if (glosarioAprendido.length > 40) glosarioAprendido.shift();
    localStorage.setItem('tutor_glosario_auto', JSON.stringify(glosarioAprendido));
    sincronizarGlosarioTexto();
  }
}

function verificarAscensoNivel() {
  if (nivel >= 4) return;
  const delNivel = historial.filter(h => h.nivel === nivel && h.acierto !== null);
  const req = DESCRIPCION_NIVELES[nivel];
  if (delNivel.length >= req.meta) {
    const recientes = delNivel.slice(-req.meta);
    const aciertos = recientes.filter(h => h.acierto === true).length;
    const tasa = Math.round((aciertos / req.meta) * 100);
    if (tasa >= req.tasa) {
      nivel += 1;
      localStorage.setItem('tutor_nivel', nivel);
      actualizarBadgeNivel();
      alert('Avance de etapa: ' + tasa + '% de comprension sostenida. Pasas al ' + DESCRIPCION_NIVELES[nivel].titulo);
    }
  }
}

function actualizarEstadisticas() {
  const total = historial.length;
  if (total === 0) return;
  const aciertos = historial.filter(h => h.acierto === true).length;
  const porcentaje = Math.round((aciertos / total) * 100);
const ultimasNotas = historial.slice(-4).map(h => '• [N' + h.nivel + '] ' + h.fecha + ': ' + (h.nota || 'Sin observaciones')).join('
');
document.getElementById('panelEstadisticas').innerHTML =
'Nivel Actual: ' + DESCRIPCION_NIVELES[nivel].titulo + '
' +
'Interacciones: ' + total + ' | Comprension: ' + porcentaje + '%

' +
'Ultimas observaciones:
' + ultimasNotas;
}

function exportarProgreso() {
const datos = { fechaExportacion: new Date().toISOString(), nivelActual: nivel, glosarioAprendido: glosarioAprendido, historial: historial };
const blob = new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' });
const a = document.createElement('a');
a.href = URL.createObjectURL(blob);
a.download = 'progreso-habla-' + new Date().toISOString().slice(0, 10) + '.json';
a.click();
}

function hablarTexto(texto) {
window.speechSynthesis.cancel();
const voz = new SpeechSynthesisUtterance(texto);
voz.lang = 'es-ES';
voz.rate = 0.95;
window.speechSynthesis.speak(voz);
}



