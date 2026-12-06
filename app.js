/* =============================================================================
 * app.js — Tutor de voz con Gemini (versión corregida y autocontenida)
 * =============================================================================
 * ID del DOM requeridos:
 *   #btnHablar, #estado, #respuestaIA, #filaValidacion, #cajaSilabas,
 *   #textoSilabas, #tagIntento, #glosarioPersonal, #modalConfig (opcional),
 *   #badgeNivel (opcional)
 * ============================================================================ */

'use strict';

// -----------------------------------------------------------------------------
// 1. CONSTANTES DE CONFIGURACIÓN
// -----------------------------------------------------------------------------
const MODELO_GEMINI   = 'gemini-2.0-flash';
const ENDPOINT_GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/'
                      + MODELO_GEMINI + ':generateContent';

const NIVELES_DEFAULT = {
  1: { titulo: 'Nivel 1 · Iniciación', regla: 'una sola palabra clave simple y cotidiana', meta: 5,   tasa: 60  },
  2: { titulo: 'Nivel 2 · Básico',     regla: 'una frase corta de 2 a 4 palabras',          meta: 8,   tasa: 65  },
  3: { titulo: 'Nivel 3 · Intermedio', regla: 'una oración completa',                       meta: 10,  tasa: 70  },
  4: { titulo: 'Nivel 4 · Avanzado',   regla: 'discurso fluido y párrafos',                meta: 999, tasa: 100 }
};

// -----------------------------------------------------------------------------
// 2. ESTADO GLOBAL (persistente y compatible con otros scripts previos)
// -----------------------------------------------------------------------------
// Se usan `var` a nivel superior para que queden expuestos en `window.*`
// y sean accesibles desde cualquier otro <script> o inline handler.

var NIVELES = window.NIVELES || NIVELES_DEFAULT;
window.NIVELES = NIVELES;

var nivel = (typeof window.nivel === 'number' && window.nivel >= 1 && window.nivel <= 4)
  ? window.nivel
  : (function () {
      const n = parseInt(localStorage.getItem('tutor_nivel') || '1', 10);
      return (n >= 1 && n <= 4) ? n : 1;
    })();
window.nivel = nivel;

var numeroIntento      = (typeof window.numeroIntento === 'number') ? window.numeroIntento : 1;
var palabraEnPractica  = (typeof window.palabraEnPractica === 'string') ? window.palabraEnPractica : '';
window.numeroIntento   = numeroIntento;
window.palabraEnPractica = palabraEnPractica;

var historial = (function () {
  if (Array.isArray(window.historial)) return window.historial;
  try { return JSON.parse(localStorage.getItem('tutor_historial') || '[]'); }
  catch (_) { return []; }
})();
window.historial = historial;

var glosarioAprendido = (function () {
  if (Array.isArray(window.glosarioAprendido)) return window.glosarioAprendido;
  try { return JSON.parse(localStorage.getItem('tutor_glosario_auto') || '[]'); }
  catch (_) { return []; }
})();
window.glosarioAprendido = glosarioAprendido;

// -----------------------------------------------------------------------------
// 3. ESTADO DE GRABACIÓN
// -----------------------------------------------------------------------------
let mediaRecorder   = null;
let audioChunks     = [];
let grabando        = false;
let tipoAudioReal   = 'audio/webm';

// -----------------------------------------------------------------------------
// 4. HELPERS SEGUROS DE DOM
// -----------------------------------------------------------------------------
function $(id) { return document.getElementById(id); }

function setTexto(id, texto) {
  const el = $(id);
  if (el) el.innerText = texto;
}

function setVisible(id, visible) {
  const el = $(id);
  if (!el) return;
  el.style.display = visible ? (id === 'filaValidacion' ? 'flex' : 'block') : 'none';
}

// -----------------------------------------------------------------------------
// 5. PUENTES (por si otro script no las define)
// -----------------------------------------------------------------------------
if (typeof window.abrirConfig !== 'function') {
  window.abrirConfig = function () {
    const modal = $('modalConfig');
    if (modal) {
      modal.style.display = 'block';
    } else {
      alert('Ingresa tu clave en localStorage con la clave "gemini_key".');
    }
  };
}

