// M2 — Pantallas de captura: inicio, tamaño de pantalla, autograbación (encuadre +
// estímulo), operador, importar video y ficha de cada captura.
import * as store from '../store.js';
import * as db from '../db.js';
import { esc, ir } from '../util.js';
import { geometria, construirSecuencia, duracionTotal, OPCIONES_COMPLETA, OPCIONES_RAPIDA, OPCIONES_PRUEBA, OPCIONES_DEMO } from './protocolo.js';
import { abrirCamara, cerrarCamara, crearGrabador, medidorFps, infoDispositivo, adivinarEquipo, extension } from './camara.js';
import { iniciarEncuadre } from './encuadre.js';
import { ejecutarSecuencia } from './estimulo.js';

export const VERSION_CAPTURA = '0.2.0';
const K_PANTALLA = 'vs.pantalla.v1';
const K_CONFIG = 'vs.captura.v1';
const TARJETA_CM = 8.56;

let limpiezas = [];
/** Libera cámara y bucles al salir de una vista de captura. */
export function limpiarM2() {
  limpiezas.forEach((f) => { try { f(); } catch { /* nada */ } });
  limpiezas = [];
}

export function pantallaGuardada() {
  try { return JSON.parse(localStorage.getItem(K_PANTALLA)); } catch { return null; }
}
function config() {
  try { return { secuencia: 'completa', equipo: adivinarEquipo(), ...JSON.parse(localStorage.getItem(K_CONFIG) ?? '{}') }; } catch { return { secuencia: 'completa', equipo: adivinarEquipo() }; }
}
function guardarConfig(c) { localStorage.setItem(K_CONFIG, JSON.stringify({ ...config(), ...c })); }

function sesionActual() { return store.sesion(store.actualId()); }

