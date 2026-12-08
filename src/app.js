// Carcasa de la app: enrutador por hash, inicio, sesiones, pantalla final.
// Sin servidor: todo corre y se guarda en el dispositivo.
import * as store from './store.js';
import { esc, ir } from './util.js';
import { vistaInicioM1, vistaPregunta, vistaRevisar, vistaResultado, vistaCasos, vistaCaso, htmlResultado } from './m1/ui.js';

export const VERSION = '0.1.0 · etapa 1';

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
    <div class="tarjeta modulo inactivo" aria-disabled="true">
      <span class="mod-id">M2·M3</span>
      <span><b>Captura y análisis ocular</b><br><small>Etapa 2 · aún no disponible</small></span>
    </div>
    ${actual ? `<a class="tarjeta modulo" href="#/final/${encodeURIComponent(actual.id)}">
      <span class="mod-id">⧉</span>
      <span><b>Pantalla final</b><br><small>Sesión ${esc(actual.participante)}</small></span></a>` : ''}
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
        <small>${s.m1 ? 'Cuestionario completo' : 'Cuestionario en curso'}</small></div>
        <div class="fila">
          ${s.m1 ? `<a class="btn chico" href="#/m1/resultado/${encodeURIComponent(s.id)}">Ver</a>` : `<button class="btn chico" data-seguir="${esc(s.id)}">Seguir</button>`}
          <button class="btn chico peligro" data-borrar="${esc(s.id)}">Borrar</button>
        </div>
      </li>`).join('')}</ul>
      <div class="fila pie-acciones">
        <button class="btn" id="expTodo">Exportar todas</button>
        <button class="btn peligro" id="borrarTodo">Borrar todas</button>
      </div>` : '<p>No hay sesiones.</p>'}`;

  raiz.querySelectorAll('[data-seguir]').forEach((b) => b.addEventListener('click', () => {
    store.fijarActual(b.dataset.seguir);
    ir('#/m1/revisar');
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

function vistaFinal(id) {
  const s = store.sesion(id ?? store.actualId());
  if (!s) return ir('#/');
  raiz.innerHTML = `
    <h1>Resultados</h1>
    <p class="sub">${esc(s.participante)} · ${new Date(s.creado).toLocaleString('es-CL')}</p>
    <p class="nota">Dos resultados independientes. El piloto no los combina en un diagnóstico.</p>
    <div class="dos-tarjetas">
      <section class="tarjeta">
        <h2>Cuestionario</h2>
        ${s.m1 ? htmlResultado(s.m1, { compacto: true }) : '<p>Cuestionario no completado. <a href="#/m1/revisar">Completar</a></p>'}
      </section>
      <section class="tarjeta">
        <h2>Movimiento ocular</h2>
        ${s.ocular ? '' : '<p class="pendiente">Sin captura. El módulo de captura y análisis ocular llega en la etapa 2.</p>'}
      </section>
    </div>`;
}

function vistaOcular() {
  raiz.innerHTML = `<h1>Captura y análisis ocular</h1><p class="pendiente">Etapa 2: aún no disponible.</p><p><a href="#/">Volver</a></p>`;
}

function vistaAcerca() {
  raiz.innerHTML = `
    <h1>Acerca de</h1>
    <div class="tarjeta">
      <p><b>VertigoScope · piloto</b> ${VERSION}</p>
      <p>Demostrador de investigación del proyecto FONDEF IDeA I+D 2027 (U. de Chile). No es un dispositivo médico.
      Solo para voluntarios adultos sanos. Código desechable; la app definitiva será nativa.</p>
      <p>Todo se procesa y se guarda en este dispositivo. Ninguna respuesta ni video sale del teléfono.</p>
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
  [/^#\/ocular$/, vistaOcular],
  [/^#\/acerca$/, vistaAcerca],
];

function enrutar() {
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
