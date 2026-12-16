// Modo demostración — «Exportar video anotado» (navegador, Chrome de escritorio).
// Sobre una captura ya analizada: recorre el tramo cuadro a cuadro, dibuja la superposición
// en un lienzo de 1920 × 1080 y lo codifica en H.264 con WebCodecs, con la marca de tiempo
// de cada cuadro del video original. Si la reproducción salta un cuadro, se vuelve a buscar
// ese cuadro (sin perder cuadros). Además: PNG de los cuadros marcados y CSV del tramo.
// El análisis no se recalcula: la posición en grados y las fases rápidas son las guardadas.
import { obtenerDetector } from '../m3/detector.js';
import { crearSuperposicion, fasesDeAnalisis, csvTramo, rangoTrazado } from './superposicion.js';
import { dibujarPrimitivas, cargarFuentes } from './lienzo.js';
import { crearMedidorOjos } from './ojos.js';
import { crearMuxerMp4 } from './mp4.js';

export const ANCHO = 1920;
export const ALTO = 1080;

/** ¿Hay WebCodecs con H.264 a 1920 × 1080? Devuelve { ok, config, motivo }. */
export async function soporteWebCodecs(fps = 30) {
  if (typeof window.VideoEncoder === 'undefined' || typeof window.VideoFrame === 'undefined') {
    return { ok: false, motivo: 'Este navegador no tiene WebCodecs (VideoEncoder). Use Chrome de escritorio.' };
  }
  const codecs = fps > 30.5 ? ['avc1.64002A', 'avc1.4D402A'] : ['avc1.640028', 'avc1.64002A', 'avc1.4D4028'];
  for (const codec of codecs) {
    const config = { codec, width: ANCHO, height: ALTO, bitrate: 16_000_000, framerate: Math.round(fps), avc: { format: 'avc' }, latencyMode: 'quality' };
    try {
      const s = await VideoEncoder.isConfigSupported(config);
      if (s.supported) return { ok: true, config };
    } catch { /* siguiente */ }
  }
  return { ok: false, motivo: 'WebCodecs no ofrece H.264 a 1920 × 1080 en este equipo.' };
}

/** Datos del análisis para el cuadro de tiempo m (interpolados si el análisis lo saltó). */
function datosEn(c, m, medio) {
  let lo = 0; let hi = c.t.length - 1;
  while (lo < hi) { const k = (lo + hi) >> 1; if (c.t[k] < m) lo = k + 1; else hi = k; }
  for (const i of [lo - 1, lo, lo + 1]) {
    if (i >= 0 && i < c.t.length && Math.abs(c.t[i] - m) <= medio) return { x: c.x[i], y: c.y[i], tAnalisis: c.t[i] };
  }
  const i1 = lo; const i0 = lo - 1;
  if (i0 < 0 || i1 >= c.t.length || c.t[i1] - c.t[i0] > 0.1) return { x: NaN, y: NaN, tAnalisis: null };
  const u = (m - c.t[i0]) / (c.t[i1] - c.t[i0]);
  return { x: c.x[i0] + u * (c.x[i1] - c.x[i0]), y: c.y[i0] + u * (c.y[i1] - c.y[i0]), tAnalisis: null };
}

const derechaPersonaDe = (cap) => (cap?.meta?.protocolo?.espejado ? 1 : -1);

function abrirVideo(blob) {
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.preload = 'auto';
  Object.assign(video.style, { position: 'fixed', left: '0', bottom: '0', width: '4px', height: '4px', opacity: '0.01', pointerEvents: 'none' });
  document.body.appendChild(video);
  video.src = url;
  const listo = new Promise((res, rej) => {
    video.onloadeddata = res;
    video.onerror = () => rej(new Error('No se pudo abrir el video.'));
  });
  return { video, listo, cerrar() { video.pause(); video.remove(); URL.revokeObjectURL(url); } };
}

/** Busca el cuadro que contiene t y espera a que esté presentado. Devuelve su mediaTime. */
function buscarCuadro(video, t) {
  return new Promise((resolve) => {
    let hecho = false;
    const fin = (m) => { if (!hecho) { hecho = true; resolve(m); } };
    video.requestVideoFrameCallback((now, meta) => fin(meta.mediaTime));
    video.addEventListener('seeked', () => setTimeout(() => fin(null), 400), { once: true });
    video.currentTime = t;
  });
}

/**
 * Exporta el tramo [ta, tb] de una captura analizada.
 * reg: registro de 'analisis' (con resultado); cap: registro de 'capturas' (con el video).
 * marcas: [{ t, etiqueta }] (tiempos de cuadros del análisis).
 * Devuelve { mp4: Blob, pngs: [{ etiqueta, t, blob }], csv, informe }.
 */
