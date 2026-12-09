// M3 — Análisis por bloque a partir de la serie de cuadros (salida de procesar.js) y del
// protocolo de la captura (bloques con sus tiempos medidos). Módulo puro.
//
// Serie (columnar, un valor por cuadro del video):
//   t (s, tiempo del video), ok (cara detectada), hA vA hB vB (posición del iris en el marco
//   de la cabeza, en anchos de ojo; h > 0 derecha de la imagen, v > 0 abajo), dhA dvA dhB dvB
//   (lo mismo en px de referencia), apA apB (apertura palpebral), parA parB (parpadeo 0–1
//   de MediaPipe), brillo (0–255). Además serie.irisRefPx (diámetro del iris de referencia).

import {
  mediana, fraccionValida, dilatarInvalidos, remuestrear, analizarNistagmo, analizarSeguimiento,
  calibrarLineal, aplicarCalibracion, gradosPorIris, detectarDestellos, alinear,
  ventanasNistagmo, ajusteExponencial, ANALIZABLE_MIN,
} from './senal.js';
import { DESTELLO_S, objetivo, ejeOkn, NOMBRE_DIR } from '../m2/protocolo.js';

export const LATENCIA_S = 0.3; // margen tras el destello antes de medir
export const VERSION_ANALISIS = '0.2.0';

const nombreDir = (eje, signo) => (signo === 0 ? 'sin dirección' : eje === 'x' ? (signo > 0 ? 'derecha' : 'izquierda') : signo > 0 ? 'arriba' : 'abajo');

function promedio2(a, b) {
  if (Number.isFinite(a) && Number.isFinite(b)) return (a + b) / 2;
  return Number.isFinite(a) ? a : b;
}

/** Cuadros válidos: cara detectada y ojos abiertos. */
export function validos(serie) {
  const ap = serie.t.map((_, i) => (serie.ok[i] ? promedio2(serie.apA[i], serie.apB[i]) : NaN));
  const apMed = mediana(ap);
  return serie.t.map((_, i) => {
    if (!serie.ok[i]) return false;
    const parpadeo = Math.max(serie.parA?.[i] ?? 0, serie.parB?.[i] ?? 0) > 0.5;
    return !parpadeo && !(ap[i] < 0.6 * apMed);
  });
}

function ventanaIdx(t, ta, tb) {
  const idx = [];
  for (let i = 0; i < t.length; i++) if (t[i] >= ta && t[i] < tb) idx.push(i);
  return idx;
}

/**
 * Analiza una captura.
 * protocolo: { origen: 'app'|'okn.html'|'ninguno', bloques: [{ id, tipo, etiqueta, t0, t1, params }],
 *              espejado: bool }  (t0, t1 en el reloj del estímulo; en capturas de la app = reloj de la grabación)
 * opciones: { desfaseManual }
 */
