// M3 — Pantalla de análisis: procesa el video, muestra resultados por bloque y exporta.
import * as db from '../db.js';
import * as store from '../store.js';
import { esc, ir } from '../util.js';
import { procesarVideo } from './procesar.js';
import { analizarCaptura, resumenBloque, csvCuadros, csvBloques } from './analisis.js';
import { dibujarTraza, LEYENDA_TRAZA } from './grafico.js';

let cancelador = null;
export function limpiarM3() { if (cancelador) cancelador.cancelado = true; cancelador = null; }

const f = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '—');
const pct = (x) => (Number.isFinite(x) ? `${Math.round(x * 100)} %` : '—');

export async function vistaAnalisis(raiz, id, { rehacer = false } = {}) {
  const cap = await db.leer('capturas', id);
  if (!cap) { raiz.innerHTML = '<p>Captura no encontrada.</p>'; return; }
  const previo = rehacer ? null : await db.leer('analisis', id);
  if (previo) return mostrar(raiz, cap, previo);

  const prot = cap.meta.protocolo;
  const sinProtocolo = !prot?.bloques?.length;
  raiz.innerHTML = `
    <h1>Análisis ocular</h1>
    <p class="sub">${esc(cap.participante)} · ${esc(cap.nombreArchivo)}</p>
    ${prot?.origen === 'pendiente' ? '<div class="aviso">Falta el JSON de okn.html: sin él, el video se analiza como grabación libre. <a href="#/m2/captura/' + encodeURIComponent(id) + '">Adjuntarlo</a></div>' : ''}
    <form id="f" class="tarjeta" autocomplete="off">
      <label class="opcion-inline"><input type="checkbox" name="refinar" checked> Refinamiento subpíxel del iris</label>
      ${!sinProtocolo && prot.origen !== 'app' ? `<label>Desfase manual (s, opcional)
        <input name="desfase" type="number" step="0.01" placeholder="se calcula con los destellos">
        <small>t_video = t_estímulo + desfase. Solo si los destellos no se reconocen.</small></label>` : ''}
      <button class="btn primario" type="submit">Analizar</button>
    </form>
    <div id="prog" hidden>
      <div class="progreso"><div style="width:0%"></div></div>
      <p class="nota" id="ptxt">Cargando MediaPipe…</p>
      <button class="btn chico" id="cancelar">Cancelar</button>
    </div>
    <p class="nota">El video se recorre cuadro por cuadro (no en tiempo real); puede tardar varias veces su duración. Mantenga esta pantalla abierta.</p>`;

  raiz.querySelector('#f').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const desfase = fd.get('desfase') ? Number(fd.get('desfase')) : undefined;
    ev.target.hidden = true;
    const prog = raiz.querySelector('#prog'); prog.hidden = false;
    const barra = prog.querySelector('.progreso div'); const txt = prog.querySelector('#ptxt');
    cancelador = { cancelado: false };
    prog.querySelector('#cancelar').addEventListener('click', () => { cancelador.cancelado = true; });
    try {
      const out = await procesarVideo(cap.video, {
        refinar: fd.get('refinar') === 'on',
        duracionEstimada: cap.meta.duracion,
        senalCancelar: cancelador,
        alProgreso: (p) => {
          const frac = p.dur ? Math.min(1, p.t / p.dur) : 0;
          barra.style.width = `${Math.round(frac * 100)}%`;
          txt.textContent = `${p.t.toFixed(1)}${p.dur ? ` de ${p.dur.toFixed(0)}` : ''} s del video · ${p.cuadros} cuadros · ${f(p.msPorCuadro, 0)} ms/cuadro · reproducción ×${p.tasa.toFixed(2)}${p.perdidos ? ` · ${p.perdidos} cuadros saltados` : ''}`;
        },
      });
      txt.textContent = 'Calculando…';
      const resultado = analizarCaptura(out.serie, prot?.origen === 'pendiente' ? null : prot, { desfaseManual: desfase });
      const reg = { id, creado: new Date().toISOString(), proceso: out.proceso, video: out.video, serie: out.serie, opciones: { refinar: fd.get('refinar') === 'on', desfase }, resultado };
      await db.guardar('analisis', reg);
      await db.guardar('capturas', { ...cap, analizado: true });
      guardarEnSesion(cap, resultado);
      mostrar(raiz, cap, reg);
    } catch (e) {
      prog.hidden = true;
      raiz.insertAdjacentHTML('beforeend', `<div class="aviso">${e.message === 'cancelado' ? 'Análisis cancelado.' : `Error: ${esc(e.message)}`}</div>`);
      ev.target.hidden = false;
    } finally {
      cancelador = null;
    }
  });
}

