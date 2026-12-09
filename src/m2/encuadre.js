// M2 — Encuadre en vivo: detecta la cara ~8 veces por segundo sobre la vista previa,
// mide distancia, luz y centrado, y dibuja los ojos sobre la vista previa.
// Solo antes de grabar: durante la grabación no se detecta nada (para no perder cuadros).
import { obtenerDetector, marcaTiempo } from '../m3/detector.js';
import { aPixeles, cajaCara, rasgosOjo, PUNTOS } from '../m3/geometria.js';
import { semaforo } from './semaforo.js';

export async function iniciarEncuadre(video, lienzo, { espejo = false, alMedir }) {
  const det = await obtenerDetector();
  const muestra = document.createElement('canvas');
  const mctx = muestra.getContext('2d', { willReadFrequently: true });
  let activo = true;
  let timer = null;

  const paso = () => {
    if (!activo) return;
    if (video.readyState >= 2 && video.videoWidth) {
      const W = video.videoWidth; const H = video.videoHeight;
      const res = det.detectForVideo(video, marcaTiempo(performance.now()));
      const lm = res.faceLandmarks?.[0];
      let m = { cara: false };
      let ojos = null;
      if (lm) {
        const px = aPixeles(lm, W, H);
        const caja = cajaCara(px);
        ojos = [PUNTOS.ojoA, PUNTOS.ojoB].map((d) => rasgosOjo(px, d));
        // zona de los ojos para medir la luz
        const xs = ojos.flatMap((o) => [o.centroCantos[0] - o.ancho, o.centroCantos[0] + o.ancho]);
        const ys = ojos.flatMap((o) => [o.centroCantos[1] - o.ancho * 0.5, o.centroCantos[1] + o.ancho * 0.5]);
        const x0 = Math.max(0, Math.min(...xs)); const x1 = Math.min(W, Math.max(...xs));
        const y0 = Math.max(0, Math.min(...ys)); const y1 = Math.min(H, Math.max(...ys));
        muestra.width = 48; muestra.height = 16;
        mctx.drawImage(video, x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0), 0, 0, 48, 16);
        const d = mctx.getImageData(0, 0, 48, 16).data;
        let s = 0; let sat = 0;
        for (let i = 0; i < d.length; i += 4) {
          const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          s += l; if (l > 250) sat++;
        }
        const cx = (ojos[0].centroCantos[0] + ojos[1].centroCantos[0]) / 2 / W;
        const cy = (ojos[0].centroCantos[1] + ojos[1].centroCantos[1]) / 2 / H;
        m = {
          cara: true, irisPx: (ojos[0].irisPx + ojos[1].irisPx) / 2, anchoCaraRel: caja.w / W,
          brillo: s / (d.length / 4), saturados: sat / (d.length / 4), cx: espejo ? 1 - cx : cx, cy,
        };
      }
      dibujar(lienzo, video, ojos, espejo);
      alMedir?.({ medida: m, estado: semaforo(m), resolucion: `${W}×${H}` });
    }
    timer = setTimeout(paso, 120);
  };
  paso();
  return () => { activo = false; clearTimeout(timer); lienzo.getContext('2d').clearRect(0, 0, lienzo.width, lienzo.height); };
}

function dibujar(lienzo, video, ojos, espejo) {
  const r = lienzo.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  if (lienzo.width !== Math.round(r.width * dpr)) { lienzo.width = Math.round(r.width * dpr); lienzo.height = Math.round(r.height * dpr); }
  const ctx = lienzo.getContext('2d');
  ctx.clearRect(0, 0, lienzo.width, lienzo.height);
  if (!ojos) return;
  // el video se muestra con object-fit: cover
  const W = video.videoWidth; const H = video.videoHeight;
  const s = Math.max(lienzo.width / W, lienzo.height / H);
  const ox = (lienzo.width - W * s) / 2; const oy = (lienzo.height - H * s) / 2;
  const map = ([x, y]) => [espejo ? lienzo.width - (ox + x * s) : ox + x * s, oy + y * s];
  ctx.lineWidth = 2 * dpr;
  for (const o of ojos) {
    const [x, y] = map(o.iris);
    ctx.strokeStyle = '#3ee0c5';
    ctx.beginPath(); ctx.arc(x, y, (o.irisPx / 2) * s, 0, 2 * Math.PI); ctx.stroke();
    ctx.fillStyle = '#3ee0c5';
    ctx.beginPath(); ctx.arc(x, y, 2 * dpr, 0, 2 * Math.PI); ctx.fill();
  }
}
