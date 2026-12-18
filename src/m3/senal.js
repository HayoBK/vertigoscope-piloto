// M3 — Procesamiento de la señal de posición ocular. Módulo puro (sin navegador),
// probado con señales sintéticas de velocidad conocida (tests/m3.senal.test.js).
//
// Unidades: tiempo en s, posición en grados, velocidad en °/s. NaN = muestra inválida
// (sin cara, parpadeo o hueco). Toda función tolera NaN.

export const ANALIZABLE_MIN = 0.8; // fracción de cuadros válidos para declarar un bloque analizable

// ---------------------------------------------------------------------------
// Estadística robusta
// ---------------------------------------------------------------------------
export function mediana(a) {
  const v = a.filter((x) => Number.isFinite(x)).sort((p, q) => p - q);
  if (!v.length) return NaN;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Desviación absoluta mediana escalada a σ (×1,4826). */
export function mad(a, centro = mediana(a)) {
  return 1.4826 * mediana(a.map((x) => Math.abs(x - centro)));
}

export function fraccionValida(a) {
  if (!a.length) return 0;
  return a.filter((x) => Number.isFinite(x)).length / a.length;
}

// ---------------------------------------------------------------------------
// Limpieza
// ---------------------------------------------------------------------------
/** Marca como inválidas n muestras antes y después de cada inválida (bordes del parpadeo). */
export function dilatarInvalidos(x, n) {
  const y = x.slice();
  for (let i = 0; i < x.length; i++) {
    if (!Number.isFinite(x[i])) {
      for (let k = Math.max(0, i - n); k <= Math.min(x.length - 1, i + n); k++) y[k] = NaN;
    }
  }
  return y;
}

/**
 * Remuestrea a frecuencia fija fs por interpolación lineal entre muestras válidas.
 * Los huecos de más de maxHueco segundos quedan en NaN (no se inventa señal).
 */
export function remuestrear(t, x, fs, maxHueco = 0.1) {
  const idx = [];
  for (let i = 0; i < t.length; i++) if (Number.isFinite(x[i]) && Number.isFinite(t[i])) idx.push(i);
  if (!t.length) return { t: [], x: [] };
  const tIni = Math.ceil(t[0] * fs - 1e-9) / fs;
  const tFin = t[t.length - 1];
  const n = Math.max(0, Math.floor((tFin - tIni) * fs + 1e-9) + 1);
  const ts = new Array(n);
  const xs = new Array(n).fill(NaN);
  let j = 0;
  for (let k = 0; k < n; k++) {
    const tk = tIni + k / fs;
    ts[k] = tk;
    while (j + 1 < idx.length && t[idx[j + 1]] <= tk) j++;
    if (!idx.length) continue;
    const a = idx[j];
    if (Math.abs(t[a] - tk) < 1e-9) { xs[k] = x[a]; continue; }
    if (j + 1 >= idx.length || t[a] > tk) continue;
    const b = idx[j + 1];
    if (t[b] - t[a] > maxHueco) continue;
    const f = (tk - t[a]) / (t[b] - t[a]);
    xs[k] = x[a] + f * (x[b] - x[a]);
  }
  return { t: ts, x: xs };
}

/** Mediana móvil de ventana impar k; NaN si la ventana tiene menos de la mitad válida. */
export function medianaMovil(x, k = 3) {
  const h = k >> 1;
  return x.map((_, i) => {
    if (!Number.isFinite(x[i])) return NaN;
    const w = [];
    for (let j = i - h; j <= i + h; j++) if (j >= 0 && j < x.length && Number.isFinite(x[j])) w.push(x[j]);
    return w.length > h ? mediana(w) : NaN;
  });
}

/** Ventana de derivación según la frecuencia de muestreo (~65–85 ms). */
export function ventanaDerivada(fs) {
  return fs <= 40 ? 3 : 5;
}

/**
 * Derivada por Savitzky-Golay (ajuste local lineal/cuadrático; ventana impar w).
 * Con w = 3 es la diferencia central. NaN si falta alguna muestra de la ventana.
 */
export function derivada(x, fs, w = ventanaDerivada(fs)) {
  const h = w >> 1;
  let s2 = 0;
  for (let k = -h; k <= h; k++) s2 += k * k;
  return x.map((_, i) => {
    if (i - h < 0 || i + h >= x.length) return NaN;
    let acc = 0;
    for (let k = -h; k <= h; k++) {
      const xv = x[i + k];
      if (!Number.isFinite(xv)) return NaN;
      acc += k * xv;
    }
    return (acc / s2) * fs;
  });
}

/**
 * σ del ruido de velocidad estimada desde la posición: σx por la DAM de la segunda
 * diferencia (/√6), propagada por los coeficientes k/Σk² del derivador.
 */
export function ruidoVelocidad(x, fs) {
  const d2 = [];
  for (let i = 1; i + 1 < x.length; i++) {
    const q = x[i + 1] - 2 * x[i] + x[i - 1];
    if (Number.isFinite(q)) d2.push(q);
  }
  const sx = mad(d2, 0) / Math.sqrt(6);
  const h = ventanaDerivada(fs) >> 1;
  let s2 = 0;
  for (let k = -h; k <= h; k++) s2 += k * k;
  return (sx * fs) / Math.sqrt(s2);
}

/** Cadena estándar: mediana 3 + derivada. Devuelve posición filtrada y velocidad. */
export function preparar(x, fs) {
  const xf = medianaMovil(x, 3);
  return { x: xf, v: derivada(xf, fs) };
}

// ---------------------------------------------------------------------------
// Fases rápidas
// ---------------------------------------------------------------------------
/**
 * Detecta fases rápidas (o sacadas) como desviaciones de la velocidad respecto de una
 * base: la mediana de la velocidad (nistagmo) o la velocidad del objetivo × ganancia
 * (seguimiento). Umbral adaptativo: max(umbralMin, k·σ robusta de la desviación).
 */
export function fasesRapidas(v, fs, { k = 4, umbralMin = 20, base = null, iter = 3, x = null } = {}) {
  // Iterativo: la base (sin objetivo) y la σ se reestiman solo con las muestras de fase
  // lenta, para que muchas fases rápidas no inflen el umbral. En la primera pasada, si se
  // entrega la posición x, la σ sale del ruido de posición (segunda diferencia), que no se
  // contamina aunque las fases rápidas sean frecuentes.
  let b = base ?? new Array(v.length).fill(mediana(v));
  let lenta = v.map((vi) => Number.isFinite(vi));
  let res = null;
  for (let it = 0; it < iter; it++) {
    const d = v.map((vi, i) => vi - b[i]);
    const dl = d.filter((_, i) => lenta[i]);
    const sigma = it === 0 && x ? ruidoVelocidad(x, fs) : mad(dl, mediana(dl));
    const umbral = Math.max(umbralMin, k * (Number.isFinite(sigma) ? sigma : 0));
    res = detectarSobreUmbral(v, d, umbral, fs);
    lenta = res.lenta;
    if (!base) {
      const m = mediana(v.filter((_, i) => lenta[i]));
      if (Number.isFinite(m)) b = new Array(v.length).fill(m);
    }
  }
  return res;
}

function detectarSobreUmbral(v, d, umbral, fs) {
  const sobre = d.map((di) => Number.isFinite(di) && Math.abs(di) > umbral);
  const eventos = [];
  let i = 0;
  while (i < d.length) {
    if (!sobre[i]) { i++; continue; }
    let j = i;
    // une tramos separados por una sola muestra bajo el umbral con el mismo signo
    while (j + 1 < d.length && (sobre[j + 1] || (j + 2 < d.length && sobre[j + 2] && Math.sign(d[j + 2]) === Math.sign(d[i])))) j++;
    let pico = 0;
    for (let q = i; q <= j; q++) if (Number.isFinite(d[q]) && Math.abs(d[q]) > Math.abs(pico)) pico = d[q];
    eventos.push({ i0: i, i1: j, pico, signo: Math.sign(pico), t: i / fs });
    i = j + 1;
  }
  // máscara de fase lenta: válida y lejos (±1 muestra) de cualquier evento
  const lenta = v.map((vi) => Number.isFinite(vi));
  for (const e of eventos) for (let q = Math.max(0, e.i0 - 1); q <= Math.min(v.length - 1, e.i1 + 1); q++) lenta[q] = false;
  return { eventos, umbral, lenta };
}

/**
 * Nistagmo en un tramo de posición x (grados, muestreo uniforme fs).
 * spv: velocidad de fase lenta (mediana entre fases rápidas, con signo).
 * dirRapida: signo mayoritario de las fases rápidas (+1 / −1 / 0).
 */
export function analizarNistagmo(x, fs, opciones = {}) {
  const { x: xf, v } = preparar(x, fs);
  const { eventos, umbral, lenta } = fasesRapidas(v, fs, { x: xf, ...opciones });
  const vLenta = v.filter((_, i) => lenta[i]);
  const spv = mediana(vLenta);
  const durValida = x.filter((q) => Number.isFinite(q)).length / fs;
  const pos = eventos.filter((e) => e.signo > 0).length;
  const neg = eventos.length - pos;
  const dirRapida = eventos.length ? (pos > neg ? 1 : neg > pos ? -1 : 0) : 0;
  // fases rápidas opuestas a la fase lenta, como se espera en un nistagmo
  const opuestas = Number.isFinite(spv) && spv !== 0 ? eventos.filter((e) => e.signo === -Math.sign(spv)).length : 0;
  const consistencia = eventos.length ? opuestas / eventos.length : 0;
  const frecuencia = durValida > 0 ? opuestas / durValida : 0;
  const presente = opuestas >= 3 && consistencia >= 0.7 && Math.abs(spv) >= 1;
  return {
    spv, dirRapida, nFases: eventos.length, nOpuestas: opuestas, consistencia, frecuencia, presente,
    umbral, nLentas: vLenta.length, durValida, eventos, v,
  };
}

// ---------------------------------------------------------------------------
// Seguimiento
// ---------------------------------------------------------------------------
/**
 * Seguimiento de un objetivo de velocidad conocida.
 * ganancia: pendiente (por el origen) de la velocidad ocular sobre la del objetivo, en
 * fase lenta (sin sacadas) y lejos de los cambios de sentido (±0,15 s).
 * errorRms: error de posición tras quitar el desfase mediano.
 */
export function analizarSeguimiento(x, xObj, vObj, fs) {
  const { x: xf, v } = preparar(x, fs);
  const lejos = Math.round(0.15 * fs);
  const util = vObj.map((vo, i) => {
    if (!Number.isFinite(vo) || vo === 0) return false;
    for (let q = Math.max(0, i - lejos); q <= Math.min(vObj.length - 1, i + lejos); q++) {
      if (Math.sign(vObj[q]) !== Math.sign(vo)) return false;
    }
    return true;
  });
  const g0 = mediana(v.map((vi, i) => (util[i] ? vi / vObj[i] : NaN)));
  const base = vObj.map((vo) => (Number.isFinite(g0) ? g0 : 1) * vo);
  const { eventos, lenta } = fasesRapidas(v, fs, { base, k: 4, umbralMin: 20, x: xf });
  let num = 0;
  let den = 0;
  for (let i = 0; i < v.length; i++) {
    if (util[i] && lenta[i] && Number.isFinite(v[i])) { num += v[i] * vObj[i]; den += vObj[i] * vObj[i]; }
  }
  const ganancia = den > 0 ? num / den : NaN;
  const e = xf.map((xi, i) => xi - xObj[i]);
  const off = mediana(e);
  const ev = e.filter((q) => Number.isFinite(q)).map((q) => (q - off) ** 2);
  const errorRms = ev.length ? Math.sqrt(ev.reduce((s, q) => s + q, 0) / ev.length) : NaN;
  const durValida = x.filter((q) => Number.isFinite(q)).length / fs;
  return { ganancia, errorRms, desfase: off, nSacadas: eventos.length, frecSacadas: durValida ? eventos.length / durValida : 0, eventos, v };
}

// ---------------------------------------------------------------------------
// Calibración
// ---------------------------------------------------------------------------
function resolver3(A, b) {
  const M = A.map((f, i) => [...f, b[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k];
    }
  }
  return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
}

/**
 * Ajuste lineal de la posición ocular normalizada (h, v) a grados (x, y) con los puntos
 * de calibración: x = a0 + a1·h + a2·v ; y = b0 + b1·h + b2·v.
 * Absorbe el espejado de la cámara y la escala de cada persona.
 */
/**
 * Mapa lineal (h, v) → grados con los 5 puntos. Cada eje se acepta por separado si su residuo
 * es bajo y, cuando se da `esperada` (°/unidad según la geometría del iris), si su ganancia
 * está entre 0,5 y 2,5 veces la esperada: con 5 puntos y 3 parámetros un eje sin señal puede
 * ajustar con residuo bajo y ganancia enorme.
 * Signo: v > 0 es abajo en la imagen e y > 0 es arriba en grados, y la cámara nunca invierte
 * el eje vertical; por eso la ganancia vertical (∂y/∂v) debe ser negativa (`signoY = -1`).
 * Un ajuste de signo contrario (puntos de arriba y abajo confundidos por los párpados o por
 * mala fijación) invertiría todo el eje: se descarta y el vertical pasa al respaldo por iris.
 * El horizontal no se restringe (`signoX = 0`): el espejado de la cámara cambia su signo.
 */
export function calibrarLineal(puntos, { rmsMax = 2.5, esperada = null, signoX = 0, signoY = -1 } = {}) {
  const p = puntos.filter((q) => [q.h, q.v, q.x, q.y].every(Number.isFinite));
  if (p.length < 4) return { ok: false, motivo: `solo ${p.length} puntos con datos` };
  const ATA = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const ATx = [0, 0, 0];
  const ATy = [0, 0, 0];
  for (const q of p) {
    const f = [1, q.h, q.v];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) ATA[r][c] += f[r] * f[c];
      ATx[r] += f[r] * q.x;
      ATy[r] += f[r] * q.y;
    }
  }
  const cx = resolver3(ATA, ATx);
  const cy = resolver3(ATA, ATy);
  if (!cx || !cy) return { ok: false, motivo: 'puntos degenerados' };
  const residuos = p.map((q) => {
    const xe = cx[0] + cx[1] * q.h + cx[2] * q.v;
    const ye = cy[0] + cy[1] * q.h + cy[2] * q.v;
    return Math.hypot(xe - q.x, ye - q.y);
  });
  const rms = Math.sqrt(residuos.reduce((s, r) => s + r * r, 0) / residuos.length);
  // por eje: un eje vertical malo (párpados) no invalida el horizontal
  const rmsEje = (c, k) => Math.sqrt(p.reduce((s, q) => s + (c[0] + c[1] * q.h + c[2] * q.v - q[k]) ** 2, 0) / p.length);
  const rmsX = rmsEje(cx, 'x'); const rmsY = rmsEje(cy, 'y');
  const magnitudOk = (g, e) => !e || (Number.isFinite(g) && Math.abs(g) >= 0.5 * e && Math.abs(g) <= 2.5 * e);
  const signoOk = (g, sg) => !sg || (Number.isFinite(g) && Math.sign(g) === Math.sign(sg));
  const gX = cx[1]; const gY = cy[2];
  const sX = signoOk(gX, signoX); const sY = signoOk(gY, signoY);
  const pX = sX && magnitudOk(gX, esperada?.x); const pY = sY && magnitudOk(gY, esperada?.y);
  const okX = pX && rmsX <= rmsMax / Math.SQRT2; const okY = pY && rmsY <= rmsMax / Math.SQRT2;
  const ok = rms <= rmsMax && pX && pY;
  return {
    ok, okX: (ok || okX), okY: (ok || okY), gananciaX: gX, gananciaY: gY, cx, cy, residuos, rms, rmsX, rmsY, n: p.length,
    motivo: ok ? null : [rms > rmsMax ? `residuo ${rms.toFixed(1)}° > ${rmsMax}° (horizontal ${rmsX.toFixed(1)}°, vertical ${rmsY.toFixed(1)}°)` : null, sX ? (pX ? null : 'ganancia horizontal implausible') : 'ganancia horizontal de signo contrario', sY ? (pY ? null : 'ganancia vertical implausible') : 'ganancia vertical de signo contrario (eje invertido)'].filter(Boolean).join('; '),
  };
}

