// Modo demostración — dibuja las primitivas de superposicion.js en un contexto 2D de canvas.
// No decide nada: solo traduce. `fuente` es la imagen del cuadro (video, canvas o VideoFrame).
import { ESTILO } from './superposicion.js';

export function dibujarPrimitivas(ctx, primitivas, fuente) {
  for (const p of primitivas) {
    ctx.save();
    ctx.globalAlpha = p.alfa ?? 1;
    switch (p.tipo) {
      case 'rect':
        ctx.fillStyle = p.relleno; ctx.fillRect(p.x, p.y, p.w, p.h);
        break;
      case 'imagen':
        if (fuente) {
          const r = p.recorte;
          ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
          ctx.transform(...p.m);
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(fuente, 0, 0);
        }
        break;
      case 'circulo':
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 2 * Math.PI);
        if (p.relleno) { ctx.fillStyle = p.relleno; ctx.fill(); }
        if (p.trazo) { ctx.strokeStyle = p.trazo; ctx.lineWidth = p.ancho ?? 1; ctx.stroke(); }
        break;
      case 'linea': {
        ctx.strokeStyle = p.trazo; ctx.lineWidth = p.ancho ?? 1; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        if (p.alfas) {
          // segmentos con transparencia propia (estela)
          for (let i = 1; i < p.puntos.length; i++) {
            const a = p.puntos[i - 1]; const b = p.puntos[i];
            if (!a || !b) continue;
            ctx.globalAlpha = (p.alfa ?? 1) * (p.alfas[i] ?? 1);
            ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
          }
        } else {
          ctx.beginPath();
          let abierto = false;
          for (const q of p.puntos) {
            if (!q) { abierto = false; continue; }
            if (abierto) ctx.lineTo(q[0], q[1]); else { ctx.moveTo(q[0], q[1]); abierto = true; }
          }
          ctx.stroke();
        }
        break;
      }
      case 'flecha': {
        const ang = Math.atan2(p.y1 - p.y0, p.x1 - p.x0);
        const L = Math.hypot(p.x1 - p.x0, p.y1 - p.y0);
        const pu = Math.min(p.punta, L * 0.6);
        ctx.strokeStyle = p.trazo; ctx.fillStyle = p.trazo; ctx.lineWidth = p.ancho; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x0, p.y0); ctx.lineTo(p.x1 - Math.cos(ang) * pu * 0.8, p.y1 - Math.sin(ang) * pu * 0.8); ctx.stroke();
        punta(ctx, p.x1, p.y1, Math.cos(ang), Math.sin(ang), pu);
        break;
      }
      case 'punta':
        ctx.fillStyle = p.relleno;
        punta(ctx, p.x, p.y, p.dx, p.dy, p.tam);
        break;
      case 'texto': {
        ctx.font = `${p.peso ?? 400} ${p.tam}px ${ESTILO.fuente}`;
        ctx.textAlign = p.alinear ?? 'left';
        ctx.textBaseline = p.base ?? 'alphabetic';
        if (p.fondo) {
          const w = ctx.measureText(p.texto).width;
          const x0 = p.alinear === 'right' ? p.x - w : p.alinear === 'center' ? p.x - w / 2 : p.x;
          ctx.fillStyle = p.fondo;
          ctx.fillRect(x0 - p.tam * 0.25, p.y - p.tam * 0.62, w + p.tam * 0.5, p.tam * 1.24);
        }
        ctx.fillStyle = p.color;
        ctx.fillText(p.texto, p.x, p.y);
        break;
      }
      default:
        break;
    }
    ctx.restore();
  }
}

/** Punta de flecha rellena con el vértice en (x, y), apuntando en (dx, dy). */
function punta(ctx, x, y, dx, dy, tam) {
  const n = Math.hypot(dx, dy) || 1; const ux = dx / n; const uy = dy / n;
  const bx = x - ux * tam; const by = y - uy * tam;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(bx - uy * tam * 0.55, by + ux * tam * 0.55);
  ctx.lineTo(bx + uy * tam * 0.55, by - ux * tam * 0.55);
  ctx.closePath(); ctx.fill();
}

/** Espera a que IBM Plex Sans esté lista para dibujar en canvas. */
export async function cargarFuentes() {
  if (!document.fonts?.load) return;
  await Promise.all(['400', '500', '600'].map((w) => document.fonts.load(`${w} 30px "IBM Plex Sans"`)));
}
