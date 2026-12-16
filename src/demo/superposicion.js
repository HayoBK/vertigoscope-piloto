// Modo demostración — superposición sobre la imagen de los ojos. Módulo puro: no toca el
// navegador. Recibe, cuadro a cuadro, los puntos del iris y de los párpados (pixeles del
// video), la posición del ojo en grados y las fases rápidas, y devuelve la lista de
// primitivas a dibujar en un lienzo de ancho × alto (por omisión 1920 × 1080):
//
//   imagen      el cuadro del video, recortado a los ojos y estabilizado con los cantos
//   iris        anillo fino sobre el limbo, por ojo
//   cruz        centro del iris, por ojo
//   estela      últimos 0,5 s del centro del iris, que se desvanece
//   fase-lenta  flecha desde el centro del ojo, largo ∝ velocidad (°/s), con el número
//   fase-rapida destello naranja de 150 ms con punta de flecha en la dirección de la batida
//   trazo       franja con los últimos 3 s (horizontal y vertical en grados, fases rápidas)
//   lectura     una línea que se actualiza cada medio segundo
//   banda       banda inferior en el color hondo, con una línea y la leyenda fija
//
// Convenciones de entrada (las del análisis, src/m3/analisis.js):
//   x > 0 = mirada a la derecha de la persona; y > 0 = mirada hacia arriba (grados).
//   parpados: contorno de 16 puntos de la abertura palpebral en el orden de
//   CONTORNO_OJO (geometria.js): índice 0 y 8 = cantos, 4 = párpado inferior, 12 = superior.
// La lectura mide; no interpreta: ningún texto sugiere un diagnóstico.

import { similitud, aplicarSim, escalaSim } from '../m3/geometria.js';
import { remuestrear, dilatarInvalidos, analizarNistagmo, mediana } from '../m3/senal.js';

export const ESTILO = {
  fuente: '"IBM Plex Sans", system-ui, sans-serif',
  teal: '#04A49B',
  hondo: '#047A73',
  naranja: '#E36C0A', // solo para la fase rápida
  fondo: '#0d1a19',
  blanco: '#ffffff',
};
export const LEYENDA = 'Demostrador de investigación. No es un dispositivo médico';
export const ESTELA_S = 0.5;
export const TRAZO_S = 3;
export const DESTELLO_S = 0.15;
export const LECTURA_CADA_S = 0.5;
export const PX_POR_GRADO_S = 20; // largo de la flecha de fase lenta (px a 1920 de ancho por °/s)

const BASE_ANCHO = 1920;

/** Regiones del lienzo, proporcionales a 1920 × 1080. */
export function disposicion(ancho = 1920, alto = 1080) {
  const k = ancho / BASE_ANCHO;
  const ky = alto / 1080;
  return {
    k,
    ojos: { x: 0, y: 0, w: ancho, h: 600 * ky },
    lectura: { x: 96 * k, y: 652 * ky, tam: 38 * k },
    trazo: { x: 96 * k, y: 690 * ky, w: ancho - 192 * k, h: 250 * ky },
    banda: { x: 0, y: 990 * ky, w: ancho, h: alto - 990 * ky },
  };
}

// ---------------------------------------------------------------------------
// Utilidades puras
// ---------------------------------------------------------------------------
/** Número con coma decimal (es-CL). */
export const num = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d).replace('.', ',').replace(/^-/, '−') : '—');

/** Matriz afín [a, b, c, d, e, f] (orden del canvas): x' = a·x + c·y + e; y' = b·x + d·y + f. */
export const aplicar = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const escalaM = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
const medio = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** Cantos de los dos ojos (4 puntos) a partir de los contornos palpebrales. */
export function cantos(ojos) {
  return [ojos[0].parpados[0], ojos[0].parpados[8], ojos[1].parpados[0], ojos[1].parpados[8]];
}

/** Apertura palpebral (párpado superior a inferior / ancho entre cantos). */
export function apertura(parpados) {
  return dist(parpados[12], parpados[4]) / Math.max(1e-6, dist(parpados[0], parpados[8]));
}

