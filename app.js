let mediaRecorder;
let audioChunks = [];
let grabando = false;
let tipoAudioReal = 'audio/webm';

async function alternarGrabacion() {
  const key = localStorage.getItem('gemini_key');
  if (!key) {
    alert('Ingresa tu clave API de Gemini en Ajustes.');
    abrirConfig();
    return;
  }
  const btn = document.getElementById('btnHablar');
  const estado = document.getElementById('estado');

  if (!grabando) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorder = new MediaRecorder(stream);
      tipoAudioReal = mediaRecorder.mimeType || 'audio/webm';
      audioChunks = [];
      mediaRecorder.ondataavailable = e => { if (e.data.size > 0) audioChunks.push(e.data); };
      mediaRecorder.onstop = procesarAudio;
      mediaRecorder.start();
      grabando = true;
      btn.classList.add('grabando');
      btn.innerText = 'DETENER Y ENVIAR';
      estado.innerText = numeroIntento === 2 ? 'Intento 2: ' + palabraEnPractica : 'Escuchando... habla con calma';
      document.getElementById('filaValidacion').style.display = 'none';
    } catch (err) {
      alert('Error de microfono: ' + err.message);
    }
  } else {
    mediaRecorder.stop();
    mediaRecorder.stream.getTracks().forEach(t => t.stop());
    grabando = false;
    btn.classList.remove('grabando');
    btn.innerText = 'TOCAR PARA HABLAR';
    estado.innerText = 'Analizando audio...';
  }
}

async function procesarAudio() {
  const blob = new Blob(audioChunks, { type: tipoAudioReal });
  const reader = new FileReader();
  reader.readAsDataURL(blob);

  reader.onloadend = async () => {
    const base64Audio = reader.result.split(',')[1];
    const mimeLimpio = tipoAudioReal.split(';')[0];
    const key = localStorage.getItem('gemini_key').trim();
    const objetivos = localStorage.getItem('tutor_objetivos');
    const glosario = document.getElementById('glosarioPersonal').value;
    const info = NIVELES[nivel];

    const intentoTxt = numeroIntento === 2
      ? 'INTENTO 2 de 2 para ' + palabraEnPractica + '. NO pidas tercer intento, deja palabra_silabas vacio.'
      : 'INTENTO 1. Elige maximo UNA palabra clave acorde a: ' + info.regla;

    const prompt = 'Eres un tutor en ESPANOL para usuario con ECNE (disartria). ' +
      'NIVEL: ' + info.titulo + '. OBJETIVOS: ' + objetivos + '. GLOSARIO: ' + glosario + '. ' + intentoTxt + ' ' +
      'REGLAS: Sin condescendencia ni elogios vacios. Responde primero el tema con rigor real sin infantilizar. ' +
      'Devuelve SOLO JSON valido sin markdown: {"entendido":"","respuesta":"","palabra_silabas":"","observacion_tecnica":""}';

    try {
      const p1 = 'https://generativelanguage.';
      const p2 = 'https://googleapis.com';
      const res = await fetch(p1 + p2, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
          'Api-Revision': '2026-05-20'
        },
        body: JSON.stringify({
          model: 'gemini-3.5-flash-lite',
          input: [
            { type: 'text', text: prompt },
            { type: 'audio', data: base64Audio, mime_type: mimeLimpio }
          ]
        })
      });

      const data = await res.json();
      if (data.error) throw new Error(data.error.message);

      const pasoSalida = data.steps.find(s => s.type === 'model_output');
      const salidaTexto = pasoSalida.content[0].text;
      const limpioJson = salidaTexto.replace(/```json|```/g, '').trim();
      const resultado = JSON.parse(limpioJson);
      mostrarResultado(resultado);
    } catch (error) {
      document.getElementById('estado').innerText = 'Error: ' + error.message;
    }
  };
}

function mostrarResultado(res) {
  document.getElementById('estado').innerText = 'Entendi: "' + res.entendido + '"';
  document.getElementById('respuestaIA').innerText = res.respuesta;

  const caja = document.getElementById('cajaSilabas');
  if (res.palabra_silabas && res.palabra_silabas.trim() !== '' && numeroIntento === 1) {
    palabraEnPractica = res.palabra_silabas.toUpperCase();
    document.getElementById('textoSilabas').innerText = palabraEnPractica;
    document.getElementById('tagIntento').innerText = 'Intento 1 de 2';
    caja.style.display = 'block';
  } else {
    caja.style.display = 'none';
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
      const limpio = window.ultimaInteraccion.palabra.replace(/-/g, '').toLowerCase();
      if (!glosarioAprendido.some(g => g.significado === limpio) && limpio.length > 2) {
        glosarioAprendido.push({ dijo: window.ultimaInteraccion.entendido, significado: limpio });
        localStorage.setItem('tutor_glosario_auto', JSON.stringify(glosarioAprendido));
        sincronizarGlosario();
      }
    }
    verificarAscenso();
    window.ultimaInteraccion = null;
  }

  document.getElementById('filaValidacion').style.display = 'none';
  if (!acierto && palabraEnPractica !== '' && numeroIntento === 1) {
    numeroIntento = 2;
    document.getElementById('tagIntento').innerText = 'Intento 2 de 2 (ultimo)';
    document.getElementById('estado').innerText = 'Toca el boton azul para el intento 2: ' + palabraEnPractica;
  } else {
    numeroIntento = 1;
    palabraEnPractica = '';
    document.getElementById('cajaSilabas').style.display = 'none';
    document.getElementById('estado').innerText = acierto ? 'Guardado en progreso.' : 'Listo para continuar.';
  }
}

function verificarAscenso() {
  if (nivel >= 4) return;
  const delNivel = historial.filter(h => h.nivel === nivel && h.acierto !== null);
  const req = NIVELES[nivel];
  if (delNivel.length >= req.meta) {
    const recientes = delNivel.slice(-req.meta);
    const aciertos = recientes.filter(h => h.acierto === true).length;
    if (Math.round((aciertos / req.meta) * 100) >= req.tasa) {
      nivel += 1;
      localStorage.setItem('tutor_nivel', nivel);
      actualizarBadge();
      alert('Avance de nivel: pasas al ' + NIVELES[nivel].titulo);
    }
  }
}

function hablarTexto(texto) {
  window.speechSynthesis.cancel();
  const voz = new SpeechSynthesisUtterance(texto);
  voz.lang = 'es-ES';
  voz.rate = 0.95;
  window.speechSynthesis.speak(voz);
}
