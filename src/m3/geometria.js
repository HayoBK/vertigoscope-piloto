// M3 — Geometría a partir de los puntos de MediaPipe Face Landmarker (478 puntos, con iris).
// Módulo puro: recibe coordenadas en pixeles; no toca el navegador.
//
// Posición del ojo en la órbita = centro del iris expresado en un marco fijo a la cabeza.
// El marco se obtiene ajustando una similitud 2D (traslación, rotación, escala) entre ~25
// puntos rígidos de la cara y los del cuadro de referencia. Promediar muchos puntos reduce
// el ruido frente a usar solo los dos cantos, y compensa movimientos de la cabeza.

export const PUNTOS = {
  ojoA: { canto1: 33, canto2: 133, sup: 159, inf: 145, iris: 468, borde: [469, 470, 471, 472] },
  ojoB: { canto1: 362, canto2: 263, sup: 386, inf: 374, iris: 473, borde: [474, 475, 476, 477] },
};

// Puntos rígidos: dorso y punta de la nariz, glabela, frente, cantos, pómulos. Sin párpados ni boca.
export const RIGIDOS = [1, 4, 5, 6, 8, 9, 10, 151, 168, 195, 197, 33, 133, 362, 263, 234, 454, 127, 356, 93, 323, 116, 345, 50, 280];

/**
 * Similitud 2D por mínimos cuadrados que lleva src a dst: dst ≈ s·R·src + t.
 * Devuelve { a, b, tx, ty } con [x'; y'] = [a −b; b a][x; y] + [tx; ty].
 */
export function similitud(src, dst) {
  const n = src.length;
  let msx = 0; let msy = 0; let mdx = 0; let mdy = 0;
  for (let i = 0; i < n; i++) { msx += src[i][0]; msy += src[i][1]; mdx += dst[i][0]; mdy += dst[i][1]; }
  msx /= n; msy /= n; mdx /= n; mdy /= n;
  let sxx = 0; let sab = 0; let sba = 0;
  for (let i = 0; i < n; i++) {
    const x = src[i][0] - msx; const y = src[i][1] - msy;
    const u = dst[i][0] - mdx; const v = dst[i][1] - mdy;
    sxx += x * x + y * y;
    sab += x * u + y * v;
    sba += x * v - y * u;
  }
  const a = sab / sxx;
  const b = sba / sxx;
  return { a, b, tx: mdx - (a * msx - b * msy), ty: mdy - (b * msx + a * msy) };
}

export function aplicarSim(T, [x, y]) {
  return [T.a * x - T.b * y + T.tx, T.b * x + T.a * y + T.ty];
}

export const escalaSim = (T) => Math.hypot(T.a, T.b);

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const medio = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];

/** Rasgos de un ojo en pixeles de la imagen. */
export function rasgosOjo(px, def) {
  const c1 = px[def.canto1];
  const c2 = px[def.canto2];
  const ancho = dist(c1, c2);
  const irisPx = (dist(px[def.borde[0]], px[def.borde[2]]) + dist(px[def.borde[1]], px[def.borde[3]])) / 2;
  return {
    iris: px[def.iris],
    irisPx,
    ancho,
    centroCantos: medio(c1, c2),
    apertura: dist(px[def.sup], px[def.inf]) / ancho,
  };
}

/** Convierte los puntos normalizados de MediaPipe a pixeles. */
export function aPixeles(lm, ancho, alto) {
  return lm.map((p) => [p.x * ancho, p.y * alto]);
}

/** Caja que contiene la cara (pixeles). */
export function cajaCara(px) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const [x, y] of px) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Refinamiento subpíxel del centro del iris en un recorte en escala de grises (0–255).
 * Centroide ponderado por oscuridad dentro de un círculo de radio r alrededor del centro
 * inicial, iterado hasta converger. Umbral entre el iris (oscuro) y la esclerótica: punto medio entre los
 * percentiles 10 y 90 del recorte.
 * Devuelve { cx, cy, ok } en coordenadas del recorte.
 */