export function aplicarCalibracion(cal, h, v) {
  return { x: cal.cx[0] + cal.cx[1] * h + cal.cx[2] * v, y: cal.cy[0] + cal.cy[1] * h + cal.cy[2] * v };
}

/**
 * Respaldo sin calibración: desplazamiento del iris en px → mm con el diámetro del iris
 * (≈ 11,7 mm) → ángulo ≈ arcsen(mm / 12 mm).
 */
export const IRIS_MM = 11.7;
export const RADIO_OJO_MM = 12;
export function gradosPorIris(dPx, irisPx) {
  const mm = (dPx * IRIS_MM) / irisPx;
  return Math.asin(Math.max(-1, Math.min(1, mm / RADIO_OJO_MM))) * (180 / Math.PI);
}

// ---------------------------------------------------------------------------
// Sincronía por destellos
// ---------------------------------------------------------------------------
/**
 * Detecta destellos como subidas bruscas del brillo (b, en 0–255) entre cuadros
 * consecutivos. Devuelve el tiempo del primer cuadro iluminado de cada destello.
 */
export function detectarDestellos(t, b, { k = 8, minSalto = 6, separacion = 0.5 } = {}) {
  const d = [];
  for (let i = 1; i < b.length; i++) d.push(Number.isFinite(b[i]) && Number.isFinite(b[i - 1]) ? b[i] - b[i - 1] : NaN);
  const umbral = Math.max(minSalto, k * mad(d, mediana(d)));
  const out = [];
  for (let i = 0; i < d.length; i++) {
    if (d[i] > umbral) {
      const ti = t[i + 1];
      if (!out.length || ti - out[out.length - 1] > separacion) out.push(ti);
    }
  }
  return { tiempos: out, umbral };
}