const fmtBytes = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e3)} kB`);
const fmtFecha = (s) => new Date(s).toLocaleString('es-CL');
const nombreModo = { autograbacion: 'Autograbación', operador: 'Operador', importado: 'Importado' };

// ---------------------------------------------------------------------------
// Inicio de M2
// ---------------------------------------------------------------------------
export async function vistaM2(raiz) {
  const s = sesionActual();
  const p = pantallaGuardada();
  raiz.innerHTML = `
    <h1>Movimiento ocular</h1>
    <p class="sub">Captura guiada (M2) y análisis en el dispositivo (M3). Los videos no salen de este equipo.</p>
    <div class="tarjeta">
      ${s ? `<div class="fila" style="justify-content:space-between"><div>Participante: <b>${esc(s.participante)}</b></div>
        <button class="btn chico" id="otro">Otro participante</button></div>`
      : `<form id="fp" class="fila" autocomplete="off"><label style="flex:1;margin:0">Código del participante
          <input name="participante" required maxlength="20" pattern="[A-Za-z0-9_-]+" placeholder="p. ej. V01"></label>
          <button class="btn primario" type="submit">Usar</button></form>`}
    </div>
    <div class="tarjeta ${p ? '' : 'aviso-borde'}">
      ${p ? `Pantalla medida: ${p.pxPorCm.toFixed(1)} px/cm · distancia ${p.distCm} cm.` : '<b>Falta medir la pantalla</b> (necesario para la autograbación).'}
      <a href="#/m2/pantalla">${p ? 'Volver a medir' : 'Medir ahora'}</a>
    </div>
    <a class="tarjeta modulo ${s ? '' : 'inactivo'}" href="${s ? '#/m2/auto' : '#/m2'}">
      <span class="mod-id">A</span>
      <span><b>Autograbación</b><br><small>Cámara frontal; la pantalla es el estímulo. Calibración, seguimiento, optocinético, mirada al frente y excéntrica.</small></span>
    </a>
    <a class="tarjeta modulo ${s ? '' : 'inactivo'}" href="${s ? '#/m2/operador' : '#/m2'}">
      <span class="mod-id">O</span>
      <span><b>Operador</b><br><small>Otra persona sostiene el teléfono (cámara trasera). Estímulo en otra pantalla con <a href="estimulo/okn.html" target="_blank">okn.html</a>, o grabación libre de 30 s (posrotatorio).</small></span>
    </a>
    <a class="tarjeta modulo ${s ? '' : 'inactivo'}" href="${s ? '#/m2/importar' : '#/m2'}">
      <span class="mod-id">⇪</span>
      <span><b>Importar video</b><br><small>Grabado fuera de la app (p. ej. cámara nativa a 60 cuadros/s), con su JSON de tiempos si existe.</small></span>
    </a>
    <h2>Capturas en este equipo</h2>
    <div id="lista"><p><small>Cargando…</small></p></div>`;

  raiz.querySelector('#otro')?.addEventListener('click', () => { store.fijarActual(null); vistaM2(raiz); });
  raiz.querySelector('#fp')?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const participante = String(new FormData(ev.target).get('participante')).trim();
    store.nuevaSesion({ participante, edad: undefined, sexo: undefined, origen: 'captura' });
    vistaM2(raiz);
  });

  const [lista, uso] = await Promise.all([db.listaCapturas(), db.estimarUso()]);
  const cont = raiz.querySelector('#lista');
  if (!cont) return;
  cont.innerHTML = lista.length
    ? `<ul class="lista-sesiones">${lista.map((c) => `<li>
        <div><b>${esc(c.participante)}</b> · ${nombreModo[c.modo] ?? c.modo}<br><small>${fmtFecha(c.creado)} · ${fmtBytes(c.bytes)}${c.analizado ? ' · analizada' : ''}</small></div>
        <a class="btn chico" href="#/m2/captura/${encodeURIComponent(c.id)}">Abrir</a></li>`).join('')}</ul>
       ${uso ? `<p><small>Almacenamiento usado: ${fmtBytes(uso.usado)} de ${fmtBytes(uso.cuota)}.</small></p>` : ''}`
    : '<p><small>Aún no hay capturas.</small></p>';
}

// ---------------------------------------------------------------------------
// Tamaño de la pantalla (tarjeta de 8,56 cm) y distancia
// ---------------------------------------------------------------------------
export function vistaPantalla(raiz) {
  const p = pantallaGuardada();
  const movil = /iPhone|Android/.test(navigator.userAgent);
  const inicial = p ? Math.round(p.pxPorCm * TARJETA_CM) : 324;
  raiz.innerHTML = `
    <h1>Medir la pantalla</h1>
    <p class="sub">Apoye una tarjeta de crédito o de identidad (8,56 cm de ancho) sobre la pantalla y ajuste el
    rectángulo hasta que calce con su ancho. Así la app sabe cuántos grados mide cada movimiento del estímulo.</p>
    <div class="tarjeta-medida" id="rect" style="width:${inicial}px"><span>8,56 cm</span></div>
    <input type="range" id="ancho" min="120" max="900" step="1" value="${inicial}" style="width:100%">
    <div class="fila"><button class="btn chico" data-d="-1">−</button><button class="btn chico" data-d="1">+</button>
      <small id="info"></small></div>
    <form id="f" class="tarjeta" autocomplete="off" style="margin-top:16px">
      <label>Distancia de los ojos a la pantalla (cm)
        <input name="dist" type="number" min="15" max="120" step="1" value="${p?.distCm ?? (movil ? 30 : 50)}" required>
        <small>Autograbación con teléfono: ~30 cm. Computador: ~50 cm. Se puede cambiar antes de cada captura.</small>
      </label>
      <button class="btn primario" type="submit">Guardar</button>
    </form>`;
  const rect = raiz.querySelector('#rect'); const rng = raiz.querySelector('#ancho'); const info = raiz.querySelector('#info');
  const act = () => {
    rect.style.width = `${rng.value}px`;
    const ppc = rng.value / TARJETA_CM;
    info.textContent = `${ppc.toFixed(1)} px/cm · esta ventana mide ${(window.innerWidth / ppc).toFixed(1)} × ${(window.innerHeight / ppc).toFixed(1)} cm`;
  };
  rng.addEventListener('input', act);
  raiz.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => { rng.value = Number(rng.value) + Number(b.dataset.d); act(); }));
  act();
  raiz.querySelector('#f').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const distCm = Number(new FormData(ev.target).get('dist'));
    localStorage.setItem(K_PANTALLA, JSON.stringify({ pxPorCm: rng.value / TARJETA_CM, distCm, medido: new Date().toISOString() }));
    ir(sesionActual()?.demo ? '#/m2/auto' : '#/m2');
  });
}

// ---------------------------------------------------------------------------
// Autograbación: configuración
// ---------------------------------------------------------------------------
export function vistaAuto(raiz) {
  const s = sesionActual();
  const p = pantallaGuardada();
  if (!s) return ir('#/m2');
  if (!p) return ir('#/m2/pantalla');
  const c = config();
  const geoAhora = geometria({ pxPorCm: p.pxPorCm, distCm: p.distCm, anchoPx: window.innerWidth, altoPx: window.innerHeight });
  const durs = { completa: duracionTotal(construirSecuencia(geoAhora, OPCIONES_COMPLETA)), rapida: duracionTotal(construirSecuencia(geoAhora, OPCIONES_RAPIDA)), demo: duracionTotal(construirSecuencia(geoAhora, OPCIONES_DEMO)) };
  raiz.innerHTML = `
    <h1>Autograbación</h1>
    <p class="sub">Participante <b>${esc(s.participante)}</b>. La pantalla muestra el estímulo y la cámara frontal graba los ojos.</p>
    <form id="f" class="tarjeta" autocomplete="off">
      ${s.demo ? `<fieldset><legend>Secuencia</legend>
        <p>Recorrido de demostración (~${Math.round(durs.demo)} s): calibración con 5 puntos y franjas a 20 °/s hacia la izquierda y hacia la derecha.</p>
        <input type="hidden" name="sec" value="${esc(c.secuencia)}">
      </fieldset>` : `<fieldset><legend>Secuencia</legend>
        <label class="opcion-inline"><input type="radio" name="sec" value="completa" ${c.secuencia !== 'rapida' ? 'checked' : ''}> Completa (~${Math.round(durs.completa / 60)} min)</label>
        <label class="opcion-inline"><input type="radio" name="sec" value="rapida" ${c.secuencia === 'rapida' ? 'checked' : ''}> Rápida (~${Math.round(durs.rapida / 60)} min)</label>
        <small>Completa: calibración; seguimiento 5, 10 y 20 °/s horizontal y vertical; franjas 10 y 20 °/s en 4 direcciones; mirada al frente 20 s; mirada excéntrica a cada lado. Rápida: solo 10 °/s y sin excéntrica.</small>
      </fieldset>`}
      <label>Distancia de los ojos a la pantalla (cm)
        <input name="dist" type="number" min="15" max="120" value="${p.distCm}" required></label>
      <label>Equipo (modelo)
        <input name="equipo" maxlength="40" value="${esc(c.equipo)}" placeholder="p. ej. iPhone 13, MacBook Air M2"></label>
      <p class="nota">Con esta ventana caben ±${geoAhora.maxH.toFixed(1)}° en horizontal y ±${geoAhora.maxV.toFixed(1)}° en vertical
        (se usan hasta ±10° y ±7°; lo que no cabe se recorta y queda registrado).
        En el teléfono: horizontal, apoyado, a la altura de los ojos. Cabeza quieta durante toda la grabación.</p>
      <button class="btn primario" type="submit">Siguiente: encuadre</button>
    </form>`;
  raiz.querySelector('#f').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    guardarConfig({ secuencia: fd.get('sec'), equipo: String(fd.get('equipo')).trim() });
    localStorage.setItem(K_PANTALLA, JSON.stringify({ ...p, distCm: Number(fd.get('dist')) }));
    ir('#/m2/auto/encuadre');
  });
}

// ---------------------------------------------------------------------------
// Encuadre con semáforo (autograbación y operador)
// ---------------------------------------------------------------------------
function htmlSemaforo() {
  return `<div class="semaforo">
    <span class="luz" id="sDist"><i></i><b>Distancia</b><small>—</small></span>
    <span class="luz" id="sLuz"><i></i><b>Luz</b><small>—</small></span>
    <span class="luz" id="sCen"><i></i><b>Centrado</b><small>—</small></span>
  </div>`;
}
function pintarSemaforo(raiz, estado) {
  for (const [id, k] of [['sDist', 'distancia'], ['sLuz', 'luz'], ['sCen', 'centrado']]) {
    const el = raiz.querySelector(`#${id}`);
    if (!el) continue;
    el.className = `luz ${estado[k].nivel}`;
    el.querySelector('small').textContent = estado[k].texto;
  }
}

