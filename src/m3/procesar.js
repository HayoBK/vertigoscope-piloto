// M3 — Recorre un video ya grabado cuadro por cuadro con MediaPipe (navegador) y arma la
// serie que consume analisis.js. No es en tiempo real: el video se reproduce más lento si
// hace falta para que cada cuadro alcance a procesarse (requestVideoFrameCallback).
import { obtenerDetector, marcaTiempo, parpadeos, delegado } from './detector.js';
import { aPixeles, cajaCara, rasgosOjo, referencia, posicionEnCabeza, centroideIris, mascaraPoligono, CONTORNO_OJO, PUNTOS } from './geometria.js';

const MAX_RECORTE = 96;

export async function procesarVideo(blob, { refinar = true, duracionEstimada = null, alProgreso, senalCancelar } = {}) {
  if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) {
    throw new Error('Este navegador no permite recorrer el video cuadro por cuadro (falta requestVideoFrameCallback).');
  }
  const det = await obtenerDetector();
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.preload = 'auto';
  Object.assign(video.style, { position: 'fixed', left: '0', bottom: '0', width: '4px', height: '4px', opacity: '0.01', pointerEvents: 'none' });
  document.body.appendChild(video);
  video.src = url;
  await new Promise((res, rej) => {
    video.onloadedmetadata = res;
    video.onerror = () => rej(new Error('No se pudo abrir el video (formato no soportado por este navegador).'));
  });
  const W = video.videoWidth; const H = video.videoHeight;
  const dur = Number.isFinite(video.duration) ? video.duration : duracionEstimada;

  const lienzoB = document.createElement('canvas'); lienzoB.width = 16; lienzoB.height = 16;
  const cb = lienzoB.getContext('2d', { willReadFrequently: true });
  const lienzoO = document.createElement('canvas');
  const co = lienzoO.getContext('2d', { willReadFrequently: true });

  const serie = {
    t: [], ok: [], hA: [], vA: [], hB: [], vB: [], dhA: [], dvA: [], dhB: [], dvB: [],
    apA: [], apB: [], parA: [], parB: [], brillo: [], hMP: [], vMP: [], refinados: 0, irisRefPx: null,
  };
  let ref = null;
  let ultimoT = -1;
  let ultimoPresentado = null;
  let perdidos = 0;
  let msMedio = null;
  let tasa = 0.5;
  const inicio = performance.now();

  const brillo = (x, y, w, h) => {
    cb.drawImage(video, x, y, Math.max(1, w), Math.max(1, h), 0, 0, 16, 16);
    const d = cb.getImageData(0, 0, 16, 16).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    return s / 256;
  };

  const refinarOjo = (o, contorno) => {
    const r = o.irisPx / 2;
    const lado = Math.ceil(3 * r);
    const sx = Math.round(o.iris[0] - lado / 2); const sy = Math.round(o.iris[1] - lado / 2);
    if (sx < 0 || sy < 0 || sx + lado > W || sy + lado > H || r < 3) return null;
    const esc = Math.min(1, MAX_RECORTE / lado);
    const w = Math.max(8, Math.round(lado * esc));
    lienzoO.width = w; lienzoO.height = w;
    co.drawImage(video, sx, sy, lado, lado, 0, 0, w, w);
    const d = co.getImageData(0, 0, w, w).data;
    const g = new Float32Array(w * w);
    for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
    const k = w / lado;
    const mascara = contorno ? mascaraPoligono(w, w, contorno.map(([x, y]) => [(x - sx) * k, (y - sy) * k])) : null;
    const c = centroideIris(g, w, w, (o.iris[0] - sx) * k, (o.iris[1] - sy) * k, r * k * 1.3, { mascara });
    return c.ok ? [sx + c.cx / k, sy + c.cy / k] : null;
  };

  const terminado = new Promise((resolve, reject) => {
    const alCuadro = (now, meta) => {
      if (senalCancelar?.cancelado) { video.pause(); return reject(new Error('cancelado')); }
      const t = meta.mediaTime;
      if (ultimoPresentado !== null && meta.presentedFrames - ultimoPresentado > 1) perdidos += meta.presentedFrames - ultimoPresentado - 1;
      ultimoPresentado = meta.presentedFrames;
      if (t > ultimoT) {
        ultimoT = t;
        const t0 = performance.now();
        try {
          procesarCuadro(t);
        } catch (e) {
          video.pause();
          return reject(e);
        }
        const ms = performance.now() - t0;
        msMedio = msMedio === null ? ms : 0.9 * msMedio + 0.1 * ms;
        if (serie.t.length % 15 === 0) {
          // velocidad de reproducción: que cada cuadro tenga ~1,5 veces el tiempo de proceso
          const fps = serie.t.length > 2 ? (serie.t.length - 1) / Math.max(1e-3, serie.t[serie.t.length - 1] - serie.t[0]) : 30;
          const nueva = Math.max(0.08, Math.min(1, 1000 / fps / (1.5 * msMedio + 4)));
          if (Math.abs(nueva - tasa) > 0.05) { tasa = nueva; video.playbackRate = tasa; }
          alProgreso?.({ t, dur, cuadros: serie.t.length, perdidos, msPorCuadro: msMedio, tasa });
        }
      }
      video.requestVideoFrameCallback(alCuadro);
    };
    video.onended = () => resolve();
    video.requestVideoFrameCallback(alCuadro);
  });

  function procesarCuadro(t) {
    const res = det.detectForVideo(video, marcaTiempo(performance.now()));
    const lm = res.faceLandmarks?.[0];
    serie.t.push(t);
    if (!lm) {
      serie.ok.push(false);
      for (const c of ['hA', 'vA', 'hB', 'vB', 'dhA', 'dvA', 'dhB', 'dvB', 'apA', 'apB', 'parA', 'parB', 'hMP', 'vMP']) serie[c].push(NaN);
      serie.brillo.push(brillo(0, 0, W, H));
      return;
    }
    const px = aPixeles(lm, W, H);
    if (!ref) { ref = referencia(px); serie.irisRefPx = (ref.ojos[0].irisPx + ref.ojos[1].irisPx) / 2; }
    const ojos = [PUNTOS.ojoA, PUNTOS.ojoB].map((d) => rasgosOjo(px, d));
    let refinados = null;
    if (refinar) {
      refinados = ojos.map((o, k) => refinarOjo(o, CONTORNO_OJO[k].map((i) => px[i])));
      if (refinados[0] && refinados[1]) serie.refinados++;
      else refinados = refinados.map((r, k) => r ?? ojos[k].iris);
    }
    const pos = posicionEnCabeza(px, ref, refinados);
    const mp = refinar ? posicionEnCabeza(px, ref, null) : pos;
    const [a, b] = pos.ojos;
    const p = parpadeos(res);
    const caja = cajaCara(px);
    serie.ok.push(true);
    serie.hA.push(a.h); serie.vA.push(a.v); serie.hB.push(b.h); serie.vB.push(b.v);
    serie.dhA.push(a.dPx); serie.dvA.push(a.dVPx); serie.dhB.push(b.dPx); serie.dvB.push(b.dVPx);
    serie.apA.push(a.apertura); serie.apB.push(b.apertura);
    serie.parA.push(p.A); serie.parB.push(p.B);
    serie.hMP.push((mp.ojos[0].h + mp.ojos[1].h) / 2); serie.vMP.push((mp.ojos[0].v + mp.ojos[1].v) / 2);
    serie.brillo.push(brillo(Math.max(0, caja.x), Math.max(0, caja.y), Math.min(W - caja.x, caja.w), Math.min(H - caja.y, caja.h)));
  }

  video.playbackRate = tasa;
  try {
    await video.play();
    await terminado;
  } finally {
    video.pause();
    video.remove();
    URL.revokeObjectURL(url);
  }
  return {
    serie,
    video: { ancho: W, alto: H, duracion: serie.t.length ? serie.t[serie.t.length - 1] : dur },
    proceso: {
      cuadros: serie.t.length, perdidosEnAnalisis: perdidos, refinados: serie.refinados,
      segundos: (performance.now() - inicio) / 1000, msPorCuadro: msMedio, delegado,
    },
  };
}