/**
 * Transformación fija que lleva los cantos de referencia al panel de los ojos: el punto
 * medio entre los dos ojos al centro del panel, la línea entre ellos horizontal y la
 * distancia entre los centros de los ojos = fraccion × ancho del panel.
 * Devuelve una similitud { a, b, tx, ty } (convención de geometria.js).
 */
export function encuadre(cantosRef, panel, fraccion = 0.5) {
  const cA = medio(cantosRef[0], cantosRef[1]);
  const cB = medio(cantosRef[2], cantosRef[3]);
  const [izq, der] = cA[0] <= cB[0] ? [cA, cB] : [cB, cA];
  const ang = Math.atan2(der[1] - izq[1], der[0] - izq[0]);
  const s = (fraccion * panel.w) / Math.max(1e-6, dist(izq, der));
  const a = s * Math.cos(-ang); const b = s * Math.sin(-ang);
  const c = medio(izq, der);
  const cx = panel.x + panel.w / 2; const cy = panel.y + panel.h * 0.48;
  return { a, b, tx: cx - (a * c[0] - b * c[1]), ty: cy - (b * c[0] + a * c[1]) };
}

/** Composición de similitudes: primero S, después T. */
function componer(T, S) {
  return { a: T.a * S.a - T.b * S.b, b: T.b * S.a + T.a * S.b, tx: T.a * S.tx - T.b * S.ty + T.tx, ty: T.b * S.tx + T.a * S.ty + T.ty };
}

/** Similitud → matriz del canvas, con espejo opcional sobre el centro del panel. */
function aMatriz(T, espejar, cx) {
  const m = [T.a, T.b, -T.b, T.a, T.tx, T.ty];
  if (!espejar) return m;
  return [-m[0], m[1], -m[2], m[3], 2 * cx - m[4], m[5]];
}

/** Nombre de la dirección de la batida, desde la persona. */
export function nombreBatida(eje, signo) {
  if (!signo) return '';
  if (eje === 'x') return signo > 0 ? 'bate a la derecha' : 'bate a la izquierda';
  return signo > 0 ? 'bate hacia arriba' : 'bate hacia abajo';
}

/** Texto de la lectura. */
export function textoLectura(l) {
  if (!l || l.estado === 'midiendo') return 'midiendo…';
  if (l.estado === 'sin datos') return 'sin datos suficientes en los últimos 3 s';
  if (!l.presente) return `sin nistagmo reconocible · deriva ${num(Math.abs(l.spv))} °/s`;
  return `fase lenta ${num(Math.abs(l.spv))} °/s · ${nombreBatida(l.eje, l.dirRapida)} · ${num(l.frecuencia)} batidas por segundo`;
}

/**
 * Lectura de los últimos 3 s: mismo detector que el análisis (senal.js), sobre los dos
 * ejes; manda el eje con nistagmo (o con mayor velocidad de fase lenta).
 */
export function medirVentana(t, x, y) {
  const dts = t.slice(1).map((ti, i) => ti - t[i]).filter((d) => d > 0);
  if (dts.length < 10) return { estado: 'midiendo' };
  const fs = Math.max(20, Math.round(1 / mediana(dts)));
  const rx = remuestrear(t, dilatarInvalidos(x, 1), fs);
  const ry = remuestrear(t, dilatarInvalidos(y, 1), fs);
  const validos = rx.x.filter(Number.isFinite).length / fs;
  if (validos < 1.2) return { estado: 'sin datos' };
  const nx = analizarNistagmo(rx.x, fs);
  const ny = analizarNistagmo(ry.x, fs);
  const domina = (ny.presente && !nx.presente) || (ny.presente === nx.presente && Math.abs(ny.spv) > Math.abs(nx.spv)) ? 'y' : 'x';
  const r = domina === 'x' ? nx : ny;
  return {
    estado: 'ok', eje: domina, spv: r.spv, dirRapida: r.dirRapida, frecuencia: r.frecuencia, presente: r.presente,
    spvX: nx.spv, spvY: ny.spv, fs,
    eventos: [...nx.eventos.map((e) => ({ eje: 'x', t: rx.t[e.i0], signo: e.signo })), ...ny.eventos.map((e) => ({ eje: 'y', t: ry.t[e.i0], signo: e.signo }))],
  };
}