async function prepararCamara(raiz, { frontal }) {
  const video = raiz.querySelector('#previa');
  const lienzo = raiz.querySelector('#capa');
  const cam = await abrirCamara({ frontal });
  limpiezas.push(() => cerrarCamara(cam.stream));
  video.srcObject = cam.stream;
  video.muted = true; video.playsInline = true;
  await video.play();
  const parar = await iniciarEncuadre(video, lienzo, {
    espejo: frontal,
    alMedir: ({ estado, resolucion }) => {
      pintarSemaforo(raiz, estado);
      const r = raiz.querySelector('#res'); if (r) r.textContent = `${resolucion} · ${Math.round(cam.pista.getSettings().frameRate ?? 0)} cuadros/s (ajuste de la cámara)`;
      raiz.dispatchEvent(new CustomEvent('semaforo', { detail: estado }));
    },
  });
  limpiezas.push(parar);
  return { cam, video, pararEncuadre: parar };
}

export async function vistaEncuadreAuto(raiz) {
  const s = sesionActual();
  const p = pantallaGuardada();
  if (!s || !p) return ir('#/m2');
  raiz.innerHTML = `
    <h1>Encuadre</h1>
    <p class="sub">Ojos y cejas dentro del óvalo. Los tres indicadores en verde.</p>
    <div class="previa espejo"><video id="previa" autoplay muted playsinline></video><canvas id="capa"></canvas><div class="ovalo"></div></div>
    ${htmlSemaforo()}
    <p class="nota" id="res"></p>
    <div class="fila pie-acciones">
      <a class="btn" href="#/m2/auto">Atrás</a>
      <button class="btn primario" id="ir" disabled>Comenzar grabación</button>
      <button class="btn chico" id="igual" hidden>Comenzar de todos modos</button>
    </div>
    <p class="nota">Al comenzar, la pantalla se pone negra y aparecen las instrucciones de cada bloque. Toque la esquina superior izquierda para cancelar.</p>`;
  let cam;
  try {
    ({ cam } = await prepararCamara(raiz, { frontal: true }));
  } catch (e) {
    raiz.querySelector('.previa').outerHTML = `<div class="aviso">${esc(e.message)}</div>`;
    return;
  }
  const btn = raiz.querySelector('#ir'); const igual = raiz.querySelector('#igual');
  const t0 = Date.now();
  const alSemaforo = (ev) => {
    btn.disabled = !ev.detail.listo;
    if (!ev.detail.listo && Date.now() - t0 > 6000) igual.hidden = false;
  };
  raiz.addEventListener('semaforo', alSemaforo);
  limpiezas.unshift(() => raiz.removeEventListener('semaforo', alSemaforo));
  const empezar = () => autograbar(raiz, cam).catch((e) => {
    salirPantallaCompleta();
    raiz.innerHTML = `<div class="aviso">Error durante la grabación: ${esc(e.message)}</div><a class="btn" href="#/m2">Volver</a>`;
  });
  btn.addEventListener('click', empezar);
  igual.addEventListener('click', empezar);
}

