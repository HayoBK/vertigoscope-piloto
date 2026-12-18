// Carcasa de la app: enrutador por hash, inicio, sesiones, pantalla final.
// Sin servidor: todo corre y se guarda en el dispositivo.
import * as store from './store.js';
import { esc, ir } from './util.js';
import { vistaInicioM1, vistaPregunta, vistaRevisar, vistaResultado, vistaCasos, vistaCaso, htmlResultado } from './m1/ui.js';
import { vistaM2, vistaPantalla, vistaAuto, vistaEncuadreAuto, vistaOperador, vistaImportar, vistaCaptura, limpiarM2 } from './m2/ui.js';
import { vistaAnalisis, limpiarM3 } from './m3/ui.js';
import { vistaDemo, vistaVivo, vistaExportar, limpiarDemo } from './demo/ui.js';
import { CASOS } from './m1/casos.js';
import { pantallaGuardada } from './m2/ui.js';

export const VERSION = '0.3.3 · textos sin lenguaje diagnóstico';

const raiz = document.getElementById('vista');

function vistaInicio() {
  const actual = store.sesion(store.actualId());
  const n = store.sesiones().length;
  raiz.innerHTML = `
    <h1>VertigoScope <span class="ver">piloto</span></h1>
    <p class="sub">Demostrador de los componentes: cuestionario y movimiento ocular, cada uno por separado.</p>
    <a class="tarjeta modulo" href="#/m1">
      <span class="mod-id">M1</span>
      <span><b>Cuestionario</b><br><small>41 preguntas · scores por diagnóstico · bandera de cautela</small></span>
    </a>
    <a class="tarjeta modulo" href="#/m2">
      <span class="mod-id">M2·M3</span>
      <span><b>Movimiento ocular</b><br><small>Captura guiada, modo operador o video importado · análisis en el dispositivo</small></span>
    </a>
    <a class="tarjeta modulo" href="#/demo">
      <span class="mod-id">◉</span>
      <span><b>Modo demostración</b><br><small>Superposición en vivo · exportar video anotado</small></span>
    </a>
    ${actual ? `<a class="tarjeta modulo" href="#/final/${encodeURIComponent(actual.id)}">
      <span class="mod-id">⧉</span>
      <span><b>Pantalla final</b><br><small>Sesión ${esc(actual.participante)}</small></span></a>` : ''}
    <a class="tarjeta modulo" href="#/recorrido">
      <span class="mod-id">▶</span>
      <span><b>Recorrido de demostración</b><br><small>Cuestionario de ejemplo → registro de los ojos (~40 s) → resultado</small></span>
    </a>
    <div class="fila enlaces">
      <a href="#/sesiones">Sesiones guardadas (${n})</a>
      <a href="#/casos">Casos de prueba</a>
      <a href="#/acerca">Acerca de</a>
    </div>`;
}

function vistaSesiones() {
  const lista = store.sesiones();
  raiz.innerHTML = `
    <h1>Sesiones guardadas</h1>
    <p class="sub">Solo en este dispositivo. Exportar descarga un JSON.</p>
    ${lista.length ? `<ul class="lista-sesiones">${lista.map((s) => `
      <li>
        <div><b>${esc(s.participante)}</b> <small>${new Date(s.creado).toLocaleString('es-CL')}</small><br>
        <small>${s.m1 ? 'Cuestionario completo' : Number.isInteger(s.respuestas?.edad) ? 'Cuestionario en curso' : 'Sin cuestionario'}${s.ocular ? ' · análisis ocular' : ''}</small></div>
        <div class="fila">
          <a class="btn chico" href="#/final/${encodeURIComponent(s.id)}">Ver</a>
          ${s.m1 ? '' : `<button class="btn chico" data-seguir="${esc(s.id)}">Usar</button>`}
          <button class="btn chico peligro" data-borrar="${esc(s.id)}">Borrar</button>
        </div>
      </li>`).join('')}</ul>
      <div class="fila pie-acciones">
        <button class="btn" id="expTodo">Exportar todas</button>
        <button class="btn peligro" id="borrarTodo">Borrar todas</button>
      </div>` : '<p>No hay sesiones.</p>'}`;

  raiz.querySelectorAll('[data-seguir]').forEach((b) => b.addEventListener('click', () => {
    store.fijarActual(b.dataset.seguir);
    ir('#/');
  }));
  // Borrado en dos toques, sin diálogos del navegador.
  const confirmar = (btn, accion) => {
    if (btn.dataset.armado) return accion();
    btn.dataset.armado = '1';
    btn.textContent = '¿Seguro? Toque otra vez';
    setTimeout(() => { delete btn.dataset.armado; btn.textContent = btn.id === 'borrarTodo' ? 'Borrar todas' : 'Borrar'; }, 3000);
  };
  raiz.querySelectorAll('[data-borrar]').forEach((b) => b.addEventListener('click', () =>
    confirmar(b, () => { store.borrarSesion(b.dataset.borrar); vistaSesiones(); })));
  raiz.querySelector('#borrarTodo')?.addEventListener('click', (ev) =>
    confirmar(ev.currentTarget, () => { store.borrarTodo(); vistaSesiones(); }));
  raiz.querySelector('#expTodo')?.addEventListener('click', () =>
    store.descargarJSON(`vertigoscope_sesiones_${new Date().toISOString().slice(0, 10)}.json`, lista));
}