/** Contorno de la abertura palpebral (16 puntos de la malla de MediaPipe, en orden). */
export const CONTORNO_OJO = [
  [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
  [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398],
];

/** Máscara (1 = dentro) de un polígono [[x,y],…] en una grilla w×h (centros de píxel). */
export function mascaraPoligono(w, h, poli) {
  const m = new Uint8Array(w * h);
  const n = poli.length;
  for (let j = 0; j < h; j++) {
    const y = j + 0.5;
    const cortes = [];
    for (let a = 0, b = n - 1; a < n; b = a++) {
      const [xa, ya] = poli[a]; const [xb, yb] = poli[b];
      if ((ya > y) !== (yb > y)) cortes.push(xa + ((y - ya) / (yb - ya)) * (xb - xa));
    }
    cortes.sort((p, q) => p - q);
    for (let k = 0; k + 1 < cortes.length; k += 2) {
      const i0 = Math.max(0, Math.ceil(cortes[k] - 0.5)); const i1 = Math.min(w - 1, Math.floor(cortes[k + 1] - 0.5));
      for (let i = i0; i <= i1; i++) m[j * w + i] = 1;
    }
  }
  return m;
}

/**
 * Centro del iris por centroide de oscuridad. Con `mascara` solo cuentan los píxeles dentro
 * de la abertura del ojo (iris contra esclera): la piel y las pestañas no lo arrastran.
 */
export function centroideIris(gris, w, h, cx, cy, r, { iter = 10, tol = 0.01, mascara = null } = {}) {
  const vals = (mascara ? Array.from(gris).filter((_, i) => mascara[i]) : Array.from(gris)).sort((p, q) => p - q);
  if (vals.length < 20) return { cx, cy, ok: false };
  const p10 = vals[Math.floor(0.1 * (vals.length - 1))];
  const p90 = vals[Math.floor(0.9 * (vals.length - 1))];
  if (p90 - p10 < 15) return { cx, cy, ok: false };
  const umbral = (p10 + p90) / 2;
  let x = cx; let y = cy;
  for (let it = 0; it < iter; it++) {
    let sw = 0; let sx = 0; let sy = 0;
    const r2 = r * r;
    const ya = Math.max(0, Math.floor(y - r)); const yb = Math.min(h - 1, Math.ceil(y + r));
    const xa = Math.max(0, Math.floor(x - r)); const xb = Math.min(w - 1, Math.ceil(x + r));
    for (let j = ya; j <= yb; j++) {
      for (let i = xa; i <= xb; i++) {
        const dx = i + 0.5 - x; const dy = j + 0.5 - y;
        if (dx * dx + dy * dy > r2) continue;
        if (mascara && !mascara[j * w + i]) continue;
        const peso = umbral - gris[j * w + i];
        if (peso <= 0) continue;
        sw += peso; sx += peso * (i + 0.5); sy += peso * (j + 0.5);
      }
    }
    if (sw <= 0) return { cx, cy, ok: false };
    const nx = sx / sw; const ny = sy / sw;
    if (Math.hypot(nx - cx, ny - cy) > r) return { cx, cy, ok: false };
    const mov = Math.hypot(nx - x, ny - y);
    x = nx; y = ny;
    if (mov < tol) break;
  }
  return { cx: x, cy: y, ok: true };
}

/**
 * Posición de cada ojo en el marco de la cabeza de referencia.
 * ref: { rigidos: [[x,y]...], ojos: [{ centroCantos, ancho, irisPx }, ...] } del cuadro de referencia.
 * irisRefinado: centros refinados por ojo en pixeles de la imagen (o null para usar MediaPipe).
 * Devuelve por ojo h, v (desplazamiento del iris respecto del centro de los cantos de
 * referencia, en anchos de ojo; h > 0 = derecha de la imagen, v > 0 = abajo de la imagen),
 * dPx (desplazamiento horizontal en px de la referencia) y la apertura palpebral.
 */
export function posicionEnCabeza(px, ref, irisRefinado = null) {
  const T = similitud(RIGIDOS.map((i) => px[i]), ref.rigidos);
  const ojos = [PUNTOS.ojoA, PUNTOS.ojoB].map((def, k) => {
    const r = rasgosOjo(px, def);
    const iris = irisRefinado?.[k] ?? r.iris;
    const [ix, iy] = aplicarSim(T, iris);
    const o = ref.ojos[k];
    // eje horizontal del ojo de referencia
    const ux = o.u[0]; const uy = o.u[1];
    const dx = ix - o.centroCantos[0]; const dy = iy - o.centroCantos[1];
    const dh = dx * ux + dy * uy;
    const dv = -dx * uy + dy * ux;
    return { h: dh / o.ancho, v: dv / o.ancho, dPx: dh, dVPx: dv, apertura: r.apertura, irisPx: r.irisPx * escalaSim(T) };
  });
  return { ojos, escala: escalaSim(T) };
}

/** Construye la referencia a partir de un cuadro (pixeles). */
export function referencia(px) {
  return {
    rigidos: RIGIDOS.map((i) => px[i]),
    ojos: [PUNTOS.ojoA, PUNTOS.ojoB].map((def) => {
      const r = rasgosOjo(px, def);
      const c1 = px[def.canto1]; const c2 = px[def.canto2];
      // u apunta hacia la derecha de la imagen
      const [a, b] = c1[0] <= c2[0] ? [c1, c2] : [c2, c1];
      const L = dist(a, b);
      return { centroCantos: r.centroCantos, ancho: r.ancho, irisPx: r.irisPx, u: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] };
    }),
  };
}