function salirPantallaCompleta() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  document.querySelector('.capa-estimulo')?.remove();
  document.body.classList.remove('grabando');
}

async function autograbar(raiz, cam) {
  limpiezas.pop()?.(); // detener el encuadre en vivo (no detectar mientras se graba)
  const s = sesionActual();
  const p = pantallaGuardada();
  const c = config();
  const video = raiz.querySelector('#previa');

  const capa = document.createElement('div');
  capa.className = 'capa-estimulo';
  capa.innerHTML = '<canvas></canvas><button class="cancelar" aria-label="Cancelar"></button>';
  document.body.appendChild(capa);
  document.body.classList.add('grabando');
  try { await document.documentElement.requestFullscreen?.(); } catch { /* iPhone: no hay pantalla completa */ }
  let bloqueo = null;
  try { bloqueo = await navigator.wakeLock?.request('screen'); } catch { /* opcional */ }
  await new Promise((r) => setTimeout(r, 400));

  const geo = geometria({ pxPorCm: p.pxPorCm, distCm: p.distCm, anchoPx: capa.clientWidth, altoPx: capa.clientHeight });
  const bloques = construirSecuencia(geo, { completa: OPCIONES_COMPLETA, rapida: OPCIONES_RAPIDA, prueba: OPCIONES_PRUEBA, demo: OPCIONES_DEMO }[s.demo ? 'demo' : c.secuencia] ?? OPCIONES_COMPLETA);
  const grab = crearGrabador(cam.stream);
  const fps = medidorFps(video);
  const tCero = await grab.iniciar();
  fps.iniciar();
  const ejec = ejecutarSecuencia({ lienzo: capa.querySelector('canvas'), geo, bloques, tCero });
  capa.querySelector('.cancelar').addEventListener('click', () => ejec.cancelar());
  const res = await ejec.promesa;
  const camaraFps = fps.detener();
  const blob = await grab.detener();
  const ajustes = cam.pista.getSettings();
  limpiarM2();
  bloqueo?.release?.();
  salirPantallaCompleta();
  if (res.cancelado) {
    raiz.innerHTML = '<div class="aviso">Grabación cancelada. No se guardó nada.</div><a class="btn" href="#/m2">Volver</a>';
    return;
  }
  const id = `${s.participante}_auto_${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`;
  const meta = {
    version: VERSION_CAPTURA,
    modo: 'autograbacion',
    participante: s.participante,
    creado: new Date().toISOString(),
    protocolo: { origen: 'app', espejado: false, bloques: res.bloques },
    reloj: 'segundos desde el evento start del grabador; t0 = primer cuadro con destello',
    pantalla: { pxPorCm: p.pxPorCm, distCm: p.distCm, anchoPx: geo.anchoPx, altoPx: geo.altoPx, maxH: geo.maxH, maxV: geo.maxV },
    camara: {
      frontal: true, mime: grab.mime, ancho: ajustes.width, alto: ajustes.height,
      fpsPedidos: 60, fpsAjuste: ajustes.frameRate ?? null, fpsMedidos: camaraFps.fps, cuadrosContados: camaraFps.cuadros,
      maxIntervaloMs: camaraFps.maxIntervaloMs,
    },
    estimulo: res.estimulo,
    dispositivo: infoDispositivo(c.equipo),
    duracion: res.bloques[res.bloques.length - 1]?.t1 ?? null,
  };
  await db.guardar('capturas', { id, sesionId: s.id, participante: s.participante, creado: meta.creado, modo: 'autograbacion', mime: grab.mime, nombreArchivo: `${id}.${extension(grab.mime)}`, video: blob, meta });
  ir(`#/m2/captura/${encodeURIComponent(id)}`);
}