// ---------------------------------------------------------------------------
// Estado por cuadro
// ---------------------------------------------------------------------------
/**
 * Crea la superposición. Opciones:
 *   ancho, alto       lienzo (1920 × 1080)
 *   derechaPersona    signo en x del lienzo hacia el que queda la derecha de la persona
 *                     (video sin espejar mostrado tal cual: −1)
 *   espejar           mostrar la imagen espejada (vista «selfie» en vivo)
 *   banda             línea de la banda inferior
 *   rangoGrados       semiescala vertical del trazado (± grados)
 *   suavizadoS        constante de tiempo de la estabilización (s)
 */
/**
 * Semiescala del trazado (± grados) para un tramo: cubre el 99 % de las desviaciones de
 * cada muestra respecto de la mediana de sus 3 s previos (lo que el trazado centra), con
 * un 10 % de margen, redondeada a 2°, entre 6° y 30°. Evita que el diente de sierra se corte.
 */
export function rangoTrazado(t, x, y) {
  const dev = [];
  let i0 = 0;
  for (let i = 0; i < t.length; i++) {
    while (t[i0] < t[i] - TRAZO_S) i0++;
    if (i % 5) continue;
    for (const v of [x, y]) {
      const ven = v.slice(i0, i + 1).filter(Number.isFinite);
      if (ven.length < 5 || !Number.isFinite(v[i])) continue;
      dev.push(Math.abs(v[i] - mediana(ven)));
    }
  }
  if (!dev.length) return 6;
  dev.sort((a, b) => a - b);
  const p = dev[Math.min(dev.length - 1, Math.floor(0.99 * dev.length))] * 1.1;
  return Math.min(30, Math.max(6, Math.ceil(p / 2) * 2));
}

