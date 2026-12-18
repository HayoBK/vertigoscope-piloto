// M2 — Protocolo de captura: geometría de pantalla, secuencia de bloques y trayectoria
// del estímulo en cada instante. Módulo puro (sin navegador): lo usan el estímulo en
// pantalla, el análisis (M3) y las pruebas.
//
// Convenciones (grados de ángulo visual, desde el centro de la pantalla):
//   x > 0 = a la derecha de la persona; y > 0 = hacia arriba.
//   Cada bloque empieza (t0) con un destello blanco de DESTELLO_S; el contenido parte después.

export const DESTELLO_S = 0.2;
export const PAUSA_S = 1.5; // pantalla oscura con el rótulo del bloque siguiente
export const PAUSA_INICIAL_S = 3;
export const FREC_ESPACIAL_OKN = 0.15; // ciclos por grado (ESPEC_PoC)
export const CALIB_PUNTO_S = 2.5;
export const SEGUIMIENTO_FIJACION_S = 1.0;
export const SEGUIMIENTO_S = 10;
export const OKN_S = 10;
export const FIJACION_S = 20;
export const EXCENTRICA_S = 10;
export const LIBRE_S = 30;

export const RAD = Math.PI / 180;

/**
 * Geometría de la pantalla a partir de su densidad (px por cm, medida con una tarjeta)
 * y la distancia de los ojos. Usa tangente exacta (pantalla plana).
 */
export function geometria({ pxPorCm, distCm, anchoPx, altoPx, margenPx = 24 }) {
  if (!(pxPorCm > 0) || !(distCm > 0)) throw new Error('Geometría inválida');
  const gradosAPx = (g) => distCm * Math.tan(g * RAD) * pxPorCm;
  const pxAGrados = (px) => Math.atan(px / pxPorCm / distCm) / RAD;
  return {
    pxPorCm, distCm, anchoPx, altoPx,
    gradosAPx, pxAGrados,
    maxH: pxAGrados(anchoPx / 2 - margenPx),
    maxV: pxAGrados(altoPx / 2 - margenPx),
    /** Posición en px (origen arriba a la izquierda) de un punto en grados. */
    aPantalla(xg, yg) {
      return { x: anchoPx / 2 + gradosAPx(xg), y: altoPx / 2 - gradosAPx(yg) };
    },
  };
}

const NOMBRE_DIR = { der: 'derecha', izq: 'izquierda', arr: 'arriba', aba: 'abajo' };
export const VECTOR_DIR = { der: [1, 0], izq: [-1, 0], arr: [0, 1], aba: [0, -1] };
export { NOMBRE_DIR };

export const OPCIONES_COMPLETA = {
  calibracion: true,
  seguimiento: { vels: [5, 10, 20], ejes: ['h', 'v'] },
  okn: { vels: [10, 20], dirs: ['der', 'izq', 'arr', 'aba'] },
  fijacion: true,
  excentrica: true,
};

export const OPCIONES_RAPIDA = {
  calibracion: true,
  seguimiento: { vels: [10], ejes: ['h', 'v'] },
  okn: { vels: [10], dirs: ['der', 'izq', 'arr', 'aba'] },
  fijacion: true,
  excentrica: false,
};

/**
 * Recorrido de demostración (~40 s): calibración y franjas horizontales a 20 °/s hacia la
 * izquierda y la derecha; el tramo horizontal es el que se muestra en el video (PLAN_Video §6.1).
 */
export const OPCIONES_DEMO = {
  calibracion: true,
  seguimiento: null,
  okn: { vels: [20], dirs: ['izq', 'der'] },
  fijacion: false,
  excentrica: false,
};

/** Solo para pruebas automáticas (~30 s); no aparece en la interfaz. */
export const OPCIONES_PRUEBA = {
  calibracion: true,
  seguimiento: null,
  okn: { vels: [10], dirs: ['der'] },
  fijacion: false,
  excentrica: false,
};

/**
 * Secuencia de bloques de la autograbación. Las amplitudes se recortan a lo que cabe en
 * la pantalla (se informa el valor usado). Duraciones en segundos, incluyendo el destello.
 */
