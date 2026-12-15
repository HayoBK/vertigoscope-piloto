// Modo demostración — puntos de los ojos en un cuadro (navegador): MediaPipe + el mismo
// refinamiento del centro del iris que usa el análisis (centroide de oscuridad dentro de la
// abertura palpebral). Devuelve lo que consume superposicion.js y la posición en el marco
// de la cabeza (para la lectura en vivo).
import { marcaTiempo } from '../m3/detector.js';
import { aPixeles, rasgosOjo, referencia, posicionEnCabeza, centroideIris, mascaraPoligono, CONTORNO_OJO, PUNTOS } from '../m3/geometria.js';

const MAX_RECORTE = 96;

export function crearMedidorOjos(det) {
  const lienzo = document.createElement('canvas');
  const ctx = lienzo.getContext('2d', { willReadFrequently: true });
  let ref = null;

  function refinar(fuente, W, H, o, contorno) {
    const r = o.irisPx / 2;
    const lado = Math.ceil(3 * r);
    const sx = Math.round(o.iris[0] - lado / 2); const sy = Math.round(o.iris[1] - lado / 2);
    if (sx < 0 || sy < 0 || sx + lado > W || sy + lado > H || r < 3) return null;
    const esc = Math.min(1, MAX_RECORTE / lado);
    const w = Math.max(8, Math.round(lado * esc));
    lienzo.width = w; lienzo.height = w;
    ctx.drawImage(fuente, sx, sy, lado, lado, 0, 0, w, w);
    const d = ctx.getImageData(0, 0, w, w).data;
    const g = new Float32Array(w * w);
    for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
    const k = w / lado;
    const mascara = mascaraPoligono(w, w, contorno.map(([x, y]) => [(x - sx) * k, (y - sy) * k]));
    const c = centroideIris(g, w, w, (o.iris[0] - sx) * k, (o.iris[1] - sy) * k, r * k * 1.3, { mascara });
    return c.ok ? [sx + c.cx / k, sy + c.cy / k] : null;
  }

  /**
   * fuente: video o canvas con el cuadro; W, H: su tamaño en pixeles; tMs: marca de tiempo.
   * Devuelve null sin cara, o { ojos: [{ iris, radio, parpados, valido }], pos, irisRefPx, parpadeo }.
   */
  function medir(fuente, W, H, tMs = performance.now()) {
    const res = det.detectForVideo(fuente, marcaTiempo(tMs));
    const lm = res.faceLandmarks?.[0];
    if (!lm) return null;
    const px = aPixeles(lm, W, H);
    if (!ref) ref = referencia(px);
    const rasgos = [PUNTOS.ojoA, PUNTOS.ojoB].map((d) => rasgosOjo(px, d));
    const contornos = CONTORNO_OJO.map((c) => c.map((i) => px[i]));
    const refinados = rasgos.map((o, k) => refinar(fuente, W, H, o, contornos[k]));
    const iris = rasgos.map((o, k) => refinados[k] ?? o.iris);
    const pos = posicionEnCabeza(px, ref, iris);
    const cats = res.faceBlendshapes?.[0]?.categories ?? [];
    const v = (n) => cats.find((c) => c.categoryName === n)?.score ?? 0;
    const parpadeo = [v('eyeBlinkRight'), v('eyeBlinkLeft')];
    return {
      ojos: rasgos.map((o, k) => ({ iris: iris[k], radio: o.irisPx / 2, parpados: contornos[k], valido: parpadeo[k] <= 0.5 })),
      pos,
      irisRefPx: (ref.ojos[0].irisPx + ref.ojos[1].irisPx) / 2,
    };
  }

  return { medir, reiniciar() { ref = null; } };
}