export function analizarCaptura(serie, protocolo, opciones = {}) {
  const n = serie.t.length;
  const dts = serie.t.slice(1).map((t, i) => t - serie.t[i]).filter((d) => d > 0);
  const fpsVideo = dts.length ? 1 / mediana(dts) : NaN;
  const fs = Math.max(20, Math.round(fpsVideo));
  const val = validos(serie);
  const H = serie.t.map((_, i) => (val[i] ? promedio2(serie.hA[i], serie.hB[i]) : NaN));
  const V = serie.t.map((_, i) => (val[i] ? promedio2(serie.vA[i], serie.vB[i]) : NaN));
  const DH = serie.t.map((_, i) => (val[i] ? promedio2(serie.dhA[i], serie.dhB[i]) : NaN));
  const DV = serie.t.map((_, i) => (val[i] ? promedio2(serie.dvA[i], serie.dvB[i]) : NaN));
  const avisos = [];

  // 1. Sincronía: destellos detectados en el brillo vs inicio de cada bloque
  let bloques = (protocolo?.bloques ?? []).map((b) => ({ ...b }));
  if (!bloques.length) {
    bloques = [{ id: 'b01', tipo: 'libre', etiqueta: 'Grabación completa', t0: serie.t[0] ?? 0, t1: (serie.t[n - 1] ?? 0) + 1e-6, params: {}, sinDestello: true }];
  }
  const { tiempos: destellos, umbral: umbralDestello } = detectarDestellos(serie.t, serie.brillo);
  const esperados = bloques.filter((b) => !b.sinDestello).map((b) => b.t0);
  let alineacion;
  if (Number.isFinite(opciones.desfaseManual)) {
    alineacion = { metodo: 'manual', desfase: opciones.desfaseManual };
  } else {
    const al = esperados.length ? alinear(esperados, destellos) : null;
    if (al) alineacion = { metodo: 'destellos', ...al };
    else if (protocolo?.origen === 'app') {
      alineacion = { metodo: 'reloj de la grabación', desfase: 0 };
      if (esperados.length) avisos.push('No se reconocieron los destellos: se usan los tiempos medidos por la app sin corregir.');
    } else {
      alineacion = { metodo: 'sin protocolo', desfase: 0 };
      if (esperados.length) avisos.push('No se reconocieron los destellos ni hay desfase manual: los bloques pueden estar corridos.');
    }
  }
  alineacion.destellosDetectados = destellos.length;
  alineacion.umbralBrillo = umbralDestello;
  const off = alineacion.desfase;

  // 2. Calibración: 5 puntos → mapa lineal (h, v) → grados; si falla, respaldo por iris
  const bCal = bloques.find((b) => b.tipo === 'calibracion');
  let calibracion = { metodo: 'iris (respaldo, 11,7 mm)' };
  let X; let Y;
  if (bCal) {
    const puntos = bCal.params.puntos.map(([x, y], k) => {
      const a = bCal.t0 + off + DESTELLO_S + k * bCal.params.puntoS + 0.8;
      const idx = ventanaIdx(serie.t, a, a + bCal.params.puntoS - 1.0);
      return { x, y, h: mediana(idx.map((i) => H[i])), v: mediana(idx.map((i) => V[i])), nValidos: idx.filter((i) => val[i]).length };
    });
    // ganancia esperada (°/unidad de h) según el iris: h = dPx / ancho del ojo
    const anchoPx = mediana(H.map((h, i) => (Math.abs(h) > 0.01 && Number.isFinite(DH[i]) ? DH[i] / h : NaN)));
    const gEsp = Number.isFinite(anchoPx) && serie.irisRefPx ? (Math.abs(anchoPx) / serie.irisRefPx) * (11.7 / 12) * (180 / Math.PI) : null;
    const cal = calibrarLineal(puntos, gEsp ? { esperada: { x: gEsp, y: gEsp } } : {});
    calibracion = { metodo: 'iris (respaldo, 11,7 mm)', rms: cal.rms, rmsX: cal.rmsX, rmsY: cal.rmsY, residuos: cal.residuos, puntos };
    if (cal.okX) X = H.map((h, i) => (Number.isFinite(h) ? aplicarCalibracion(cal, h, V[i]).x : NaN));
    if (cal.okY) Y = H.map((h, i) => (Number.isFinite(h) ? aplicarCalibracion(cal, h, V[i]).y : NaN));
    if (cal.okX && cal.okY) {
      calibracion = { ...calibracion, metodo: 'calibración de 5 puntos', cx: cal.cx, cy: cal.cy };
    } else if (cal.okX || cal.okY) {
      const eje = cal.okX ? 'horizontal' : 'vertical';
      calibracion = { ...calibracion, metodo: `calibración de 5 puntos (solo ${eje}; el otro eje por iris)`, cx: cal.okX ? cal.cx : null, cy: cal.okY ? cal.cy : null };
      avisos.push(`Calibración parcial: ${cal.motivo}. Eje ${cal.okX ? 'vertical' : 'horizontal'} por diámetro del iris.`);
    } else {
      calibracion.motivo = `calibración descartada (${cal.motivo})`;
      avisos.push(`Calibración descartada: ${cal.motivo}. Se usa el respaldo por diámetro del iris.`);
    }
  }
  const sinCero = (A) => { const m = mediana(A); return A.map((a) => a - m); };
  if (!X || !Y) {
    const iris = serie.irisRefPx;
    const s = protocolo?.espejado ? 1 : -1; // video sin espejar: derecha de la imagen = izquierda de la persona
    if (!X) X = sinCero(DH.map((d) => (Number.isFinite(d) ? s * gradosPorIris(d, iris) : NaN)));
    if (!Y) Y = sinCero(DV.map((d) => (Number.isFinite(d) ? -gradosPorIris(d, iris) : NaN)));
    calibracion.cero = 'mediana de la grabación';
  }

  // 3. Bloques
  const resultados = bloques.map((b) => analizarBloque(b, { serie, X, Y, val, off, fs, fpsVideo }));

  const bloqueDeCuadro = serie.t.map((t) => {
    const b = bloques.find((q) => t >= q.t0 + off && t < q.t1 + off);
    return b ? b.id : '';
  });

  return {
    version: VERSION_ANALISIS,
    fpsVideo,
    fsAnalisis: fs,
    nCuadros: n,
    validosGlobal: val.filter(Boolean).length / Math.max(1, n),
    alineacion,
    calibracion,
    avisos,
    bloques: resultados,
    cuadros: { t: serie.t, valido: val, x: X, y: Y, h: H, v: V, brillo: serie.brillo, bloque: bloqueDeCuadro },
  };
}

