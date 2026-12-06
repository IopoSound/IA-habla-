let historial = JSON.parse(localStorage.getItem('tutor_historial') || '[]');
let nivel = parseInt(localStorage.getItem('tutor_nivel') || '1', 10);
let glosarioAprendido = JSON.parse(localStorage.getItem('tutor_glosario_auto') || '[]');
let palabraEnPractica = '';
let numeroIntento = 1;

const NIVELES = {
  1: { titulo: 'Nivel 1: Palabras Base', regla: 'Palabras de 2 silabas con P, B, M, T, D, L. Separa en silabas.', meta: 15, tasa: 75 },
  2: { titulo: 'Nivel 2: Palabras Largas', regla: 'Palabras de 3-4 silabas y L, N, S, R suave. Pide ritmo pausado.', meta: 20, tasa: 75 },
  3: { titulo: 'Nivel 3: Silabas Trabadas', regla: 'Grupos PR, BR, TR, CL, GL y R fuerte. Da pista de lengua o labios.', meta: 25, tasa: 80 },
  4: { titulo: 'Nivel 4: Oraciones', regla: 'Evalua frase completa y fuerza al final de la oracion.', meta: 999, tasa: 85 }
};

window.onload = () => {
  document.getElementById('apiKey').value = localStorage.getItem('gemini_key') || '';
  document.getElementById('nivelActual').value = nivel;
  const obj = localStorage.getItem('tutor_objetivos');
  if (obj) document.getElementById('objetivosHabla').value = obj;
  sincronizarGlosario();
  actualizarBadge();
  actualizarEstadisticas();
};

function actualizarBadge() {
  document.getElementById('badgeNivel').innerText = NIVELES[nivel].titulo;
}

function sincronizarGlosario() {
  const manual = localStorage.getItem('tutor_glosario_manual') || '';
  const auto = glosarioAprendido.map(i => i.dijo + ' -> ' + i.significado).join('\n');
  document.getElementById('glosarioPersonal').value = manual || auto;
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
  actualizarBadge();
  cerrarConfig();
}

function actualizarEstadisticas() {
  const total = historial.length;
  if (total === 0) return;
  const aciertos = historial.filter(h => h.acierto === true).length;
  const pct = Math.round((aciertos / total) * 100);
  const notas = historial.slice(-4).map(h => '[N' + h.nivel + '] ' + (h.nota || 'OK')).join('<br>');
  document.getElementById('panelEstadisticas').innerHTML =
    '<strong>Nivel:</strong> ' + NIVELES[nivel].titulo + '<br>' +
    '<strong>Total:</strong> ' + total + ' | <strong>Acierto:</strong> ' + pct + '%<br>' + notas;
}

function exportarProgreso() {
  const datos = { nivel, glosarioAprendido, historial };
  const blob = new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'progreso-habla.json';
  a.click();
}