/**
 * Busca el desfase que lleva los destellos esperados (reloj del estímulo) a los
 * detectados (reloj del video): t_video = t_estimulo + desfase. Robusto a destellos
 * perdidos o espurios. null si coinciden menos de minCoinc.
 */
export function alinear(esperados, detectados, { tol = 0.12, minCoinc = 2 } = {}) {
  let mejor = null;
  for (const dd of detectados) {
    for (const e of esperados) {
      const off = dd - e;
      const pares = [];
      for (const e2 of esperados) {
        let best = null;
        for (const d2 of detectados) {
          const r = d2 - (e2 + off);
          if (Math.abs(r) <= tol && (best === null || Math.abs(r) < Math.abs(best))) best = r;
        }
        if (best !== null) pares.push(best);
      }
      const resid = mediana(pares.map(Math.abs));
      if (!mejor || pares.length > mejor.n || (pares.length === mejor.n && resid < mejor.resid)) {
        mejor = { n: pares.length, off: off + mediana(pares), resid };
      }
    }
  }
  const necesarios = Math.min(minCoinc, esperados.length);
  if (!mejor || mejor.n < necesarios) return null;
  return { desfase: mejor.off, coincidencias: mejor.n, esperados: esperados.length, residuo: mejor.resid };
}

// ---------------------------------------------------------------------------
// Grabación libre (posrotatorio): VFL por ventanas y decaimiento
// ---------------------------------------------------------------------------
export function ventanasNistagmo(x, fs, { ventana = 2, paso = 1 } = {}) {
  const n = Math.round(ventana * fs);
  const s = Math.round(paso * fs);
  const out = [];
  for (let i0 = 0; i0 + n <= x.length; i0 += s) {
    const tramo = x.slice(i0, i0 + n);
    const r = analizarNistagmo(tramo, fs);
    out.push({ t: (i0 + n / 2) / fs, spv: r.spv, nOpuestas: r.nOpuestas, presente: r.presente, valida: fraccionValida(tramo) });
  }
  return out;
}

/** Ajuste |y| = A·exp(−t/τ) por mínimos cuadrados en escala logarítmica. */
export function ajusteExponencial(ts, ys, { minAbs = 0.5 } = {}) {
  const p = ts.map((t, i) => [t, Math.abs(ys[i])]).filter(([t, y]) => Number.isFinite(t) && Number.isFinite(y) && y >= minAbs);
  if (p.length < 3) return null;
  const n = p.length;
  const mt = p.reduce((s, q) => s + q[0], 0) / n;
  const ml = p.reduce((s, q) => s + Math.log(q[1]), 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (const [t, y] of p) {
    sxy += (t - mt) * (Math.log(y) - ml);
    sxx += (t - mt) ** 2;
    syy += (Math.log(y) - ml) ** 2;
  }
  const pend = sxy / sxx;
  if (!(pend < 0)) return null;
  return { tau: -1 / pend, A: Math.exp(ml - pend * mt), r2: syy > 0 ? (sxy * sxy) / (sxx * syy) : 1, n };
}