export function crearSuperposicion(opciones = {}) {
  const op = {
    ancho: 1920, alto: 1080, derechaPersona: -1, espejar: false, banda: '', rangoGrados: 6, suavizadoS: 0.12, fraccion: 0.6,
    ...opciones,
  };
  const D = disposicion(op.ancho, op.alto);
  const k = D.k;
  const sx = op.derechaPersona; // grados +x → lienzo
  let ref = null; // cantos de referencia
  let T0 = null; // encuadre fijo
  let M = null; // similitud suavizada (video → lienzo, sin espejo)
  let tPrevio = null;
  const hist = []; // { t, x, y, iris: [[x,y]|null, ...] (video), ok }
  const aperturas = [];
  let lectura = { estado: 'midiendo' };
  let tLectura = -Infinity;
  let centroTrazo = { x: 0, y: 0 };

  function reiniciar() {
    ref = null; T0 = null; M = null; tPrevio = null; hist.length = 0; aperturas.length = 0;
    lectura = { estado: 'midiendo' }; tLectura = -Infinity; centroTrazo = { x: 0, y: 0 };
  }

  /**
   * entrada: { t, ojos: [{ iris:[x,y], radio, parpados:[[x,y]×16], valido? }, ×2] | null,
   *            x, y, fases: [{ t, eje?, signo?, dx?, dy?, tMarca? }] }
   * Devuelve { primitivas, matriz, lectura, estable }.
   */
  function cuadro(e) {
    const t = e.t;
    const dt = tPrevio === null ? 0 : Math.max(0, t - tPrevio);
    tPrevio = t;
    const hayCara = Array.isArray(e.ojos) && e.ojos.length === 2 && e.ojos.every((o) => o?.parpados?.length >= 13);

    // 1. Estabilización con los cantos
    if (hayCara) {
      const c = cantos(e.ojos);
      if (!ref) { ref = c; T0 = encuadre(ref, D.ojos, op.fraccion); }
      const S = similitud(c, ref);
      const nuevo = componer(T0, S);
      if (!M || dt > 0.5) M = nuevo;
      else {
        const al = 1 - Math.exp(-dt / op.suavizadoS);
        M = { a: M.a + al * (nuevo.a - M.a), b: M.b + al * (nuevo.b - M.b), tx: M.tx + al * (nuevo.tx - M.tx), ty: M.ty + al * (nuevo.ty - M.ty) };
      }
    }
    const matriz = M ? aMatriz(M, op.espejar, D.ojos.x + D.ojos.w / 2) : null;

    // 2. Historia
    let abiertos = [false, false];
    if (hayCara) {
      const ap = e.ojos.map((o) => apertura(o.parpados));
      aperturas.push(...ap);
      if (aperturas.length > 400) aperturas.splice(0, aperturas.length - 400);
      const apMed = mediana(aperturas);
      abiertos = e.ojos.map((o, i) => o.valido !== false && !(ap[i] < 0.6 * apMed) && Array.isArray(o.iris));
    }
    hist.push({ t, x: e.x, y: e.y, iris: hayCara ? e.ojos.map((o, i) => (abiertos[i] ? o.iris : null)) : [null, null] });
    while (hist.length && hist[0].t < t - TRAZO_S - 0.6) hist.shift();
    const fases = (e.fases ?? []).filter((f) => f.t <= t + 1e-9 && f.t >= t - TRAZO_S - 0.1);

    // 3. Lectura cada medio segundo
    if (t - tLectura >= LECTURA_CADA_S - 1e-6 || t < tLectura) {
      tLectura = t;
      const ven = hist.filter((h) => h.t > t - TRAZO_S);
      lectura = medirVentana(ven.map((h) => h.t), ven.map((h) => h.x), ven.map((h) => h.y));
      const cx = mediana(ven.map((h) => h.x)); const cy = mediana(ven.map((h) => h.y));
      centroTrazo = { x: Number.isFinite(cx) ? cx : 0, y: Number.isFinite(cy) ? cy : 0 };
    }

    const P = [];
    // 4. Fondo e imagen
    P.push({ capa: 'fondo', tipo: 'rect', x: 0, y: 0, w: op.ancho, h: op.alto, relleno: ESTILO.fondo });
    if (matriz) P.push({ capa: 'imagen', tipo: 'imagen', m: matriz, recorte: { ...D.ojos } });
    else P.push({ capa: 'aviso', tipo: 'texto', x: op.ancho / 2, y: D.ojos.h / 2, texto: 'Buscando los ojos…', tam: 34 * k, peso: 400, color: ESTILO.blanco, alfa: 0.7, alinear: 'center' });

    // 5. Por ojo: anillo, cruz, estela, flechas
    const escala = matriz ? escalaM(matriz) : 1;
    const dirLienzo = (dx, dy) => { const n = Math.hypot(dx, dy) || 1; return [(sx * dx) / n, (-dy) / n]; };
    if (matriz && hayCara) {
      e.ojos.forEach((o, i) => {
        if (!abiertos[i]) return;
        const c = aplicar(matriz, o.iris);
        const r = Math.max(4 * k, (o.radio ?? 10) * escala);
        // estela
        const pts = []; const alfas = [];
        for (const h of hist) {
          if (h.t < t - ESTELA_S) continue;
          const p = h.iris[i];
          if (!p) { pts.push(null); alfas.push(null); continue; }
          pts.push(aplicar(matriz, p));
          alfas.push(Math.max(0, Math.min(1, 1 - (t - h.t) / ESTELA_S)));
        }
        if (pts.filter(Boolean).length >= 2) P.push({ capa: 'estela', ojo: i, tipo: 'linea', puntos: pts, alfas, trazo: ESTILO.teal, ancho: 3 * k });
        P.push({ capa: 'iris', ojo: i, tipo: 'circulo', x: c[0], y: c[1], r, trazo: ESTILO.teal, ancho: 2.5 * k, alfa: 0.95 });
        const lc = Math.max(6 * k, 0.28 * r);
        P.push({ capa: 'cruz', ojo: i, tipo: 'linea', puntos: [[c[0] - lc, c[1]], [c[0] + lc, c[1]], null, [c[0], c[1] - lc], [c[0], c[1] + lc]], trazo: ESTILO.blanco, ancho: 2 * k, alfa: 0.95 });

        // flecha de fase lenta
        if (lectura.estado === 'ok' && Number.isFinite(lectura.spv) && Math.abs(lectura.spv) >= 1) {
          const [ux, uy] = lectura.eje === 'x' ? dirLienzo(Math.sign(lectura.spv), 0) : dirLienzo(0, Math.sign(lectura.spv));
          const x0 = c[0] + ux * r * 1.15; const y0 = c[1] + uy * r * 1.15;
          // que la flecha y su número queden dentro del panel de los ojos
          const O = D.ojos; const m = 36 * k;
          const cabe = (u, p0, lo, hi) => (u > 1e-6 ? (hi - p0) / u : u < -1e-6 ? (lo - p0) / u : Infinity);
          const largo = Math.max(0, Math.min(320 * k, PX_POR_GRADO_S * k * Math.abs(lectura.spv),
            cabe(ux, x0, O.x + m, O.x + O.w - m), cabe(uy, y0, O.y + m, O.y + O.h - m)));
          const x1 = x0 + ux * largo; const y1 = y0 + uy * largo;
          P.push({ capa: 'fase-lenta', ojo: i, tipo: 'flecha', x0, y0, x1, y1, trazo: ESTILO.teal, ancho: 5 * k, punta: 16 * k, alfa: 1, spv: lectura.spv });
          const vertical = lectura.eje === 'y';
          const al = vertical ? 'left' : ux >= 0 ? 'left' : 'right';
          let xt = vertical ? x1 + 14 * k : x1 + ux * 12 * k;
          xt = al === 'left' ? Math.min(xt, op.ancho - 140 * k) : Math.max(xt, 140 * k); // que el número no salga del lienzo
          P.push({
            capa: 'fase-lenta', ojo: i, tipo: 'texto', texto: `${num(Math.abs(lectura.spv))} °/s`,
            x: xt, y: Math.min(D.ojos.y + D.ojos.h - 22 * k, Math.max(D.ojos.y + 22 * k, vertical ? y1 : y1 - 22 * k)),
            tam: 28 * k, peso: 600, color: ESTILO.teal, alinear: al, base: 'middle', fondo: 'rgba(13,26,25,0.72)',
          });
        }

        // marca de fase rápida
        for (const f of fases) {
          const tm = f.tMarca ?? f.t;
          const u = (t - tm) / DESTELLO_S;
          if (u < 0 || u >= 1) continue;
          const alfa = 0.5 * (1 + Math.cos(Math.PI * u)); // se apaga con una curva suave
          let dx = f.dx; let dy = f.dy;
          if (!Number.isFinite(dx) || !Number.isFinite(dy)) [dx, dy] = direccionBatida(f, hist);
          const [ux, uy] = dirLienzo(dx, dy);
          P.push({ capa: 'fase-rapida', ojo: i, tipo: 'circulo', x: c[0], y: c[1], r: r * 1.45, trazo: ESTILO.naranja, ancho: 5 * k, alfa });
          P.push({ capa: 'fase-rapida', ojo: i, tipo: 'punta', x: c[0] + ux * r * 2.1, y: c[1] + uy * r * 2.1, dx: ux, dy: uy, tam: 26 * k, relleno: ESTILO.naranja, alfa });
        }
      });
    }

    // 6. Lectura
    P.push({ capa: 'lectura', tipo: 'texto', x: D.lectura.x, y: D.lectura.y, texto: textoLectura(lectura), tam: D.lectura.tam, peso: 500, color: ESTILO.blanco, alinear: 'left', base: 'alphabetic' });

    // 7. Trazado de los últimos 3 s
    P.push(...trazado(D.trazo, t, hist, fases, centroTrazo, op.rangoGrados, k));

    // 8. Banda inferior
    const B = D.banda;
    P.push({ capa: 'banda', tipo: 'rect', x: B.x, y: B.y, w: B.w, h: B.h, relleno: ESTILO.hondo });
    if (op.banda) P.push({ capa: 'banda', tipo: 'texto', x: 96 * k, y: B.y + B.h / 2, texto: op.banda, tam: 30 * k, peso: 500, color: ESTILO.blanco, alinear: 'left', base: 'middle' });
    P.push({ capa: 'banda', tipo: 'texto', x: op.ancho - 96 * k, y: B.y + B.h / 2, texto: LEYENDA, tam: 24 * k, peso: 400, color: ESTILO.blanco, alfa: 0.85, alinear: 'right', base: 'middle' });

    return { primitivas: P, matriz, lectura, estable: !!M };
  }

  return { cuadro, reiniciar, opciones: op, disposicion: D };
}