function guardarEnSesion(cap, res) {
  const s = store.sesion(cap.sesionId);
  if (!s) return;
  s.ocular = {
    capturaId: cap.id, modo: cap.modo, analizado: new Date().toISOString(),
    fpsVideo: res.fpsVideo, calibracion: res.calibracion.metodo,
    bloques: res.bloques.map(resumenBloque),
  };
  store.guardarSesion(s);
}

function mostrar(raiz, cap, reg) {
  const r = reg.resultado;
  const nAn = r.bloques.filter((b) => b.analizable).length;
  const okn = r.bloques.filter((b) => b.tipo === 'okn' && b.analizable);
  const aciertos = okn.filter((b) => b.acierto).length;
  raiz.innerHTML = `
    <div class="solo-operador">Demostrador · voluntarios sanos</div>
    <h1>Análisis ocular</h1>
    <p class="sub">${esc(cap.participante)} · ${esc(cap.nombreArchivo)} · ${new Date(reg.creado).toLocaleString('es-CL')}</p>
    ${r.avisos.map((a) => `<div class="aviso">${esc(a)}</div>`).join('')}
    <table class="tabla-res compacta ficha"><tbody>
      <tr><td>Video</td><td>${reg.video.ancho}×${reg.video.alto} · ${f(r.fpsVideo)} cuadros/s · ${r.nCuadros} cuadros</td></tr>
      <tr><td>Cuadros válidos</td><td>${pct(r.validosGlobal)} (cara detectada y ojos abiertos)</td></tr>
      <tr><td>Sincronía</td><td>${esc(r.alineacion.metodo)}${Number.isFinite(r.alineacion.desfase) ? ` · desfase ${f(r.alineacion.desfase, 3)} s` : ''}${r.alineacion.coincidencias ? ` · ${r.alineacion.coincidencias}/${r.alineacion.esperados} destellos` : ''}</td></tr>
      <tr><td>Grados</td><td>${esc(r.calibracion.metodo)}${Number.isFinite(r.calibracion.rms) ? ` · residuo ${f(r.calibracion.rms, 2)}°` : ''}</td></tr>
      <tr><td>Proceso</td><td>${f(reg.proceso.segundos, 0)} s · ${f(reg.proceso.msPorCuadro, 0)} ms/cuadro · ${esc(reg.proceso.delegado ?? '')}${reg.proceso.perdidosEnAnalisis ? ` · ${reg.proceso.perdidosEnAnalisis} cuadros saltados en el análisis` : ''} · iris refinado en ${pct(reg.proceso.refinados / Math.max(1, reg.proceso.cuadros))}</td></tr>
      <tr><td>Bloques analizables</td><td>${nAn} de ${r.bloques.length} (≥ 80 % de cuadros válidos)${okn.length ? ` · dirección correcta en ${aciertos} de ${okn.length} bloques optocinéticos` : ''}</td></tr>
    </tbody></table>
    <table class="tabla-res">
      <thead><tr><th>Bloque</th><th>Resultado</th><th>Calidad</th></tr></thead>
      <tbody>${r.bloques.map((b) => { const s = resumenBloque(b); return `<tr><td>${esc(s.bloque)}</td><td>${esc(s.resultado)}</td><td><span class="pill ${b.analizable ? 'alta' : 'intermedia'}">${s.calidad}</span></td></tr>`; }).join('')}</tbody>
    </table>
    <div class="fila pie-acciones">
      <button class="btn" id="cc">CSV por cuadro</button>
      <button class="btn" id="cb">CSV por bloque</button>
      <button class="btn" id="cj">JSON</button>
      <a class="btn" href="#/demo/exportar/${encodeURIComponent(cap.id)}">Exportar video anotado</a>
      <a class="btn primario" href="#/final/${encodeURIComponent(cap.sesionId)}">Pantalla final</a>
    </div>
    <h2>Trazados</h2>
    <p class="leyenda-traza">${LEYENDA_TRAZA}</p>
    <div id="trazas">${r.bloques.map((b, i) => `
      <section class="tarjeta traza">
        <div class="fila" style="justify-content:space-between"><b>${esc(b.etiqueta)}</b><small>${pct(b.calidad)} válidos${b.analizable ? '' : ' · no analizable'}</small></div>
        <small>${detalle(b)}</small>
        <canvas data-i="${i}" style="width:100%"></canvas>
      </section>`).join('')}</div>
    <form id="re" class="tarjeta" autocomplete="off">
      <b>Re-analizar sin recorrer el video otra vez</b>
      <label>Desfase manual (s) <input name="desfase" type="number" step="0.01" placeholder="vacío = automático"></label>
      <div class="fila"><button class="btn" type="submit">Re-analizar</button>
      <button class="btn chico" type="button" id="todo">Recorrer el video de nuevo</button></div>
    </form>`;

  requestAnimationFrame(() => raiz.querySelectorAll('canvas[data-i]').forEach((c) => dibujarTraza(c, r.bloques[Number(c.dataset.i)])));
  const base = cap.id;
  raiz.querySelector('#cc').addEventListener('click', () => bajarTexto(`${base}_cuadros.csv`, csvCuadros(r), 'text/csv'));
  raiz.querySelector('#cb').addEventListener('click', () => bajarTexto(`${base}_bloques.csv`, csvBloques(r, { participante: cap.participante, modo: cap.modo }), 'text/csv'));
  raiz.querySelector('#cj').addEventListener('click', () => {
    const { cuadros, ...sinCuadros } = r;
    const bloques = sinCuadros.bloques.map(({ traza, ...b }) => b);
    store.descargarJSON(`${base}_analisis.json`, { captura: cap.meta, proceso: reg.proceso, video: reg.video, resultado: { ...sinCuadros, bloques } });
  });
  raiz.querySelector('#re').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const v = new FormData(ev.target).get('desfase');
    const prot = cap.meta.protocolo?.origen === 'pendiente' ? null : cap.meta.protocolo;
    const resultado = analizarCaptura(reg.serie, prot, { desfaseManual: v ? Number(v) : undefined });
    const nuevo = { ...reg, creado: new Date().toISOString(), resultado, opciones: { ...reg.opciones, desfase: v ? Number(v) : undefined } };
    await db.guardar('analisis', nuevo);
    guardarEnSesion(cap, resultado);
    mostrar(raiz, cap, nuevo);
  });
  raiz.querySelector('#todo').addEventListener('click', () => vistaAnalisis(raiz, cap.id, { rehacer: true }));
}