if (typeof window.sincronizarGlosario !== 'function') {
  window.sincronizarGlosario = function () {
    const ta = $('glosarioPersonal');
    if (!ta) return;
    const lineas = glosarioAprendido.map(g => g.dijo + ' → ' + g.significado);
    if (lineas.length) ta.value = lineas.join('\n');
  };
}

if (typeof window.actualizarBadge !== 'function') {
  window.actualizarBadge = function () {
    const badge = $('badgeNivel') || $('nivelActual');
    if (!badge) return;
    const info = NIVELES[nivel] || NIVELES[1];
    badge.innerText = info.titulo;
  };
}

// -----------------------------------------------------------------------------
// 6. GRABACIÓN DE AUDIO
// -----------------------------------------------------------------------------
async function alternarGrabacion() {
  const key = (localStorage.getItem('gemini_key') || '').trim();
  if (!key) {
    alert('Ingresa tu clave API de Gemini en Ajustes.');
    abrirConfig();
    return;
  }

  const btn = $('btnHablar');
  if (!btn) {
    console.error('Falta #btnHablar en el DOM');
    return;
  }

  // Si el TTS está hablando, cancelamos para no mezclar con la grabación
  try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (_) {}

  if (!grabando) {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('El navegador no soporta captura de micrófono');
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      // Intentamos fijar un mimeType compatible con Gemini
      const candidatos = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4'
      ];
      let mimeElegido = '';
      if (window.MediaRecorder && typeof MediaRecorder.isTypeSupported === 'function') {
        for (const m of candidatos) {
          if (MediaRecorder.isTypeSupported(m)) { mimeElegido = m; break; }
        }
      }

      mediaRecorder = mimeElegido
        ? new MediaRecorder(stream, { mimeType: mimeElegido })
        : new MediaRecorder(stream);

      tipoAudioReal = (mediaRecorder.mimeType || mimeElegido || 'audio/webm').split(';')[0];
      audioChunks   = [];

      mediaRecorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) audioChunks.push(e.data);
      };
      mediaRecorder.onstop = procesarAudio;

      mediaRecorder.start();
      grabando = true;
      btn.classList.add('grabando');
      btn.innerText = 'DETENER Y ENVIAR';

      setTexto(
        'estado',
        numeroIntento === 2
          ? 'Intento 2: ' + palabraEnPractica
          : 'Escuchando… habla con calma'
      );
      setVisible('filaValidacion', false);

    } catch (err) {
      alert('Error de micrófono: ' + (err && err.message ? err.message : String(err)));
    }
  } else {
    try {
      if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
      if (mediaRecorder && mediaRecorder.stream) {
        mediaRecorder.stream.getTracks().forEach(t => t.stop());
      }
    } catch (err) {
      console.warn('Error deteniendo grabación:', err);
    }
    grabando = false;
    btn.classList.remove('grabando');
    btn.innerText = 'TOCAR PARA HABLAR';
    setTexto('estado', 'Analizando audio…');
  }
}

