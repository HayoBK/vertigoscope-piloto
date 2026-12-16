// Modo demostración — pantallas: menú, en vivo y exportar video anotado.
import * as db from '../db.js';
import { esc } from '../util.js';
import { abrirCamara, cerrarCamara } from '../m2/camara.js';
import { iniciarVivo } from './vivo.js';
import { soporteWebCodecs, exportarAnotado, vistaPrevia } from './exportar.js';
import { fasesDeAnalisis, num } from './superposicion.js';

let limpieza = null;
export function limpiarDemo() { if (limpieza) { try { limpieza(); } catch { /* nada */ } } limpieza = null; }

const ETIQUETAS = [['fijacion', 'fijación'], ['fase_lenta', 'fase lenta'], ['fase_rapida', 'fase rápida']];

export async function vistaDemo(raiz) {
  const caps = (await db.listaCapturas()).filter((c) => c.analizado);
  raiz.innerHTML = `
    <h1>Modo demostración</h1>
    <p class="sub">El movimiento ocular a la vista: anillo del iris, estela, flechas de fase lenta y rápida, trazado de 3 s y lectura.</p>
    <a class="tarjeta modulo" href="#/demo/vivo">
      <span class="mod-id">●</span>
      <span><b>En vivo</b><br><small>Sobre la cámara, para mostrar en una reunión o grabar la pantalla. No mide.</small></span>
    </a>
    <section class="tarjeta">
      <b>Exportar video anotado</b>
      <p class="nota">Sobre una captura ya analizada: MP4 de 1920 × 1080 cuadro a cuadro, tres PNG y el CSV del tramo. Chrome de escritorio.</p>
      ${caps.length ? `<ul class="lista-sesiones">${caps.map((c) => `
        <li><div><b>${esc(c.participante)}</b><br><small>${esc(c.nombreArchivo)} · ${new Date(c.creado).toLocaleString('es-CL')}</small></div>
        <a class="btn chico" href="#/demo/exportar/${encodeURIComponent(c.id)}">Exportar</a></li>`).join('')}</ul>`
        : '<p class="nota">No hay capturas analizadas en este dispositivo. Grabe o importe un video en M2 y analícelo.</p>'}
    </section>`;
}

// ---------------------------------------------------------------------------
export function vistaVivo(raiz) {
  raiz.innerHTML = `
    <h1>En vivo</h1>
    <p class="sub">La superposición sobre la cámara. Sirve para mostrar; para medir, grabe y analice.</p>
    <form id="f" class="tarjeta" autocomplete="off">
      <label>Línea de la banda inferior
        <input name="banda" value="Voluntario sano · teléfono corriente, sin accesorios"></label>
      <div class="fila">
        <label class="opcion-inline"><input type="checkbox" name="espejar" checked> Vista en espejo</label>
        <label class="opcion-inline"><input type="checkbox" name="trasera"> Cámara trasera</label>
      </div>
      <button class="btn primario" type="submit">Iniciar cámara</button>
    </form>
    <div id="escena" hidden>
      <canvas id="lienzo" width="1280" height="720" class="lienzo-demo"></canvas>
      <div class="fila pie-acciones">
        <button class="btn chico" id="recentrar">Recentrar</button>
        <button class="btn chico" id="detener">Detener</button>
        <small id="estado" class="nota"></small>
      </div>
      <p class="nota">Teléfono a ~30 cm, luz de frente. «Recentrar» si mueve mucho la cabeza. En el iPhone el análisis en vivo va a 15–20 cuadros por segundo.</p>
    </div>
    <video id="cam" playsinline muted hidden></video>`;
  const f = raiz.querySelector('#f');
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(f);
    const video = raiz.querySelector('#cam');
    const lienzo = raiz.querySelector('#lienzo');
    const estado = raiz.querySelector('#estado');
    try {
      f.querySelector('button').disabled = true;
      estado.textContent = 'Abriendo la cámara…';
      const cam = await abrirCamara({ frontal: fd.get('trasera') !== 'on' });
      video.srcObject = cam.stream;
      await video.play();
      f.hidden = true; raiz.querySelector('#escena').hidden = false;
      estado.textContent = 'Cargando MediaPipe…';
      const vivo = await iniciarVivo({
        video, lienzo, espejar: fd.get('espejar') === 'on', banda: String(fd.get('banda') ?? ''),
        alEstado: (e) => { estado.textContent = `${e.fps.toFixed(0)} cuadros/s · ${e.ms.toFixed(0)} ms por cuadro${e.cara ? '' : ' · sin cara'} · cámara ${cam.ajustes.width}×${cam.ajustes.height}`; },
      });
      const parar = () => { vivo.detener(); cerrarCamara(cam.stream); };
      limpieza = parar;
      raiz.querySelector('#recentrar').addEventListener('click', () => vivo.recentrar());
      raiz.querySelector('#detener').addEventListener('click', () => { parar(); limpieza = null; estado.textContent = 'Detenido.'; });
      window.__demoVivo = vivo; // para las pruebas de punta a punta
    } catch (e) {
      f.querySelector('button').disabled = false;
      raiz.insertAdjacentHTML('beforeend', `<div class="aviso">${esc(e.message)}</div>`);
    }
  });
}