function detalle(b) {
  switch (b.tipo) {
    case 'calibracion': return 'Cinco puntos de fijación.';
    case 'seguimiento': return `Objetivo ${b.velObjetivo} °/s · ganancia ${f(b.ganancia, 2)} · error ${f(b.errorRms)}° · ${b.nSacadas} sacadas`;
    case 'okn': return `Franjas ${f(b.velEstimulo)} °/s · VFL ${f(b.spvEstimulo)} °/s en la dirección de las franjas (ganancia ${f(b.ganancia, 2)}) · fase rápida: ${b.nistagmo ? b.dirFaseRapida : 'no reconocible'} (esperada: ${b.dirEsperada}) · ${f(b.frecuencia)} batidas/s`;
    case 'libre': return `VFL horizontal ${f(b.spvX)} °/s · vertical ${f(b.spvY)} °/s · ${b.nistagmo ? `nistagmo, fase rápida ${b.dirFaseRapida}` : 'sin nistagmo reconocible'}${b.decaimiento ? ` · decaimiento τ = ${f(b.decaimiento.tau)} s (R² ${f(b.decaimiento.r2, 2)})` : ''}`;
    default: return `VFL horizontal ${f(b.spvX)} °/s · vertical ${f(b.spvY)} °/s · ${b.nistagmo ? `nistagmo, fase rápida ${b.dirFaseRapida}` : 'sin nistagmo reconocible'}`;
  }
}

function bajarTexto(nombre, texto, tipo) {
  const url = URL.createObjectURL(new Blob([texto], { type: tipo }));
  const a = document.createElement('a'); a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