// ---------------------------------------------------------------------------
// Operador
// ---------------------------------------------------------------------------
export async function vistaOperador(raiz, { frontal = false } = {}) {
  const s = sesionActual();
  if (!s) return ir('#/m2');
  const c = config();
  raiz.innerHTML = `
    <h1>Operador</h1>
    <p class="sub">Participante <b>${esc(s.participante)}</b>. Sostenga el teléfono 25–35 cm bajo la línea de la mirada, sin tapar la pantalla del estímulo.</p>
    <div class="fila" style="margin-bottom:10px">
      <label class="opcion-inline"><input type="radio" name="cam" value="trasera" ${frontal ? '' : 'checked'}> Cámara trasera</label>
      <label class="opcion-inline"><input type="radio" name="cam" value="frontal" ${frontal ? 'checked' : ''}> Frontal</label>
    </div>
    <div class="previa ${frontal ? 'espejo' : ''}"><video id="previa" autoplay muted playsinline></video><canvas id="capa"></canvas><div class="ovalo"></div><div class="crono" id="crono" hidden></div></div>
    ${htmlSemaforo()}
    <p class="nota" id="res"></p>
    <form id="f" class="tarjeta" autocomplete="off">
      <fieldset><legend>Qué se graba</legend>
        <label class="opcion-inline"><input type="radio" name="tipo" value="okn" checked> Estímulo en otra pantalla (okn.html)</label>
        <label class="opcion-inline"><input type="radio" name="tipo" value="libre"> Grabación libre 30 s (posrotatorio)</label>
        <small>okn.html: inicie primero la grabación y después el estímulo; sus destellos sincronizan el video. Al terminar, adjunte en la ficha de la captura el JSON que descarga okn.html.</small>
      </fieldset>
      <label>Equipo (modelo) <input name="equipo" maxlength="40" value="${esc(c.equipo)}"></label>
      <button class="btn primario" type="button" id="grabar">Grabar</button>
    </form>`;
  raiz.querySelectorAll('input[name=cam]').forEach((r) => r.addEventListener('change', () => { limpiarM2(); vistaOperador(raiz, { frontal: r.value === 'frontal' }); }));
  let cam; let video;
  try {
    ({ cam, video } = await prepararCamara(raiz, { frontal }));
  } catch (e) {
    raiz.querySelector('.previa').outerHTML = `<div class="aviso">${esc(e.message)}</div>`;
    return;
  }
  const btn = raiz.querySelector('#grabar');
  const crono = raiz.querySelector('#crono');
  let grab = null; let fps = null; let tCero = 0; let reloj = null; let autoStop = null;
  const detener = async () => {
    clearInterval(reloj); clearTimeout(autoStop);
    btn.disabled = true; btn.textContent = 'Guardando…';
    const camaraFps = fps.detener();
    const blob = await grab.detener();
    const ajustes = cam.pista.getSettings();
    const fd = new FormData(raiz.querySelector('#f'));
    const tipo = fd.get('tipo');
    guardarConfig({ equipo: String(fd.get('equipo')).trim() });
    limpiarM2();
    const id = `${s.participante}_oper_${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`;
    const meta = {
      version: VERSION_CAPTURA, modo: 'operador', participante: s.participante, creado: new Date().toISOString(),
      protocolo: tipo === 'libre'
        ? { origen: 'libre', espejado: frontal, bloques: [] }
        : { origen: 'pendiente', espejado: frontal, bloques: [], nota: 'Adjuntar el JSON de okn.html' },
      camara: {
        frontal, mime: grab.mime, ancho: ajustes.width, alto: ajustes.height, fpsPedidos: 60, fpsAjuste: ajustes.frameRate ?? null,
        fpsMedidos: camaraFps.fps, cuadrosContados: camaraFps.cuadros, maxIntervaloMs: camaraFps.maxIntervaloMs,
      },
      dispositivo: infoDispositivo(String(fd.get('equipo')).trim()),
      duracion: (performance.now() - tCero) / 1000,
    };
    await db.guardar('capturas', { id, sesionId: s.id, participante: s.participante, creado: meta.creado, modo: 'operador', mime: grab.mime, nombreArchivo: `${id}.${extension(grab.mime)}`, video: blob, meta });
    ir(`#/m2/captura/${encodeURIComponent(id)}`);
  };
  btn.addEventListener('click', async () => {
    if (grab) return detener();
    limpiezas.pop()?.(); // sin detección en vivo mientras se graba
    const tipo = new FormData(raiz.querySelector('#f')).get('tipo');
    grab = crearGrabador(cam.stream);
    fps = medidorFps(video);
    tCero = await grab.iniciar();
    fps.iniciar();
    btn.textContent = 'Detener';
    btn.classList.add('peligro-lleno');
    crono.hidden = false;
    reloj = setInterval(() => { crono.textContent = `● ${((performance.now() - tCero) / 1000).toFixed(0)} s`; }, 250);
    if (tipo === 'libre') autoStop = setTimeout(detener, 30_000);
  });
}