/** Semiescala del trazado para el tramo [ta, tb] (más los 3,5 s de calentamiento). */
export function rangoDeTramo(r, ta, tb) {
  const c = r.cuadros; const idx = [];
  for (let i = 0; i < c.t.length; i++) if (c.t[i] >= ta - 3.5 && c.t[i] <= tb) idx.push(i);
  return rangoTrazado(idx.map((i) => c.t[i]), idx.map((i) => c.x[i]), idx.map((i) => c.y[i]));
}

export async function exportarAnotado({ cap, reg, ta, tb, marcas = [], banda = '', alProgreso, senalCancelar } = {}) {
  const r = reg.resultado;
  const c = r.cuadros;
  const fps = r.fpsVideo;
  const medio = 0.5 / fps;
  const T = c.t.filter((t) => t >= ta - 1e-9 && t <= tb + 1e-9);
  if (T.length < 2) throw new Error('El tramo no tiene cuadros.');
  const soporte = await soporteWebCodecs(fps);
  if (!soporte.ok) throw new Error(soporte.motivo);
  await cargarFuentes();
  const det = await obtenerDetector();
  const medidor = crearMedidorOjos(det);
  const fases = fasesDeAnalisis(r);
  const sup = crearSuperposicion({ ancho: ANCHO, alto: ALTO, derechaPersona: derechaPersonaDe(cap), banda, rangoGrados: rangoDeTramo(r, ta, tb) });

  const lienzo = document.createElement('canvas'); lienzo.width = ANCHO; lienzo.height = ALTO;
  const ctx = lienzo.getContext('2d');
  const mux = crearMuxerMp4({ ancho: ANCHO, alto: ALTO });
  let errorCodif = null;
  const enc = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        if (meta?.decoderConfig?.description) mux.configurar(meta.decoderConfig.description);
        const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b);
        mux.agregar(b, chunk.timestamp, chunk.type === 'key');
      } catch (e) { errorCodif = e; }
    },
    error: (e) => { errorCodif = e; },
  });
  enc.configure(soporte.config);

  // calentar el trazado y la lectura con los 3 s previos (solo datos)
  for (let i = 0; i < c.t.length && c.t[i] < T[0] - medio; i++) {
    if (c.t[i] >= T[0] - 3.5) sup.cuadro({ t: c.t[i], ojos: null, x: c.x[i], y: c.y[i], fases });
  }

  const { video, listo, cerrar } = abrirVideo(cap.video);
  const W = () => video.videoWidth; const H = () => video.videoHeight;
  const hechos = new Set(); // índices de T ya codificados
  const pngs = [];
  const lecturas = new Map();
  let ultimoM = -Infinity;
  let codificados = 0; let extra = 0; let recuperados = 0;
  let msMedio = null;
  const inicio = performance.now();
  const idxDe = (m) => { const i = T.findIndex((t) => Math.abs(t - m) <= medio); return i; };

  function procesar(m) {
    if (m <= ultimoM + 1e-6 || m < T[0] - medio || m > tb + medio) return false;
    const t0 = performance.now();
    const med = medidor.medir(video, W(), H(), performance.now());
    const d = datosEn(c, m, medio);
    const s = sup.cuadro({ t: m, ojos: med?.ojos ?? null, x: d.x, y: d.y, fases });
    if (d.tAnalisis !== null) lecturas.set(d.tAnalisis, s.lectura);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    dibujarPrimitivas(ctx, s.primitivas, video);
    const ts = Math.round((m - T[0]) * 1e6);
    const cuadro = new VideoFrame(lienzo, { timestamp: ts, duration: Math.round(1e6 / fps) });
    enc.encode(cuadro, { keyFrame: codificados % Math.max(1, Math.round(2 * fps)) === 0 });
    cuadro.close();
    codificados++;
    ultimoM = m;
    const i = idxDe(m);
    if (i >= 0) hechos.add(i); else extra++;
    for (const mk of marcas) {
      if (Math.abs(mk.t - m) <= medio && !pngs.some((p) => p.t === mk.t)) {
        const entrada = { etiqueta: mk.etiqueta, t: mk.t, blob: null };
        pngs.push(entrada);
        lienzo.toBlob((b) => { entrada.blob = b; }, 'image/png');
      }
    }
    const ms = performance.now() - t0;
    msMedio = msMedio === null ? ms : 0.9 * msMedio + 0.1 * ms;
    return true;
  }

  /** Recupera, buscando uno por uno, los cuadros de T anteriores a m que no se codificaron. */
  async function recuperarHasta(m) {
    for (let i = 0; i < T.length && T[i] < m - medio; i++) {
      if (hechos.has(i) || T[i] <= ultimoM + 1e-6) continue;
      const got = await buscarCuadro(video, T[i] + 0.25 / fps);
      if (got !== null && Math.abs(got - T[i]) <= medio && procesar(got)) recuperados++;
    }
  }

  try {
    await listo;
    let m0 = await buscarCuadro(video, T[0] + 0.25 / fps);
    if (m0 === null) m0 = video.currentTime;
    procesar(m0);
    let tasa = 0.35;
    video.playbackRate = tasa;
    await new Promise((resolve, reject) => {
      let ocupado = false;
      let terminado = false;
      const terminar = () => { if (!terminado) { terminado = true; video.pause(); resolve(); } };
      const alCuadro = async (now, meta) => {
        if (terminado) return;
        if (senalCancelar?.cancelado) { terminado = true; video.pause(); reject(new Error('cancelado')); return; }
        const m = meta.mediaTime;
        if (!ocupado) {
          try {
            const salto = T.some((t, i) => !hechos.has(i) && t > ultimoM + medio && t < m - medio);
            if (salto) {
              ocupado = true; video.pause();
              await recuperarHasta(m);
              const back = await buscarCuadro(video, m + 0.25 / fps);
              if (back !== null) procesar(back);
              ocupado = false;
              if (ultimoM >= T[T.length - 1] - medio) return terminar();
              video.requestVideoFrameCallback(alCuadro);
              await video.play();
              return;
            }
            procesar(m);
            if (enc.encodeQueueSize > 6) {
              ocupado = true; video.pause();
              while (enc.encodeQueueSize > 2) await new Promise((r2) => setTimeout(r2, 10));
              ocupado = false;
              video.requestVideoFrameCallback(alCuadro);
              await video.play();
              return;
            }
            if (codificados % 15 === 0) {
              const nueva = Math.max(0.06, Math.min(1, 1000 / fps / (1.6 * msMedio + 6)));
              if (Math.abs(nueva - tasa) > 0.04) { tasa = nueva; video.playbackRate = tasa; }
              alProgreso?.({ fase: 'cuadros', hechos: hechos.size, total: T.length, recuperados, ms: msMedio, tasa });
            }
          } catch (e) { terminado = true; video.pause(); reject(e); return; }
        }
        if (m >= T[T.length - 1] - medio) return terminar();
        video.requestVideoFrameCallback(alCuadro);
      };
      video.onended = terminar;
      video.requestVideoFrameCallback(alCuadro);
      video.play().catch(reject);
    });
    // cuadros finales que la reproducción no alcanzó a entregar
    await recuperarHasta(T[T.length - 1] + 2 * medio);
    alProgreso?.({ fase: 'cerrando', hechos: hechos.size, total: T.length, recuperados });
    await enc.flush();
    if (errorCodif) throw errorCodif;
    enc.close();
  } finally {
    cerrar();
    if (enc.state !== 'closed') try { enc.close(); } catch { /* ya cerrado */ }
  }
  // esperar los PNG
  for (let k = 0; k < 100 && pngs.some((p) => !p.blob); k++) await new Promise((r2) => setTimeout(r2, 50));
  const mp4 = new Blob([mux.terminar(1e6 / fps)], { type: 'video/mp4' });
  const csv = csvTramo(r, { ta: T[0], tb: T[T.length - 1], fases, marcas, lecturas });
  const perdidos = T.length - hechos.size;
  return {
    mp4, pngs, csv,
    informe: {
      cuadrosTramo: T.length, codificados, enMp4: mux.cuadros, recuperados, perdidos, extra,
      segundos: (performance.now() - inicio) / 1000, codec: soporte.config.codec, ta: T[0], tb: T[T.length - 1], fps,
    },
  };
}