// -----------------------------------------------------------------------------
// 7. PROCESAMIENTO DE AUDIO CON GEMINI (endpoint y payload correctos)
// -----------------------------------------------------------------------------
async function procesarAudio() {
  if (!audioChunks.length) {
    setTexto('estado', 'No se capturó audio. Inténtalo de nuevo.');
    return;
  }

  const blob   = new Blob(audioChunks, { type: tipoAudioReal });
  const reader = new FileReader();
  reader.readAsDataURL(blob);

  reader.onloadend = async () => {
    const base64Audio = (reader.result || '').toString().split(',')[1] || '';
    if (!base64Audio) {
      setTexto('estado', 'Error leyendo el audio.');
      return;
    }

    const mimeLimpio = (tipoAudioReal || 'audio/webm').split(';')[0] || 'audio/webm';
    const key        = (localStorage.getItem('gemini_key') || '').trim();
    const objetivos  = localStorage.getItem('tutor_objetivos') || 'mejorar claridad del habla';

    const glosarioEl = $('glosarioPersonal');
    const glosario   = glosarioEl ? glosarioEl.value : '';

    const info = NIVELES[nivel] || NIVELES[1];

    const intentoTxt = (numeroIntento === 2)
      ? 'INTENTO 2 de 2 para "' + palabraEnPractica + '". NO pidas tercer intento: deja palabra_silabas vacío.'
      : 'INTENTO 1. Elige como máximo UNA palabra clave acorde a: ' + info.regla + '.';

    const prompt =
      'Eres un tutor en ESPAÑOL para una persona con ECNE (disartria). ' +
      'NIVEL ACTUAL: ' + info.titulo + '. ' +
      'OBJETIVOS: ' + objetivos + '. ' +
      'GLOSARIO PERSONAL: ' + glosario + '. ' +
      intentoTxt + ' ' +
      'REGLAS: Sin condescendencia ni elogios vacíos. Responde primero el tema con rigor real sin infantilizar. ' +
      'Devuelve SOLO JSON válido, sin markdown, con estas claves exactas: ' +
      '{"entendido":"","respuesta":"","palabra_silabas":"","observacion_tecnica":""}';

    try {
      const res = await fetch(ENDPOINT_GEMINI, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key
        },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeLimpio, data: base64Audio } }
            ]
          }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.4
          }
        })
      });

      if (!res.ok) {
        const errTxt = await res.text().catch(() => '');
        throw new Error('HTTP ' + res.status + (errTxt ? ' — ' + errTxt.slice(0, 300) : ''));
      }

      const data = await res.json();
      if (data.error) throw new Error(data.error.message || 'Error de la API');

      const candidates = data.candidates;
      if (!Array.isArray(candidates) || candidates.length === 0) {
        throw new Error('Respuesta sin candidates');
      }
      const cand = candidates[0];
      if (cand.finishReason && cand.finishReason !== 'STOP' && cand.finishReason !== 'MAX_TOKENS') {
        throw new Error('Respuesta bloqueada o incompleta: ' + cand.finishReason);
      }

      const parts = cand.content && cand.content.parts;
      if (!Array.isArray(parts) || parts.length === 0) {
        throw new Error('Respuesta sin parts');
      }

      const salidaTexto = parts.map(p => p.text || '').join('').trim();
      if (!salidaTexto) throw new Error('Respuesta vacía del modelo');

      // El modelo puede devolver ```json ... ``` pese a responseMimeType
      const limpioJson = salidaTexto
        .replace(/^```(?:json)?/i, '')
        .replace(/```$/i, '')
        .trim();

      let resultado;
      try {
        resultado = JSON.parse(limpioJson);
      } catch (_) {
        // Fallback: extraer el primer objeto JSON del texto
        const m = limpioJson.match(/\{[\s\S]*\}/);
        if (!m) throw new Error('El modelo no devolvió JSON válido');
        resultado = JSON.parse(m[0]);
      }

      mostrarResultado(resultado);

    } catch (error) {
      console.error(error);
      setTexto('estado', 'Error: ' + (error && error.message ? error.message : String(error)));
    }
  };
}