function analizarBloque(b, { serie, X, Y, val, off, fs, fpsVideo }) {
  const extra = b.tipo === 'seguimiento' ? b.params.fijacionS : 0;
  const ta = b.t0 + off + (b.sinDestello ? 0 : DESTELLO_S + LATENCIA_S + extra);
  const tb = b.t1 + off;
  const idx = ventanaIdx(serie.t, ta, tb);
  const esperados = Math.max(1, Math.round((tb - ta) * fpsVideo));
  const calidad = Math.min(1, idx.filter((i) => val[i]).length / esperados);
  const base = { id: b.id, tipo: b.tipo, etiqueta: b.etiqueta, params: b.params, ta, tb, calidad, analizable: calidad >= ANALIZABLE_MIN, nCuadros: idx.length };
  if (idx.length < 5) return { ...base, analizable: false, motivo: 'sin cuadros en la ventana' };

  const tw = idx.map((i) => serie.t[i]);
  const rx = remuestrear(tw, dilatarInvalidos(idx.map((i) => X[i]), 1), fs);
  const ry = remuestrear(tw, dilatarInvalidos(idx.map((i) => Y[i]), 1), fs);
  const traza = { t: rx.t, x: rx.x, y: ry.x };
  const out = { ...base, traza, validaRemuestreo: fraccionValida(rx.x) };

  switch (b.tipo) {
    case 'calibracion':
      return out;
    case 'seguimiento': {
      const eje = b.params.eje === 'h' ? 'x' : 'y';
      const obj = rx.t.map((t) => objetivo(b, t - (b.t0 + off)));
      const xObj = obj.map((o) => (o ? o[eje] : NaN));
      const vObj = obj.map((o) => (o ? o[eje === 'x' ? 'vx' : 'vy'] : NaN));
      const s = analizarSeguimiento(traza[eje], xObj, vObj, fs);
      traza.objetivo = { eje, x: xObj.map((q) => q + s.desfase) };
      traza.fases = s.eventos.map((e) => rx.t[e.i0]);
      return { ...out, eje, velObjetivo: b.params.vel, ganancia: s.ganancia, errorRms: s.errorRms, nSacadas: s.nSacadas, frecSacadas: s.frecSacadas };
    }
    case 'okn': {
      const { eje, signo } = ejeOkn(b.params.dir);
      const r = analizarNistagmo(traza[eje], fs);
      traza.fases = r.eventos.map((e) => rx.t[e.i0]);
      const spvEstimulo = r.spv * signo; // > 0: el ojo sigue a las franjas
      const dirFase = nombreDir(eje, r.dirRapida);
      const esperada = nombreDir(eje, -signo);
      const velEst = b.params.velLograda ?? b.params.vel;
      return {
        ...out, eje, velEstimulo: velEst, spv: r.spv, spvEstimulo, ganancia: spvEstimulo / velEst,
        dirFaseRapida: dirFase, dirEsperada: esperada, nistagmo: r.presente,
        acierto: r.presente && dirFase === esperada, frecuencia: r.frecuencia, nFases: r.nOpuestas, consistencia: r.consistencia,
      };
    }
    case 'fijacion':
    case 'excentrica':
    case 'libre': {
      const rx2 = analizarNistagmo(traza.x, fs);
      const ry2 = analizarNistagmo(traza.y, fs);
      const domina = (ry2.presente && !rx2.presente) || (ry2.presente === rx2.presente && Math.abs(ry2.spv) > Math.abs(rx2.spv)) ? 'y' : 'x';
      const r = domina === 'x' ? rx2 : ry2;
      traza.fases = r.eventos.map((e) => rx.t[e.i0]);
      const res = {
        ...out, eje: domina, spvX: rx2.spv, spvY: ry2.spv, nistagmo: rx2.presente || ry2.presente,
        dirFaseRapida: r.presente ? nombreDir(domina, r.dirRapida) : '—', frecuencia: r.frecuencia, nFases: r.nOpuestas,
      };
      if (b.tipo === 'libre') {
        const ventanas = ventanasNistagmo(traza[domina], fs);
        res.ventanas = ventanas;
        res.decaimiento = ajusteExponencial(ventanas.filter((w) => w.valida >= 0.6).map((w) => w.t), ventanas.filter((w) => w.valida >= 0.6).map((w) => w.spv));
      }
      return res;
    }
    default:
      return out;
  }
}