// ---------------------------------------------------------------------------
export async function vistaExportar(raiz, id) {
  const cap = await db.leer('capturas', id);
  const reg = await db.leer('analisis', id);
  if (!cap || !reg) { raiz.innerHTML = '<p>Captura sin análisis. <a href="#/demo">Volver</a></p>'; return; }
  const r = reg.resultado;
  const c = r.cuadros;
  const fps = r.fpsVideo;
  const fases = fasesDeAnalisis(r);
  const soporte = await soporteWebCodecs(fps);
  const tIni = c.t[0]; const tFin = c.t[c.t.length - 1];
  const okn = r.bloques.find((b) => b.tipo === 'okn' && b.analizable) ?? r.bloques.find((b) => b.tipo === 'okn');
  const sujeto = cap.participante === 'SINTETICO' ? 'Video sintético de prueba' : 'Voluntario sano';
  const bandaDe = (b) => (b?.tipo === 'okn' ? `${sujeto} · franjas a ${num(b.velEstimulo ?? b.params?.vel, 0)} °/s · teléfono corriente, sin accesorios` : `${sujeto} · teléfono corriente, sin accesorios`);
  const marcas = [];

  raiz.innerHTML = `
    <h1>Exportar video anotado</h1>
    <p class="sub">${esc(cap.participante)} · ${esc(cap.nombreArchivo)} · ${reg.video.ancho}×${reg.video.alto} · ${num(fps, 1)} cuadros/s</p>
    ${soporte.ok ? '' : `<div class="aviso">${esc(soporte.motivo)} No se exporta por otra vía.</div>`}
    <form id="f" class="tarjeta" autocomplete="off">
      <label>Tramo
        <select name="bloque">
          <option value="">Toda la grabación (${num(tIni, 1)}–${num(tFin, 1)} s)</option>
          ${r.bloques.map((b, i) => `<option value="${i}" ${b === okn ? 'selected' : ''}>${esc(b.etiqueta)} (${num(b.ta, 1)}–${num(b.tb, 1)} s)</option>`).join('')}
        </select></label>
      <div class="fila">
        <label>Desde (s) <input name="ta" type="number" step="0.01"></label>
        <label>Hasta (s) <input name="tb" type="number" step="0.01"></label>
      </div>
      <label>Línea de la banda inferior <input name="banda"></label>
    </form>
    <section class="tarjeta">
      <b>Cuadros para la lámina</b>
      <p class="nota">Elija tres cuadros (fijación, fase lenta con su flecha, fase rápida con su marca). La vista previa no muestra la estela; el PNG exportado sí.</p>
      <video id="v" controls muted playsinline class="video-demo"></video>
      <canvas id="previa" width="960" height="540" class="lienzo-demo"></canvas>
      <div class="fila">
        <button class="btn chico" type="button" id="atras">◀ cuadro</button>
        <button class="btn chico" type="button" id="adelante">cuadro ▶</button>
        <button class="btn chico" type="button" id="proxFase">próxima fase rápida ▶</button>
        <small id="tActual" class="nota"></small>
      </div>
      <div class="fila">
        <select id="etiqueta">${ETIQUETAS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
        <button class="btn" type="button" id="marcar">Marcar este cuadro</button>
      </div>
      <ul id="marcas" class="lista-marcas"></ul>
    </section>
    <div class="fila pie-acciones">
      <button class="btn primario" id="exportar" ${soporte.ok ? '' : 'disabled'}>Exportar MP4, PNG y CSV</button>
      <a class="btn" href="#/m3/${encodeURIComponent(id)}">Volver al análisis</a>
    </div>
    <div id="prog" hidden><div class="progreso"><div style="width:0%"></div></div><p class="nota" id="ptxt"></p>
      <button class="btn chico" id="cancelar">Cancelar</button></div>
    <div id="salida"></div>`;

  const f = raiz.querySelector('#f');
  const fijarTramo = () => {
    const i = f.bloque.value;
    const b = i === '' ? null : r.bloques[Number(i)];
    f.ta.value = (b ? b.ta : tIni).toFixed(2);
    f.tb.value = (b ? b.tb : tFin).toFixed(2);
    f.banda.value = bandaDe(b);
  };
  fijarTramo();
  f.bloque.addEventListener('change', fijarTramo);

  // vista previa y marcas
  const video = raiz.querySelector('#v');
  const previa = raiz.querySelector('#previa');
  const url = URL.createObjectURL(cap.video);
  video.src = url;
  limpieza = () => URL.revokeObjectURL(url);
  const cuadroCercano = (t) => c.t.reduce((m, q) => (Math.abs(q - t) < Math.abs(m - t) ? q : m), c.t[0]);
  let tActual = null;
  let pidiendo = 0;
  const ir = (t) => { tActual = cuadroCercano(t); video.currentTime = tActual + 0.25 / fps; };
  video.addEventListener('seeked', async () => {
    if (!video.paused) return;
    const t = tActual ?? cuadroCercano(video.currentTime);
    tActual = t;
    const yo = ++pidiendo;
    raiz.querySelector('#tActual').textContent = `t = ${t.toFixed(3)} s`;
    try { if (yo === pidiendo) await vistaPrevia({ lienzo: previa, video, cap, reg, t, banda: f.banda.value, ta: Number(f.ta.value), tb: Number(f.tb.value) }); } catch (e) { console.warn(e); }
    tActual = null;
  });
  video.addEventListener('pause', () => ir(video.currentTime));
  await new Promise((res) => { video.onloadeddata = res; video.onerror = res; });
  ir(Number(f.ta.value));
  const paso = (d) => {
    const t = cuadroCercano(video.currentTime - 0.25 / fps);
    const i = c.t.indexOf(t) + d;
    if (i >= 0 && i < c.t.length) ir(c.t[i]);
  };
  raiz.querySelector('#atras').addEventListener('click', () => paso(-1));
  raiz.querySelector('#adelante').addEventListener('click', () => paso(1));
  raiz.querySelector('#proxFase').addEventListener('click', () => {
    const t = cuadroCercano(video.currentTime - 0.25 / fps);
    const fz = fases.find((q) => q.t > t + 1e-6);
    if (fz) ir(c.t.find((q) => q >= fz.t - 1e-6) ?? fz.t);
  });
  const pintarMarcas = () => {
    raiz.querySelector('#marcas').innerHTML = marcas.map((m, k) => `<li>${k + 1}. ${esc(ETIQUETAS.find((e) => e[0] === m.etiqueta)?.[1] ?? m.etiqueta)} · t = ${m.t.toFixed(3)} s
      <button class="btn chico" data-ir="${k}">ver</button> <button class="btn chico peligro" data-quitar="${k}">quitar</button></li>`).join('');
    raiz.querySelectorAll('[data-quitar]').forEach((b) => b.addEventListener('click', () => { marcas.splice(Number(b.dataset.quitar), 1); pintarMarcas(); }));
    raiz.querySelectorAll('[data-ir]').forEach((b) => b.addEventListener('click', () => ir(marcas[Number(b.dataset.ir)].t)));
    raiz.querySelector('#marcar').disabled = marcas.length >= 3;
  };
  raiz.querySelector('#marcar').addEventListener('click', () => {
    const t = cuadroCercano(video.currentTime - 0.25 / fps);
    const etiqueta = raiz.querySelector('#etiqueta').value;
    const otra = marcas.findIndex((m) => m.etiqueta === etiqueta);
    if (otra >= 0) marcas.splice(otra, 1);
    marcas.push({ t, etiqueta });
    marcas.sort((p, q) => p.t - q.t);
    const sig = ETIQUETAS.find(([v]) => !marcas.some((m) => m.etiqueta === v));
    if (sig) raiz.querySelector('#etiqueta').value = sig[0];
    pintarMarcas();
  });
  pintarMarcas();

  // exportar
  const prog = raiz.querySelector('#prog');
  const salida = raiz.querySelector('#salida');
  let cancelador = null;
  raiz.querySelector('#cancelar').addEventListener('click', () => { if (cancelador) cancelador.cancelado = true; });
  const exportar = async () => {
    const ta = Number(f.ta.value); const tb = Number(f.tb.value);
    const fuera = marcas.filter((m) => m.t < ta || m.t > tb);
    salida.innerHTML = '';
    if (fuera.length) { salida.innerHTML = `<div class="aviso">Hay ${fuera.length} cuadro(s) marcado(s) fuera del tramo: amplíe el tramo o quítelos.</div>`; return null; }
    raiz.querySelector('#exportar').disabled = true;
    prog.hidden = false;
    const barra = prog.querySelector('.progreso div'); const txt = prog.querySelector('#ptxt');
    cancelador = { cancelado: false };
    try {
      const out = await exportarAnotado({
        cap, reg, ta, tb, marcas, banda: f.banda.value, senalCancelar: cancelador,
        alProgreso: (p) => {
          barra.style.width = `${Math.round((100 * p.hechos) / p.total)}%`;
          txt.textContent = p.fase === 'cerrando' ? 'Cerrando el MP4…' : `${p.hechos} de ${p.total} cuadros · ${num(p.ms, 0)} ms por cuadro · reproducción ×${p.tasa.toFixed(2)}${p.recuperados ? ` · ${p.recuperados} recuperados` : ''}`;
        },
      });
      mostrarSalida(out);
      return out;
    } catch (e) {
      salida.innerHTML = `<div class="aviso">${e.message === 'cancelado' ? 'Exportación cancelada.' : `Error: ${esc(e.message)}`}</div>`;
      return null;
    } finally {
      prog.hidden = true; cancelador = null;
      raiz.querySelector('#exportar').disabled = !soporte.ok;
    }
  };
  const mostrarSalida = (out) => {
    const i = out.informe;
    const base = `${cap.id}_${i.ta.toFixed(1)}-${i.tb.toFixed(1)}s`;
    const enlace = (blob, nombre, texto) => `<a class="btn" download="${esc(nombre)}" href="${URL.createObjectURL(blob)}">${esc(texto)}</a>`;
    salida.innerHTML = `
      <section class="tarjeta">
        <b>Listo</b>
        <p class="nota">${i.enMp4} cuadros en el MP4 de ${i.cuadrosTramo} del tramo analizado${i.perdidos ? ` · <b>${i.perdidos} perdidos</b>` : ' · ninguno perdido'}${i.recuperados ? ` · ${i.recuperados} recuperados buscándolos` : ''}${i.extra ? ` · ${i.extra} cuadros del video que el análisis había saltado` : ''} · ${esc(i.codec)} · ${num(i.segundos, 0)} s.</p>
        <div class="fila">
          ${enlace(out.mp4, `${base}_anotado.mp4`, `MP4 (${(out.mp4.size / 1e6).toFixed(1)} MB)`)}
          ${out.pngs.filter((p) => p.blob).map((p, k) => enlace(p.blob, `${base}_cuadro${k + 1}_${p.etiqueta}.png`, `PNG ${k + 1} · ${p.etiqueta.replace('_', ' ')}`)).join('')}
          ${enlace(new Blob([out.csv], { type: 'text/csv' }), `${base}_tramo.csv`, 'CSV del tramo')}
        </div>
        <p class="nota">Los archivos se guardan solo donde usted los descargue. No suba videos de personas sin su consentimiento.</p>
      </section>`;
  };
  raiz.querySelector('#exportar').addEventListener('click', exportar);
  // para las pruebas de punta a punta
  window.__demoExportar = { exportar, marcas, ir, f, fases };
}