// -----------------------------------------------------------------------------
// 8. MOSTRAR RESULTADO Y LÓGICA DE PRÁCTICA
// -----------------------------------------------------------------------------
function mostrarResultado(res) {
  if (!res || typeof res !== 'object') {
    setTexto('estado', 'Respuesta inválida del modelo.');
    return;
  }

  const entendido       = (res.entendido || '').toString();
  const respuesta       = (res.respuesta || '').toString();
  const palabraSilabas  = (res.palabra_silabas || '').toString();
  const observacion     = (res.observacion_tecnica || '').toString();

  setTexto(
    'estado',
    entendido ? 'Entendí: "' + entendido + '"' : 'No pude entender con claridad.'
  );

  const respEl = $('respuestaIA');
  if (respEl) respEl.innerText = respuesta;

  const caja = $('cajaSilabas');

  if (palabraSilabas.trim() !== '' && numeroIntento === 1) {
    palabraEnPractica = palabraSilabas.toUpperCase();
    window.palabraEnPractica = palabraEnPractica;
    setTexto('textoSilabas', palabraEnPractica);
    setTexto('tagIntento', 'Intento 1 de 2');
    if (caja) caja.style.display = 'block';
  } else {
    if (caja) caja.style.display = 'none';
    palabraEnPractica = '';
    window.palabraEnPractica = '';
    numeroIntento = 1;
    window.numeroIntento = 1;
  }

  setVisible('filaValidacion', true);

  if (respuesta) hablarTexto(respuesta);

  window.ultimaInteraccion = {
    fecha:    new Date().toLocaleDateString(),
    nivel:    nivel,
    entendido: entendido,
    palabra:  palabraSilabas,
    nota:     observacion,
    acierto:  null
  };
}

function registrarValidacion(acierto) {
  acierto = !!acierto;

  if (window.ultimaInteraccion) {
    window.ultimaInteraccion.acierto = acierto;
    historial.push(window.ultimaInteraccion);

    try {
      localStorage.setItem('tutor_historial', JSON.stringify(historial));
    } catch (e) {
      console.warn('No se pudo guardar historial:', e);
    }

    if (acierto && window.ultimaInteraccion.palabra) {
      const limpio  = window.ultimaInteraccion.palabra.replace(/-/g, '').toLowerCase();
      const yaExiste = glosarioAprendido.some(g => g.significado === limpio);
      if (!yaExiste && limpio.length > 2) {
        glosarioAprendido.push({
          dijo:        window.ultimaInteraccion.entendido,
          significado: limpio
        });
        try {
          localStorage.setItem('tutor_glosario_auto', JSON.stringify(glosarioAprendido));
        } catch (e) {
          console.warn('No se pudo guardar glosario:', e);
        }
        sincronizarGlosario();
      }
    }

    verificarAscenso();
    window.ultimaInteraccion = null;
  }

  setVisible('filaValidacion', false);

  if (!acierto && palabraEnPractica !== '' && numeroIntento === 1) {
    numeroIntento = 2;
    window.numeroIntento = 2;
    setTexto('tagIntento', 'Intento 2 de 2 (último)');
    setTexto('estado', 'Toca el botón azul para el intento 2: ' + palabraEnPractica);
  } else {
    numeroIntento = 1;
    palabraEnPractica = '';
    window.numeroIntento = 1;
    window.palabraEnPractica = '';
    setVisible('cajaSilabas', false);
    setTexto('estado', acierto ? 'Guardado en progreso.' : 'Listo para continuar.');
  }
}

function verificarAscenso() {
  if (nivel >= 4) return;
  const req = NIVELES[nivel];
  if (!req) return;

  const delNivel = historial.filter(h => h.nivel === nivel && h.acierto !== null);
  if (delNivel.length < req.meta) return;

  const recientes = delNivel.slice(-req.meta);
  const aciertos  = recientes.filter(h => h.acierto === true).length;
  const tasa      = (aciertos / req.meta) * 100;

  if (tasa >= req.tasa) {
    nivel += 1;
    window.nivel = nivel;
    try { localStorage.setItem('tutor_nivel', String(nivel)); } catch (_) {}
    actualizarBadge();
    const nuevoTitulo = (NIVELES[nivel] && NIVELES[nivel].titulo) || ('nivel ' + nivel);
    alert('¡Avance de nivel! Pasas al ' + nuevoTitulo);
  }
}

// -----------------------------------------------------------------------------
// 9. SÍNTESIS DE VOZ
// -----------------------------------------------------------------------------
function hablarTexto(texto) {
  try {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const voz  = new SpeechSynthesisUtterance(texto);
    voz.lang   = 'es-ES';
    voz.rate   = 0.95;
    window.speechSynthesis.speak(voz);
  } catch (e) {
    console.warn('TTS no disponible:', e);
  }
}