export function construirSecuencia(geo, op = OPCIONES_COMPLETA) {
  const ampH = Math.min(10, geo.maxH);
  const ampV = Math.min(7, geo.maxV);
  const bloques = [];
  const add = (b) => bloques.push({ id: `b${String(bloques.length + 1).padStart(2, '0')}`, ...b });

  const necesitaCalib = op.calibracion || op.seguimiento || op.okn || op.fijacion || op.excentrica;
  if (necesitaCalib) {
    const puntos = [[0, 0], [ampH, 0], [-ampH, 0], [0, ampV], [0, -ampV]];
    add({
      tipo: 'calibracion', etiqueta: 'Calibración: mire cada punto',
      dur: DESTELLO_S + puntos.length * CALIB_PUNTO_S,
      params: { puntos, puntoS: CALIB_PUNTO_S },
    });
  }
  for (const eje of op.seguimiento?.ejes ?? []) {
    for (const vel of op.seguimiento.vels) {
      const amp = eje === 'h' ? ampH : ampV;
      add({
        tipo: 'seguimiento', etiqueta: `Seguimiento ${eje === 'h' ? 'horizontal' : 'vertical'} ${vel} °/s: siga el punto`,
        dur: DESTELLO_S + SEGUIMIENTO_FIJACION_S + SEGUIMIENTO_S,
        params: { eje, vel, amp, fijacionS: SEGUIMIENTO_FIJACION_S },
      });
    }
  }
  for (const vel of op.okn?.vels ?? []) {
    for (const dir of op.okn.dirs) {
      add({
        tipo: 'okn', etiqueta: `Franjas hacia ${dir === 'arr' || dir === 'aba' ? '' : 'la '}${NOMBRE_DIR[dir]} ${vel} °/s: mire las franjas que pasan`,
        dur: DESTELLO_S + OKN_S,
        params: { dir, vel, frecEspacial: FREC_ESPACIAL_OKN },
      });
    }
  }
  if (op.fijacion) {
    add({ tipo: 'fijacion', etiqueta: 'Mire el punto central', dur: DESTELLO_S + FIJACION_S, params: { x: 0, y: 0 } });
  }
  if (op.excentrica) {
    const e = Math.min(20, geo.maxH);
    add({ tipo: 'excentrica', etiqueta: 'Mire el punto a la derecha', dur: DESTELLO_S + EXCENTRICA_S, params: { x: e, y: 0 } });
    add({ tipo: 'excentrica', etiqueta: 'Mire el punto a la izquierda', dur: DESTELLO_S + EXCENTRICA_S, params: { x: -e, y: 0 } });
  }
  return bloques;
}

export function duracionTotal(bloques) {
  return PAUSA_INICIAL_S + bloques.reduce((s, b) => s + PAUSA_S + b.dur, 0);
}

/** Onda triangular que parte en 0 hacia +, con velocidad vel y amplitud amp. */
export function triangular(tau, vel, amp) {
  if (tau <= 0) return { p: 0, v: 0 };
  const periodo = 4 * amp;
  const s = (vel * tau) % periodo;
  if (s < amp) return { p: s, v: vel };
  if (s < 3 * amp) return { p: 2 * amp - s, v: -vel };
  return { p: s - 4 * amp, v: vel };
}

/**
 * Posición del objetivo (grados) a tiempo tb desde el inicio del bloque (t0 = destello).
 * Devuelve null si el bloque no tiene objetivo puntual (OKN, libre) o durante el destello.
 * vx, vy: velocidad del objetivo (°/s).
 */
export function objetivo(bloque, tb) {
  if (tb < DESTELLO_S) return null;
  const tc = tb - DESTELLO_S;
  const p = bloque.params;
  switch (bloque.tipo) {
    case 'calibracion': {
      const k = Math.min(p.puntos.length - 1, Math.floor(tc / p.puntoS));
      return { x: p.puntos[k][0], y: p.puntos[k][1], vx: 0, vy: 0, punto: k };
    }
    case 'seguimiento': {
      const { p: q, v } = triangular(tc - p.fijacionS, p.vel, p.amp);
      return p.eje === 'h' ? { x: q, y: 0, vx: v, vy: 0 } : { x: 0, y: q, vx: 0, vy: v };
    }
    case 'fijacion':
    case 'excentrica':
      return { x: p.x, y: p.y, vx: 0, vy: 0 };
    default:
      return null;
  }
}

/** Desplazamiento de las franjas del OKN (grados) a tiempo tb. */
export function faseOkn(bloque, tb) {
  const tc = Math.max(0, tb - DESTELLO_S);
  const [ux, uy] = VECTOR_DIR[bloque.params.dir];
  return { x: ux * bloque.params.vel * tc, y: uy * bloque.params.vel * tc };
}

/** Eje y signo de un bloque OKN: el ojo debe seguir (fase lenta) en la dirección de las franjas. */
export function ejeOkn(dir) {
  return { eje: dir === 'der' || dir === 'izq' ? 'x' : 'y', signo: dir === 'der' || dir === 'arr' ? 1 : -1 };
}