// ---------------------------------------------------------------------------
// Recorrido de demostración: siempre el mismo camino, para grabar la pantalla.
// Cuestionario con las respuestas de un caso de prueba (no de la persona grabada),
// autograbación corta (calibración + franjas horizontales a 20 °/s) y pantalla final.
// ---------------------------------------------------------------------------
export const CASO_DEMO = 'vppb';

function sesionDemo() {
  const s = store.sesion(store.actualId());
  return s?.demo ? s : null;
}

function nuevaDemo() {
  for (const v of store.sesiones().filter((x) => x.demo)) store.borrarSesion(v.id);
  const caso = CASOS.find((c) => c.id === CASO_DEMO);
  const s = store.nuevaSesion({ participante: 'DEMO', edad: caso.respuestas.edad, sexo: caso.respuestas.sexo, origen: 'demostracion' });
  s.demo = { caso: caso.id, titulo: caso.titulo };
  s.respuestas = { ...caso.respuestas };
  store.guardarSesion(s);
  return s;
}

function vistaRecorrido() {
  const s = sesionDemo();
  const p = pantallaGuardada();
  const paso = (n, hecho, titulo, texto, href, boton) => `
    <section class="tarjeta">
      <div class="fila" style="justify-content:space-between"><b>${n}. ${titulo}</b><span class="pill ${hecho ? 'alta' : 'baja'}">${hecho ? 'Listo' : 'Pendiente'}</span></div>
      <p><small>${texto}</small></p>
      ${href ? `<a class="btn ${hecho ? '' : 'primario'}" href="${href}">${boton}</a>` : ''}
    </section>`;
  raiz.innerHTML = `
    <div class="solo-operador">Demostrador de investigación · no es un dispositivo médico</div>
    <h1>Recorrido de demostración</h1>
    <p class="sub">Siempre el mismo camino, para mostrarlo o grabar la pantalla. El cuestionario usa las respuestas del caso de prueba
    «${esc(CASOS.find((c) => c.id === CASO_DEMO).titulo)}», no las de la persona que se graba; los dos resultados no se combinan.</p>
    ${p ? '' : '<div class="aviso">Antes de empezar: <a href="#/m2/pantalla">medir la pantalla</a> con una tarjeta (una sola vez por equipo).</div>'}
    <div class="fila pie-acciones"><button class="btn ${s ? '' : 'primario'}" id="nueva">${s ? 'Empezar de nuevo' : 'Empezar'}</button></div>
    ${s ? `
      ${paso(1, !!s.m1, 'Cuestionario de ejemplo', 'Revise las respuestas precargadas y toque «Calcular resultado».', s.m1 ? `#/m1/resultado/${encodeURIComponent(s.id)}` : '#/m1/revisar', s.m1 ? 'Ver resultado' : 'Abrir el cuestionario')}
      ${paso(2, !!s.ocular, 'Registro de los ojos', 'Teléfono horizontal, apoyado, a ~30 cm. Calibración con 5 puntos y franjas hacia la izquierda y la derecha (~40 s). Luego «Analizar».', s.ocular ? `#/m3/${encodeURIComponent(s.ocular.capturaId)}` : (s.m1 ? '#/m2/auto' : null), s.ocular ? 'Ver análisis' : 'Ir a la captura')}
      ${paso(3, !!(s.m1 && s.ocular), 'Resultado', 'Los dos resultados, lado a lado.', s.m1 && s.ocular ? `#/final/${encodeURIComponent(s.id)}` : null, 'Pantalla final')}` : ''}`;
  raiz.querySelector('#nueva').addEventListener('click', () => {
    nuevaDemo();
    ir('#/m1/revisar');
  });
}

function vistaFinal(id) {
  const s = store.sesion(id ?? store.actualId());
  if (!s) return ir('#/');
  raiz.innerHTML = `
    <h1>Resultados</h1>
    <p class="sub">${esc(s.participante)} · ${new Date(s.creado).toLocaleString('es-CL')}</p>
    ${s.demo ? `<div class="solo-operador">Recorrido de demostración · cuestionario de ejemplo («${esc(s.demo.titulo)}»), no de la persona grabada</div>` : ''}
    <p class="nota">Dos resultados independientes. El piloto no los combina en un diagnóstico.</p>
    <div class="dos-tarjetas">
      <section class="tarjeta">
        <h2>Cuestionario</h2>
        ${s.m1 ? htmlResultado(s.m1, { compacto: true }) : `<p>Cuestionario no completado. <a href="${Number.isInteger(s.respuestas?.edad) ? '#/m1/revisar' : '#/m1'}">Completar</a></p>`}
      </section>
      <section class="tarjeta">
        <h2>Movimiento ocular</h2>
        ${s.ocular ? htmlOcular(s.ocular) : '<p class="pendiente">Sin captura analizada. <a href="#/m2">Ir a captura</a></p>'}
      </section>
    </div>`;
}