/** Dirección de una batida (grados) cuando no viene dada: eje y signo, o la historia. */
export function direccionBatida(f, hist) {
  if (f.eje && f.signo) return f.eje === 'x' ? [f.signo, 0] : [0, f.signo];
  const antes = hist.filter((h) => h.t <= f.t && h.t > f.t - 0.06 && Number.isFinite(h.x));
  const desp = hist.filter((h) => h.t > f.t && h.t <= f.t + 0.12 && Number.isFinite(h.x));
  if (!antes.length || !desp.length) return [0, 0];
  const a = antes[antes.length - 1]; const b = desp[desp.length - 1];
  const dx = b.x - a.x; const dy = b.y - a.y;
  return Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
}

function trazado(R, t, hist, fases, centro, rango, k) {
  const P = [];
  const X = (ti) => R.x + R.w * (1 - (t - ti) / TRAZO_S);
  const Y = (v, c) => R.y + R.h / 2 - ((Math.max(-rango, Math.min(rango, v - c))) / rango) * (R.h / 2);
  P.push({ capa: 'trazo', tipo: 'rect', x: R.x, y: R.y, w: R.w, h: R.h, relleno: 'rgba(255,255,255,0.04)' });
  P.push({ capa: 'trazo', tipo: 'linea', puntos: [[R.x, R.y + R.h / 2], [R.x + R.w, R.y + R.h / 2]], trazo: ESTILO.blanco, ancho: 1 * k, alfa: 0.18 });
  for (const f of fases) {
    if (f.t < t - TRAZO_S) continue;
    const x = X(f.t);
    P.push({ capa: 'trazo', sub: 'fase', tipo: 'linea', puntos: [[x, R.y], [x, R.y + R.h]], trazo: ESTILO.naranja, ancho: 2 * k, alfa: 0.75, t: f.t });
  }
  const serie = (clave, c, color, ancho, alfa, sub) => {
    const pts = hist.filter((h) => h.t >= t - TRAZO_S).map((h) => (Number.isFinite(h[clave]) ? [X(h.t), Y(h[clave], c)] : null));
    if (pts.filter(Boolean).length >= 2) P.push({ capa: 'trazo', sub, tipo: 'linea', puntos: pts, trazo: color, ancho, alfa });
  };
  serie('y', centro.y, ESTILO.teal, 2 * k, 0.4, 'vertical');
  serie('x', centro.x, ESTILO.teal, 3.5 * k, 1, 'horizontal');
  const tx = (texto, x, y, al, alfa = 0.6, color = ESTILO.blanco) => P.push({ capa: 'trazo', sub: 'rotulo', tipo: 'texto', texto, x, y, tam: 20 * k, peso: 400, color, alfa, alinear: al, base: 'top' });
  tx('−3 s', R.x, R.y + R.h + 8 * k, 'left');
  tx('ahora', R.x + R.w, R.y + R.h + 8 * k, 'right');
  // barra de escala de 5°
  const yb0 = Y(2.5, 0); const yb1 = Y(-2.5, 0);
  P.push({ capa: 'trazo', sub: 'escala', tipo: 'linea', puntos: [[R.x - 18 * k, yb0], [R.x - 18 * k, yb1]], trazo: ESTILO.blanco, ancho: 2 * k, alfa: 0.6 });
  tx('5°', R.x - 28 * k, R.y + R.h / 2 - 10 * k, 'right');
  tx('horizontal (+ derecha)', R.x + 12 * k, R.y + 8 * k, 'left', 1, ESTILO.teal);
  tx('vertical (+ arriba)', R.x + 260 * k, R.y + 8 * k, 'left', 0.55, ESTILO.teal);
  tx('fase rápida', R.x + 470 * k, R.y + 8 * k, 'left', 0.9, ESTILO.naranja);
  return P;
}