// ---------------------------------------------------------------------------
// Importar video
// ---------------------------------------------------------------------------
/** Interpreta un JSON de tiempos: de una captura de la app o de okn.html. */
export function leerProtocolo(json) {
  const j = json?.meta ?? json;
  if (j?.protocolo?.bloques) return j.protocolo;
  if (Array.isArray(j?.bloques) && j.bloques.every((b) => Number.isFinite(b.t0) && Number.isFinite(b.t1) && b.tipo)) {
    return { origen: j.origen ?? 'okn.html', espejado: false, bloques: j.bloques, pantalla: j.pantalla ?? null };
  }
  throw new Error('El JSON no trae bloques con t0, t1 y tipo.');
}

export function vistaImportar(raiz) {
  const s = sesionActual();
  if (!s) return ir('#/m2');
  const c = config();
  raiz.innerHTML = `
    <h1>Importar video</h1>
    <p class="sub">Participante <b>${esc(s.participante)}</b>. El video se copia a la memoria de este navegador; no se sube a ningún lado.</p>
    <form id="f" class="tarjeta" autocomplete="off">
      <label>Video <input name="video" type="file" accept="video/*" required></label>
      <label>JSON de tiempos (opcional) <input name="json" type="file" accept="application/json,.json">
        <small>De okn.html o de una captura de esta app. Sin JSON, el video se analiza como grabación libre.</small></label>
      <label class="opcion-inline"><input type="checkbox" name="espejado"> El video está espejado (cámara frontal nativa)</label>
      <label>Equipo con que se grabó <input name="equipo" maxlength="40" value="${esc(c.equipo)}"></label>
      <div id="err"></div>
      <button class="btn primario" type="submit">Importar</button>
    </form>`;
  raiz.querySelector('#f').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const archivo = fd.get('video');
    const archJson = fd.get('json');
    const err = raiz.querySelector('#err');
    let protocolo = { origen: 'libre', espejado: false, bloques: [] };
    try {
      if (archJson && archJson.size) protocolo = leerProtocolo(JSON.parse(await archJson.text()));
    } catch (e) {
      err.innerHTML = `<div class="aviso">JSON no válido: ${esc(e.message)}</div>`;
      return;
    }
    protocolo.espejado = fd.get('espejado') === 'on';
    const id = `${s.participante}_imp_${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`;
    const meta = {
      version: VERSION_CAPTURA, modo: 'importado', participante: s.participante, creado: new Date().toISOString(),
      archivoOriginal: archivo.name, protocolo, dispositivo: { equipo: String(fd.get('equipo')).trim() || null },
      camara: { mime: archivo.type },
    };
    await db.guardar('capturas', { id, sesionId: s.id, participante: s.participante, creado: meta.creado, modo: 'importado', mime: archivo.type, nombreArchivo: archivo.name, video: archivo, meta });
    ir(`#/m2/captura/${encodeURIComponent(id)}`);
  });
}