/**
 * Vista previa de un cuadro (para elegir los que se marcan): el trazado y la lectura se
 * calientan con los 3 s previos; la estela no se muestra (necesita los cuadros anteriores).
 */
export async function vistaPrevia({ lienzo, video, cap, reg, t, banda = '', ta = t, tb = t }) {
  const r = reg.resultado; const c = r.cuadros;
  await cargarFuentes();
  const det = await obtenerDetector();
  const medidor = crearMedidorOjos(det);
  const fases = fasesDeAnalisis(r);
  const sup = crearSuperposicion({ ancho: lienzo.width, alto: lienzo.height, derechaPersona: derechaPersonaDe(cap), banda, rangoGrados: rangoDeTramo(r, ta, tb) });
  const medio = 0.5 / r.fpsVideo;
  for (let i = 0; i < c.t.length && c.t[i] < t - medio; i++) if (c.t[i] >= t - 3.5) sup.cuadro({ t: c.t[i], ojos: null, x: c.x[i], y: c.y[i], fases });
  const med = medidor.medir(video, video.videoWidth, video.videoHeight, performance.now());
  const d = datosEn(c, t, medio);
  const s = sup.cuadro({ t, ojos: med?.ojos ?? null, x: d.x, y: d.y, fases });
  const ctx = lienzo.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  dibujarPrimitivas(ctx, s.primitivas, video);
  return s;
}