// ---------------------------------------------------------------------------
// Datos de una captura ya analizada
// ---------------------------------------------------------------------------
/**
 * Fases rápidas de una captura analizada (resultado de analizarCaptura): los instantes que
 * marcó el detector en cada bloque, con la dirección de la batida (eje del bloque y signo
 * del salto de posición en los cuadros).
 */
export function fasesDeAnalisis(res) {
  const c = res.cuadros;
  const fases = [];
  for (const b of res.bloques) {
    const ts = b.traza?.fases ?? [];
    const eje = b.eje ?? 'x';
    const serie = eje === 'x' ? c.x : c.y;
    for (const tf of ts) {
      // salto de posición entre justo antes y ~120 ms después del inicio
      let ia = -1; let ib = -1;
      for (let i = 0; i < c.t.length; i++) {
        if (c.t[i] <= tf + 1e-9 && c.t[i] > tf - 0.07 && Number.isFinite(serie[i])) ia = i;
        if (c.t[i] > tf && c.t[i] <= tf + 0.13 && Number.isFinite(serie[i])) ib = i;
      }
      const signo = ia >= 0 && ib >= 0 ? Math.sign(serie[ib] - serie[ia]) : 0;
      fases.push({ t: tf, eje, signo, bloque: b.id });
    }
  }
  return fases.sort((p, q) => p.t - q.t);
}

