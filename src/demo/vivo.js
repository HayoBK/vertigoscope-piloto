// Modo demostración — «En vivo»: la superposición sobre la vista de la cámara, recortada a
// los ojos y estabilizada con los cantos. Es para mostrar, no para medir: los grados salen
// del diámetro del iris (sin calibración) y el detector de fases rápidas corre sobre los
// últimos 3 s. Para medir se graba y se analiza.
import { obtenerDetector } from '../m3/detector.js';
import { gradosPorIris } from '../m3/senal.js';
import { crearSuperposicion, medirVentana, TRAZO_S } from './superposicion.js';
import { dibujarPrimitivas, cargarFuentes } from './lienzo.js';
import { crearMedidorOjos } from './ojos.js';

/**
 * Arranca la superposición en vivo sobre `video` (con la cámara ya abierta) dibujando en
 * `lienzo`. Devuelve { detener, recentrar, fijarBanda, estado }.
 */
export async function iniciarVivo({ video, lienzo, espejar = true, banda = '', alEstado } = {}) {
  await cargarFuentes();
  const det = await obtenerDetector();
  const medidor = crearMedidorOjos(det);
  const opciones = { ancho: lienzo.width, alto: lienzo.height, espejar, derechaPersona: espejar ? 1 : -1, banda };
  let sup = crearSuperposicion(opciones);
  const ctx = lienzo.getContext('2d');
  const buf = { t: [], x: [], y: [] };
  const fases = [];
  let activo = true;
  let t0 = null;
  let n = 0; let tFps = performance.now(); let fps = 0; let ms = 0;

  const alCuadro = (now, meta) => {
    if (!activo) return;
    const ini = performance.now();
    const t = ((meta.captureTime ?? meta.expectedDisplayTime ?? now) - (t0 ??= (meta.captureTime ?? meta.expectedDisplayTime ?? now))) / 1000;
    const med = medidor.medir(video, video.videoWidth, video.videoHeight, now);
    let x = NaN; let y = NaN;
    if (med && med.ojos.every((o) => o.valido)) {
      const [a, b] = med.pos.ojos;
      // cuadros de la cámara sin espejar: la derecha de la imagen es la izquierda de la persona
      x = -gradosPorIris((a.dPx + b.dPx) / 2, med.irisRefPx);
      y = -gradosPorIris((a.dVPx + b.dVPx) / 2, med.irisRefPx);
    }
    buf.t.push(t); buf.x.push(x); buf.y.push(y);
    while (buf.t.length && buf.t[0] < t - TRAZO_S) { buf.t.shift(); buf.x.shift(); buf.y.shift(); }
    // fases rápidas sobre la ventana de 3 s: las nuevas se marcan al detectarse
    const v = medirVentana(buf.t, buf.x, buf.y);
    if (v.estado === 'ok') {
      const ultima = fases.length ? fases[fases.length - 1].t : -Infinity;
      for (const e of v.eventos.filter((q) => q.eje === v.eje).sort((p, q) => p.t - q.t)) {
        if (e.t > ultima + 0.12 && e.t > t - 0.4) fases.push({ t: e.t, eje: e.eje, signo: e.signo, tMarca: t });
      }
      while (fases.length && fases[0].t < t - TRAZO_S - 0.5) fases.shift();
    }
    const s = sup.cuadro({ t, ojos: med?.ojos ?? null, x, y, fases });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    dibujarPrimitivas(ctx, s.primitivas, video);
    ms = 0.9 * ms + 0.1 * (performance.now() - ini);
    n++;
    if (performance.now() - tFps > 1000) {
      fps = (n * 1000) / (performance.now() - tFps); n = 0; tFps = performance.now();
      alEstado?.({ fps, ms, cara: !!med });
    }
    video.requestVideoFrameCallback(alCuadro);
  };
  video.requestVideoFrameCallback(alCuadro);

  return {
    detener() { activo = false; },
    recentrar() { medidor.reiniciar(); sup = crearSuperposicion(opciones); buf.t.length = 0; buf.x.length = 0; buf.y.length = 0; fases.length = 0; },
    fijarBanda(texto) { opciones.banda = texto; sup = crearSuperposicion(opciones); },
    get fps() { return fps; },
    get datos() { return { t: [...buf.t], x: [...buf.x], y: [...buf.y], fases: fases.map((f) => ({ ...f })) }; },
  };
}