function htmlOcular(o) {
  const n = o.bloques.filter((b) => b.analizable).length;
  return `
    <p class="nota">${esc({ autograbacion: 'Autograbación', operador: 'Operador', importado: 'Video importado' }[o.modo] ?? o.modo)} ·
      ${Number.isFinite(o.fpsVideo) ? `${o.fpsVideo.toFixed(0)} cuadros/s` : ''} · ${esc(o.calibracion)} · ${n} de ${o.bloques.length} bloques analizables</p>
    <table class="tabla-res"><thead><tr><th>Bloque</th><th>Resultado</th><th>Calidad</th></tr></thead><tbody>
      ${o.bloques.map((b) => `<tr><td>${esc(String(b.bloque).replace(/:.*$/, ''))}</td><td>${esc(b.resultado)}</td><td><span class="pill ${b.analizable ? 'alta' : 'intermedia'}">${esc(b.calidad)}</span></td></tr>`).join('')}
    </tbody></table>
    <p><a href="#/m3/${encodeURIComponent(o.capturaId)}">Ver trazados</a></p>`;
}

function vistaAcerca() {
  raiz.innerHTML = `
    <h1>Acerca de</h1>
    <div class="tarjeta">
      <p><b>VertigoScope · piloto</b> ${VERSION}</p>
      <p>Demostrador de investigación del proyecto FONDEF IDeA I+D 2027 (U. de Chile). No es un dispositivo médico.
      Solo para voluntarios adultos sanos. Código desechable; la app definitiva será nativa.</p>
      <p>Todo se procesa y se guarda en este dispositivo. Ninguna respuesta ni video sale del teléfono.</p>
      <p>M2 graba con la cámara del equipo (MediaRecorder) y M3 analiza el video ya grabado con MediaPipe Face
      Landmarker (iris), incluido en la app: no se descarga nada en el momento del análisis.</p>
      <p>M1 implementa el score clínico publicado (Otology &amp; Neurotology, ON-26-496R1, Supplementary Table S4)
      con la codificación de las Tablas S1 y S8.</p>
    </div>`;
}

const RUTAS = [
  [/^#?\/?$/, vistaInicio],
  [/^#\/m1$/, () => vistaInicioM1(raiz)],
  [/^#\/m1\/p\/(\d+)$/, (n) => vistaPregunta(raiz, parseInt(n, 10))],
  [/^#\/m1\/revisar$/, () => vistaRevisar(raiz)],
  [/^#\/m1\/resultado(?:\/(.+))?$/, (id) => vistaResultado(raiz, id && decodeURIComponent(id))],
  [/^#\/casos$/, () => vistaCasos(raiz)],
  [/^#\/casos\/(.+)$/, (id) => vistaCaso(raiz, id)],
  [/^#\/sesiones$/, vistaSesiones],
  [/^#\/final(?:\/(.+))?$/, (id) => vistaFinal(id && decodeURIComponent(id))],
  [/^#\/m2$/, () => vistaM2(raiz)],
  [/^#\/m2\/pantalla$/, () => vistaPantalla(raiz)],
  [/^#\/m2\/auto$/, () => vistaAuto(raiz)],
  [/^#\/m2\/auto\/encuadre$/, () => vistaEncuadreAuto(raiz)],
  [/^#\/m2\/operador$/, () => vistaOperador(raiz)],
  [/^#\/m2\/importar$/, () => vistaImportar(raiz)],
  [/^#\/m2\/captura\/(.+)$/, (id) => vistaCaptura(raiz, decodeURIComponent(id))],
  [/^#\/m3\/(.+)$/, (id) => vistaAnalisis(raiz, decodeURIComponent(id))],
  [/^#\/demo$/, () => vistaDemo(raiz)],
  [/^#\/demo\/vivo$/, () => vistaVivo(raiz)],
  [/^#\/demo\/exportar\/(.+)$/, (id) => vistaExportar(raiz, decodeURIComponent(id))],
  [/^#\/recorrido$/, vistaRecorrido],
  [/^#\/acerca$/, vistaAcerca],
];

function enrutar() {
  limpiarM2();
  limpiarM3();
  limpiarDemo();
  const h = location.hash || '#/';
  for (const [re, fn] of RUTAS) {
    const m = h.match(re);
    if (m) {
      fn(...m.slice(1));
      window.scrollTo(0, 0);
      return;
    }
  }
  vistaInicio();
}

window.addEventListener('hashchange', enrutar);
enrutar();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW no registrado', e));
}