/** Resumen corto por bloque para la pantalla final y la exportación. */
export function resumenBloque(r) {
  const pct = `${Math.round(r.calidad * 100)} %`;
  const f = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '—');
  switch (r.tipo) {
    case 'calibracion': return { bloque: r.etiqueta, resultado: 'calibración', calidad: pct, analizable: r.analizable };
    case 'seguimiento': return { bloque: r.etiqueta, resultado: `ganancia ${f(r.ganancia, 2)} · error ${f(r.errorRms)}°`, calidad: pct, analizable: r.analizable };
    case 'okn': return { bloque: r.etiqueta, resultado: r.nistagmo ? `VFL ${f(r.spvEstimulo)} °/s · fase rápida a la ${r.dirFaseRapida}` : 'sin nistagmo reconocible', calidad: pct, analizable: r.analizable };
    default: return {
      bloque: r.etiqueta,
      resultado: r.nistagmo ? `nistagmo, fase rápida ${r.dirFaseRapida}, VFL ${f(r.eje === 'x' ? r.spvX : r.spvY)} °/s` : `sin nistagmo reconocible (VFL ${f(r.spvX)} / ${f(r.spvY)} °/s)`,
      calidad: pct, analizable: r.analizable,
    };
  }
}

/** CSV por cuadro. */
export function csvCuadros(res) {
  const c = res.cuadros;
  const f = (x, d) => (Number.isFinite(x) ? x.toFixed(d) : '');
  const filas = ['t_s,bloque,valido,x_grados,y_grados,h,v,brillo'];
  for (let i = 0; i < c.t.length; i++) {
    filas.push([f(c.t[i], 4), c.bloque[i], c.valido[i] ? 1 : 0, f(c.x[i], 3), f(c.y[i], 3), f(c.h[i], 5), f(c.v[i], 5), f(c.brillo[i], 1)].join(','));
  }
  return filas.join('\n');
}

/** CSV por bloque (para la tabla de ESPEC_PoC etapa C). */
export function csvBloques(res, extra = {}) {
  const cols = ['participante', 'modo', 'bloque', 'tipo', 'direccion_estimulo', 'vel_estimulo', 'eje', 'spv', 'spv_en_direccion_estimulo', 'ganancia', 'dir_fase_rapida', 'dir_esperada', 'acierto', 'nistagmo', 'frecuencia_hz', 'error_rms', 'calidad', 'analizable'];
  const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '');
  const filas = [cols.join(',')];
  for (const r of res.bloques) {
    filas.push([
      extra.participante ?? '', extra.modo ?? '', r.id, r.tipo, r.params?.dir ? NOMBRE_DIR[r.params.dir] : (r.params?.eje ?? ''),
      f(r.velEstimulo ?? r.velObjetivo), r.eje ?? '', f(r.spv ?? (r.eje === 'y' ? r.spvY : r.spvX)), f(r.spvEstimulo),
      f(r.ganancia), r.dirFaseRapida ?? '', r.dirEsperada ?? '', r.acierto === undefined ? '' : r.acierto ? 1 : 0,
      r.nistagmo === undefined ? '' : r.nistagmo ? 1 : 0, f(r.frecuencia), f(r.errorRms), f(r.calidad, 3), r.analizable ? 1 : 0,
    ].join(','));
  }
  return filas.join('\n');
}