/**
 * CSV del tramo [ta, tb]: un registro por cuadro con la posición, la lectura de los
 * últimos 3 s tal como la muestra la superposición, las fases rápidas y los cuadros
 * marcados para la lámina. lecturas: Map t → lectura (opcional).
 */
export function csvTramo(res, { ta, tb, fases = [], marcas = [], lecturas = null } = {}) {
  const c = res.cuadros;
  const f = (x, d) => (Number.isFinite(x) ? x.toFixed(d) : '');
  const filas = ['t_s,t_tramo_s,bloque,valido,x_grados,y_grados,fase_rapida,dir_fase_rapida,lectura_eje,lectura_fase_lenta_grados_s,lectura_batidas_por_s,lectura_nistagmo,marca'];
  const per = Number.isFinite(res.fpsVideo) ? 0.5 / res.fpsVideo : 0.008;
  const nombreDir = (fz) => (fz.eje === 'x' ? (fz.signo > 0 ? 'derecha' : fz.signo < 0 ? 'izquierda' : '') : fz.signo > 0 ? 'arriba' : fz.signo < 0 ? 'abajo' : '');
  for (let i = 0; i < c.t.length; i++) {
    const t = c.t[i];
    if (t < ta - 1e-9 || t > tb + 1e-9) continue;
    const fz = fases.find((q) => Math.abs(q.t - t) <= per);
    const m = marcas.find((q) => Math.abs(q.t - t) <= per);
    const l = lecturas?.get?.(t);
    filas.push([
      f(t, 4), f(t - ta, 4), c.bloque[i] ?? '', c.valido[i] ? 1 : 0, f(c.x[i], 3), f(c.y[i], 3),
      fz ? 1 : 0, fz ? nombreDir(fz) : '',
      l?.estado === 'ok' ? l.eje : '', l?.estado === 'ok' ? f(Math.abs(l.spv), 2) : '', l?.estado === 'ok' ? f(l.frecuencia, 2) : '',
      l?.estado === 'ok' ? (l.presente ? 1 : 0) : '', m ? m.etiqueta : '',
    ].join(','));
  }
  return filas.join('\n');
}