// ---------------------------------------------------------------------------
// Ficha de una captura
// ---------------------------------------------------------------------------
export async function vistaCaptura(raiz, id) {
  const c = await db.leer('capturas', id);
  if (!c) { raiz.innerHTML = '<p>Captura no encontrada.</p><a href="#/m2">Volver</a>'; return; }
  const m = c.meta;
  const an = await db.leer('analisis', id);
  const f = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '—');
  const nb = m.protocolo?.bloques?.length ?? 0;
  const pendiente = m.protocolo?.origen === 'pendiente';
  raiz.innerHTML = `
    <h1>Captura</h1>
    <p class="sub">${esc(c.participante)} · ${nombreModo[c.modo]} · ${fmtFecha(c.creado)}</p>
    <table class="tabla-res compacta ficha"><tbody>
      <tr><td>Archivo</td><td>${esc(c.nombreArchivo)} · ${fmtBytes(c.video.size)}</td></tr>
      <tr><td>Resolución pedida → obtenida</td><td>${m.camara?.ancho ? `1920×1080 → ${m.camara.ancho}×${m.camara.alto}` : '—'}</td></tr>
      <tr><td>Cuadros/s pedidos → medidos</td><td>${m.camara?.fpsPedidos ? `${m.camara.fpsPedidos} → ${f(m.camara.fpsMedidos)} (ajuste de la cámara: ${f(m.camara.fpsAjuste, 0)})` : '—'}</td></tr>
      ${an ? `<tr><td>Cuadros/s en el video</td><td>${f(an.resultado.fpsVideo)}</td></tr>` : ''}
      <tr><td>Duración</td><td>${f(m.duracion)} s</td></tr>
      <tr><td>Protocolo</td><td>${pendiente ? '<b>falta el JSON de okn.html</b>' : `${esc(m.protocolo?.origen ?? '—')} · ${nb} bloques`}${m.protocolo?.espejado ? ' · espejado' : ''}</td></tr>
      ${m.estimulo ? `<tr><td>Estímulo</td><td>${f(m.estimulo.hz, 0)} Hz · ${m.estimulo.saltos} saltos &gt; 50 ms</td></tr>` : ''}
      ${m.pantalla ? `<tr><td>Pantalla</td><td>${f(m.pantalla.pxPorCm)} px/cm · ${m.pantalla.distCm} cm · ±${f(m.pantalla.maxH)}° / ±${f(m.pantalla.maxV)}°</td></tr>` : ''}
      <tr><td>Equipo</td><td>${esc(m.dispositivo?.equipo ?? '—')}</td></tr>
    </tbody></table>
    ${pendiente || c.modo !== 'autograbacion' ? `
      <div class="tarjeta"><label>${pendiente ? 'Adjuntar' : 'Reemplazar'} JSON de tiempos (okn.html o captura de la app)
        <input type="file" id="json" accept="application/json,.json"></label><div id="err"></div></div>` : ''}
    <div class="fila pie-acciones">
      <a class="btn primario" href="#/m3/${encodeURIComponent(id)}">${an ? 'Ver análisis' : 'Analizar'}</a>
      <button class="btn" id="dv">Descargar video</button>
      <button class="btn" id="dj">Descargar JSON</button>
      <button class="btn peligro" id="borrar">Borrar</button>
    </div>
    <p class="nota">Para el análisis fuera de la app, guarde el video y el JSON en la carpeta <code>datos/</code> del repo (no va a git).</p>`;

  const bajar = (blob, nombre) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  raiz.querySelector('#dv').addEventListener('click', () => bajar(c.video, c.nombreArchivo));
  raiz.querySelector('#dj').addEventListener('click', () => store.descargarJSON(`${c.id}_captura.json`, m));
  raiz.querySelector('#json')?.addEventListener('change', async (ev) => {
    try {
      const prot = leerProtocolo(JSON.parse(await ev.target.files[0].text()));
      prot.espejado = m.protocolo?.espejado ?? false;
      c.meta = { ...m, protocolo: prot };
      await db.guardar('capturas', c);
      await db.borrar('analisis', id);
      vistaCaptura(raiz, id);
    } catch (e) {
      raiz.querySelector('#err').innerHTML = `<div class="aviso">JSON no válido: ${esc(e.message)}</div>`;
    }
  });
  const b = raiz.querySelector('#borrar');
  b.addEventListener('click', async () => {
    if (!b.dataset.armado) { b.dataset.armado = '1'; b.textContent = '¿Seguro? Toque otra vez'; return; }
    await db.borrar('capturas', id); await db.borrar('analisis', id);
    ir('#/m2');
  });
}
