// M2 — Estímulo en pantalla durante la autograbación (navegador).
// Recorre los bloques con requestAnimationFrame y mide los tiempos reales: t0 = primer
// cuadro en que se pintó el destello; t1 = primer cuadro después del bloque. Todo en el
// reloj de la grabación (s desde el evento «start» del grabador).
import { DESTELLO_S, PAUSA_S, PAUSA_INICIAL_S, objetivo, faseOkn } from './protocolo.js';

const FONDO = '#101010';

/**
 * @param lienzo canvas a pantalla completa
 * @param geo geometría (protocolo.geometria) para el tamaño actual del lienzo, en px CSS
 * @param bloques secuencia (protocolo.construirSecuencia)
 * @param tCero performance.now() del inicio de la grabación
 * @returns Promise de { bloques medidos, cuadros del estímulo } ; cancelar() la interrumpe
 */
export function ejecutarSecuencia({ lienzo, geo, bloques, tCero, alCambiarBloque }) {
  const ctx = lienzo.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  lienzo.width = Math.round(geo.anchoPx * dpr);
  lienzo.height = Math.round(geo.altoPx * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const medidos = bloques.map((b) => ({ ...b, t0: null, t1: null, muestras: [], cuadros: 0 }));
  const intervalos = [];
  let cancelado = false;
  let k = -1; // bloque actual (−1 = pausa inicial)
  let enPausa = true;
  let finPausa = null;
  let tPrevio = null;
  const pxPorGrado = geo.gradosAPx(1);

  let resolver;
  const promesa = new Promise((r) => { resolver = r; });

  const cuadro = (ts) => {
    if (cancelado) return;
    const t = (ts - tCero) / 1000;
    if (tPrevio !== null) intervalos.push(t - tPrevio);
    tPrevio = t;
    if (finPausa === null) finPausa = t + PAUSA_INICIAL_S;

    if (enPausa) {
      if (t >= finPausa) {
        k++;
        if (k >= medidos.length) return terminar();
        enPausa = false;
        medidos[k].t0 = t;
        alCambiarBloque?.(k, medidos[k]);
      } else {
        dibujarPausa(ctx, geo, medidos[k + 1], finPausa - t);
        return requestAnimationFrame(cuadro);
      }
    }
    const b = medidos[k];
    const tb = t - b.t0;
    if (tb >= b.dur) {
      b.t1 = t;
      enPausa = true;
      finPausa = t + PAUSA_S;
      if (k + 1 >= medidos.length) finPausa = t + 0.5;
      dibujarPausa(ctx, geo, medidos[k + 1], PAUSA_S);
      return requestAnimationFrame(cuadro);
    }
    b.cuadros++;
    if (tb < DESTELLO_S) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, geo.anchoPx, geo.altoPx);
    } else if (b.tipo === 'okn') {
      const f = faseOkn(b, tb);
      dibujarFranjas(ctx, geo, b, f, pxPorGrado);
      b.muestras.push([round(t, 4), round(f.x, 3), round(f.y, 3)]);
    } else {
      const o = objetivo(b, tb);
      dibujarPunto(ctx, geo, o);
      if (o) b.muestras.push([round(t, 4), round(o.x, 3), round(o.y, 3)]);
    }
    requestAnimationFrame(cuadro);
  };

  function terminar() {
    // velocidad lograda de las franjas (regresión de la fase dibujada contra el tiempo)
    for (const b of medidos) {
      if (b.tipo === 'okn' && b.muestras.length > 10) {
        const ej = b.params.dir === 'der' || b.params.dir === 'izq' ? 1 : 2;
        b.params = { ...b.params, velLograda: Math.abs(pendiente(b.muestras.map((m) => m[0]), b.muestras.map((m) => m[ej]))) };
      }
    }
    const iv = intervalos.slice().sort((a, c) => a - c);
    resolver({
      bloques: medidos,
      estimulo: {
        cuadros: intervalos.length + 1,
        hz: iv.length ? 1 / iv[iv.length >> 1] : null,
        saltos: intervalos.filter((d) => d > 0.05).length,
        maxIntervaloMs: iv.length ? iv[iv.length - 1] * 1000 : null,
      },
    });
  }

  requestAnimationFrame(cuadro);
  return {
    promesa,
    cancelar() {
      cancelado = true;
      resolver({ bloques: medidos, cancelado: true, estimulo: null });
    },
  };
}

function round(x, d) { const f = 10 ** d; return Math.round(x * f) / f; }

function pendiente(x, y) {
  const n = x.length; const mx = x.reduce((s, q) => s + q, 0) / n; const my = y.reduce((s, q) => s + q, 0) / n;
  let sxy = 0; let sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; }
  return sxy / sxx;
}

function dibujarPausa(ctx, geo, siguiente, resta) {
  ctx.fillStyle = FONDO;
  ctx.fillRect(0, 0, geo.anchoPx, geo.altoPx);
  if (siguiente && resta > 0.5) {
    ctx.fillStyle = '#8a8a8a';
    ctx.font = `${Math.max(14, Math.round(geo.altoPx / 22))}px -apple-system, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(siguiente.etiqueta, geo.anchoPx / 2, geo.altoPx / 2 - geo.altoPx * 0.12);
  }
  // punto central tenue para dejar la mirada al centro
  const c = geo.aPantalla(0, 0);
  ctx.fillStyle = '#5a5a5a';
  ctx.beginPath(); ctx.arc(c.x, c.y, 5, 0, 2 * Math.PI); ctx.fill();
}

function dibujarPunto(ctx, geo, o) {
  ctx.fillStyle = FONDO;
  ctx.fillRect(0, 0, geo.anchoPx, geo.altoPx);
  if (!o) return;
  const p = geo.aPantalla(o.x, o.y);
  const r = Math.max(7, geo.gradosAPx(0.35));
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 2 * Math.PI); ctx.fill();
  ctx.fillStyle = '#000000';
  ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(2, r * 0.25), 0, 2 * Math.PI); ctx.fill();
}

function dibujarFranjas(ctx, geo, b, fase, pxPorGrado) {
  const periodo = pxPorGrado / b.params.frecEspacial; // px por ciclo (en el centro de la pantalla)
  const horizontal = b.params.dir === 'der' || b.params.dir === 'izq';
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, geo.anchoPx, geo.altoPx);
  ctx.fillStyle = '#ffffff';
  if (horizontal) {
    const off = (((fase.x * pxPorGrado) % periodo) + periodo) % periodo;
    for (let x = off - periodo; x < geo.anchoPx; x += periodo) ctx.fillRect(x, 0, periodo / 2, geo.altoPx);
  } else {
    // y > 0 = arriba: en pantalla las franjas suben (y de pantalla disminuye)
    const off = (((-fase.y * pxPorGrado) % periodo) + periodo) % periodo;
    for (let y = off - periodo; y < geo.altoPx; y += periodo) ctx.fillRect(0, y, geo.anchoPx, periodo / 2);
  }
}
