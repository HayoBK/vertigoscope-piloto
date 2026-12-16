// Pruebas del modo demostración (módulo de dibujo puro) con las señales sintéticas de M3.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  crearSuperposicion, aplicar, fasesDeAnalisis, csvTramo, textoLectura, num, ESTILO, LEYENDA,
  ESTELA_S, DESTELLO_S, TRAZO_S, disposicion,
} from '../src/demo/superposicion.js';
import { remuestrear, analizarNistagmo } from '../src/m3/senal.js';
import { analizarCaptura } from '../src/m3/analisis.js';
import { geometria, construirSecuencia } from '../src/m2/protocolo.js';
import { rng, gauss, tiemposCuadro, sierra, capturaSimulada, cronograma } from './sinteticos.js';

const cerca = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (tol ${tol})`);
const IRIS = 50;
const KPX = (12 * IRIS) / 11.7;

/**
 * Puntos de los ojos en un video 1920×1080 sin espejar: la mirada (x, y en grados) desplaza
 * el iris (derecha de la persona → izquierda de la imagen), la cabeza se traslada y rota.
 */
function ojosSinteticos(xg, yg, { dx = 0, dy = 0, ang = 0, cerrado = [false, false] } = {}) {
  const rot = ([x, y]) => {
    const c = Math.cos(ang); const s = Math.sin(ang);
    const u = x - 960; const v = y - 540;
    return [960 + c * u - s * v + dx, 540 + s * u + c * v + dy];
  };
  return [[800, 520], [1120, 520]].map(([cx, cy], k) => {
    const w = 2.6 * IRIS; const h = (cerrado[k] ? 0.05 : 0.35) * w;
    const parpados = Array.from({ length: 16 }, (_, j) => {
      const phi = Math.PI + (j * 2 * Math.PI) / 16;
      return rot([cx + (w / 2) * Math.cos(phi), cy - (h / 2) * Math.sin(phi)]);
    });
    const iris = rot([cx - Math.sin((xg * Math.PI) / 180) * KPX, cy - Math.sin((yg * Math.PI) / 180) * KPX]);
    return { iris, radio: IRIS / 2, parpados };
  });
}

/** Fases rápidas como las marca el detector del análisis sobre la señal completa. */
function fasesDetectadas(t, x, fs) {
  const r = remuestrear(t, x, fs);
  const a = analizarNistagmo(r.x, fs);
  return a.eventos.map((e) => ({ t: r.t[e.i0], eje: 'x', signo: e.signo }));
}

/** Corre la superposición sobre un nistagmo en diente de sierra. */
function correrSierra({ spv, amp = 4, fs = 30, dur = 8, cabeza = false, semilla = 5 } = {}) {
  const r = rng(semilla);
  const t = tiemposCuadro(dur, fs, r);
  const x = sierra(t, { spv, amp, ruido: 0.1, r });
  const y = t.map(() => 0.1 * gauss(r));
  const fases = fasesDetectadas(t, x, fs);
  const sup = crearSuperposicion({ banda: 'Señal sintética · nistagmo en diente de sierra' });
  const salidas = t.map((ti, i) => {
    const mov = cabeza ? { dx: 12 * Math.sin((2 * Math.PI * ti) / 7), dy: 6 * Math.sin((2 * Math.PI * ti) / 11), ang: (1.5 * Math.PI / 180) * Math.sin((2 * Math.PI * ti) / 9) } : {};
    return sup.cuadro({ t: ti, ojos: ojosSinteticos(x[i], y[i], mov), x: x[i], y: y[i], fases });
  });
  return { t, x, fases, salidas, sup };
}

const de = (s, capa) => s.primitivas.filter((p) => p.capa === capa);

// ---------------------------------------------------------------------------
test('lectura de un nistagmo sintético de −10 °/s: velocidad, dirección de la batida y frecuencia', () => {
  const { salidas } = correrSierra({ spv: -10, amp: 4 });
  const l = salidas[salidas.length - 1].lectura;
  assert.equal(l.estado, 'ok');
  assert.equal(l.eje, 'x');
  assert.equal(l.presente, true);
  cerca(l.spv, -10, 1, 'VFL');
  assert.equal(l.dirRapida, 1, 'fase lenta a la izquierda → bate a la derecha');
  cerca(l.frecuencia, 10 / 4, 0.7, 'batidas por segundo');
  const txt = de(salidas[salidas.length - 1], 'lectura')[0].texto;
  assert.match(txt, /^fase lenta \d+,\d °\/s · bate a la derecha · \d+,\d batidas por segundo$/);
});

test('lectura: se actualiza cada medio segundo, no en cada cuadro', () => {
  const { t, salidas } = correrSierra({ spv: 8, dur: 6 });
  const cambios = [];
  let previa = null;
  salidas.forEach((s, i) => {
    const l = s.lectura;
    if (l !== previa) cambios.push(t[i]);
    previa = l;
  });
  for (let i = 1; i < cambios.length; i++) assert.ok(cambios[i] - cambios[i - 1] >= 0.5 - 0.04, `actualización a ${cambios[i] - cambios[i - 1]} s`);
  cerca(cambios.length, 6 / 0.5, 1.5, 'actualizaciones en 6 s');
});

test('lectura sin nistagmo (fijación con ruido): no inventa batidas', () => {
  const r = rng(9);
  const t = tiemposCuadro(6, 30, r);
  const sup = crearSuperposicion();
  let s;
  for (const ti of t) {
    const x = 0.15 * gauss(r); const y = 0.15 * gauss(r);
    s = sup.cuadro({ t: ti, ojos: ojosSinteticos(x, y), x, y, fases: [] });
  }
  assert.equal(s.lectura.presente, false);
  assert.match(de(s, 'lectura')[0].texto, /^sin nistagmo reconocible/);
  assert.equal(de(s, 'fase-lenta').length, 0, 'sin flecha de fase lenta');
});

test('anillo del iris y cruz: siguen al iris dentro del recorte; el anillo tiene el radio del limbo', () => {
  const { salidas, x } = correrSierra({ spv: -10 });
  const s = salidas[salidas.length - 1];
  const anillos = de(s, 'iris');
  assert.equal(anillos.length, 2, 'un anillo por ojo');
  const escala = Math.hypot(s.matriz[0], s.matriz[1]);
  for (const a of anillos) cerca(a.r, (IRIS / 2) * escala, 0.5, 'radio del anillo');
  const cruces = de(s, 'cruz');
  assert.equal(cruces.length, 2);
  // el centro de la cruz coincide con el del anillo
  cruces.forEach((c, i) => {
    cerca((c.puntos[0][0] + c.puntos[1][0]) / 2, anillos[i].x, 1e-6);
    cerca((c.puntos[3][1] + c.puntos[4][1]) / 2, anillos[i].y, 1e-6);
  });
  // mirada a la izquierda de la persona → el anillo se corre a la derecha del lienzo (video sin espejar)
  const xs = salidas.map((q) => de(q, 'iris')[0]?.x);
  const i0 = 90; const i1 = x.findIndex((v, i) => i > i0 && v < x[i0] - 2);
  assert.ok(i1 > 0);
  const esperado = (Math.sin((x[i0] * Math.PI) / 180) - Math.sin((x[i1] * Math.PI) / 180)) * KPX * escala;
  assert.ok(esperado > 0);
  cerca(xs[i1] - xs[i0], esperado, 0.3 * esperado + 1, 'desplazamiento del anillo');
});

test('estabilización con los cantos: el movimiento de la cabeza no mueve los ojos en el recorte', () => {
  const r = rng(4);
  const t = tiemposCuadro(10, 30, r);
  const sup = crearSuperposicion();
  const D = disposicion();
  const posiciones = []; const crudas = [];
  t.forEach((ti) => {
    const mov = { dx: 12 * Math.sin((2 * Math.PI * ti) / 7), dy: 6 * Math.sin((2 * Math.PI * ti) / 11), ang: (1.5 * Math.PI / 180) * Math.sin((2 * Math.PI * ti) / 9) };
    const ojos = ojosSinteticos(0, 0, mov);
    const s = sup.cuadro({ t: ti, ojos, x: 0, y: 0, fases: [] });
    if (ti > 1) { posiciones.push(aplicar(s.matriz, ojos[0].parpados[0])); crudas.push(ojos[0].parpados[0]); }
  });
  const rango = (a, j) => Math.max(...a.map((p) => p[j])) - Math.min(...a.map((p) => p[j]));
  const s0 = sup.cuadro({ t: 10.05, ojos: ojosSinteticos(0, 0), x: 0, y: 0, fases: [] });
  const escala = Math.hypot(s0.matriz[0], s0.matriz[1]);
  const sinEstabilizar = rango(crudas, 0) * escala;
  assert.ok(sinEstabilizar > 50, 'sin estabilizar, el canto recorrería >50 px del lienzo');
  assert.ok(rango(posiciones, 0) < 0.12 * sinEstabilizar && rango(posiciones, 1) < 0.12 * sinEstabilizar,
    `canto estabilizado: ${rango(posiciones, 0).toFixed(1)} × ${rango(posiciones, 1).toFixed(1)} px (sin estabilizar ${sinEstabilizar.toFixed(0)} px)`);
  // el panel queda centrado en los ojos
  const s = sup.cuadro({ t: 10.1, ojos: ojosSinteticos(0, 0), x: 0, y: 0, fases: [] });
  const centro = aplicar(s.matriz, [960, 520]);
  cerca(centro[0], 960, 10); cerca(centro[1], D.ojos.h * 0.48, 10);
});

test('estela: solo los últimos 0,5 s, desvaneciéndose hacia atrás', () => {
  const { salidas } = correrSierra({ spv: -10 });
  for (const s of salidas.slice(60)) {
    for (const e of de(s, 'estela')) {
      const pts = e.puntos.filter(Boolean);
      assert.ok(pts.length <= ESTELA_S * 30 + 2, `${pts.length} puntos en la estela`);
      const a = e.alfas.filter((q) => q !== null);
      for (let i = 1; i < a.length; i++) assert.ok(a[i] >= a[i - 1], 'la transparencia crece hacia el presente');
      cerca(a[a.length - 1], 1, 1e-9);
      assert.ok(a[0] < 0.15);
    }
  }
});

test('flecha de fase lenta: dirección de la fase lenta, largo proporcional a la velocidad, color basal', () => {
  const largo = (spv) => {
    const { salidas } = correrSierra({ spv, amp: Math.max(3, Math.abs(spv) / 2.5) });
    const f = de(salidas[salidas.length - 1], 'fase-lenta').filter((p) => p.tipo === 'flecha');
    assert.equal(f.length, 2, 'una flecha por ojo');
    for (const q of f) assert.equal(q.trazo, ESTILO.teal);
    return f[0].x1 - f[0].x0;
  };
  const l5 = largo(-5); const l10 = largo(-10); const lp = largo(10);
  assert.ok(l5 > 0 && l10 > 0, 'fase lenta a la izquierda de la persona → derecha del lienzo (sin espejar)');
  assert.ok(lp < 0);
  cerca(l10 / l5, 2, 0.5, 'proporcional a la velocidad');
  const { salidas } = correrSierra({ spv: -10 });
  const txt = de(salidas[salidas.length - 1], 'fase-lenta').find((p) => p.tipo === 'texto').texto;
  assert.match(txt, /^\d+,\d °\/s$/);
});

test('marca de fase rápida: naranja, 150 ms, se apaga suave, punta en la dirección de la batida', () => {
  const { t, fases, salidas } = correrSierra({ spv: -10 });
  assert.ok(fases.length >= 10);
  const vistas = new Set();
  salidas.forEach((s, i) => {
    const marcas = de(s, 'fase-rapida');
    const activa = fases.find((f) => t[i] - f.t >= 0 && t[i] - f.t < DESTELLO_S);
    if (!activa) { assert.equal(marcas.length, 0, `sin marca a t=${t[i]}`); return; }
    vistas.add(activa.t);
    assert.equal(marcas.length, 4, 'anillo + punta por ojo');
    for (const m of marcas) {
      assert.equal(m.trazo ?? m.relleno, ESTILO.naranja);
      cerca(m.alfa, 0.5 * (1 + Math.cos(Math.PI * (t[i] - activa.t) / DESTELLO_S)), 1e-9);
    }
    const p = marcas.find((m) => m.tipo === 'punta');
    if (activa.signo > 0) assert.ok(p.dx < 0, 'batida a la derecha de la persona → izquierda del lienzo');
  });
  assert.equal(vistas.size, fases.filter((f) => f.t >= 0.1).length, 'cada fase rápida se ve al menos en un cuadro');
});

test('el naranja se usa solo para la fase rápida', () => {
  const { salidas } = correrSierra({ spv: 12, amp: 5 });
  for (const s of salidas) {
    for (const p of s.primitivas) {
      const naranja = [p.trazo, p.relleno, p.color].includes(ESTILO.naranja);
      if (naranja) assert.ok(p.capa === 'fase-rapida' || (p.capa === 'trazo' && (p.sub === 'fase' || p.texto === 'fase rápida')), `naranja en ${p.capa}/${p.sub}`);
    }
  }
});

test('trazado: últimos 3 s, el presente en el borde derecho, fases rápidas como líneas verticales', () => {
  const { t, fases, salidas } = correrSierra({ spv: -10 });
  const D = disposicion();
  const i = salidas.length - 1;
  const s = salidas[i];
  const h = s.primitivas.find((p) => p.capa === 'trazo' && p.sub === 'horizontal');
  const v = s.primitivas.find((p) => p.capa === 'trazo' && p.sub === 'vertical');
  assert.ok(h && v);
  assert.ok(v.alfa < h.alfa, 'el vertical es más tenue');
  const pts = h.puntos.filter(Boolean);
  cerca(pts[pts.length - 1][0], D.trazo.x + D.trazo.w, 1e-6, 'el presente a la derecha');
  assert.ok(pts[0][0] >= D.trazo.x - 1e-6);
  cerca(pts.length, TRAZO_S * 30, 3, 'cuadros en 3 s');
  const lineas = s.primitivas.filter((p) => p.sub === 'fase');
  const esperadas = fases.filter((f) => f.t >= t[i] - TRAZO_S && f.t <= t[i]);
  assert.equal(lineas.length, esperadas.length);
  lineas.forEach((l, k) => cerca(l.puntos[0][0], D.trazo.x + D.trazo.w * (1 - (t[i] - esperadas[k].t) / TRAZO_S), 1e-6));
  for (const q of pts) assert.ok(q[1] >= D.trazo.y - 1e-6 && q[1] <= D.trazo.y + D.trazo.h + 1e-6, 'dentro de la franja');
});

test('parpadeo: con el ojo cerrado no se dibuja su anillo ni su cruz', () => {
  const r = rng(2);
  const t = tiemposCuadro(3, 30, r);
  const sup = crearSuperposicion();
  let s;
  t.forEach((ti) => { s = sup.cuadro({ t: ti, ojos: ojosSinteticos(0, 0), x: 0, y: 0, fases: [] }); });
  s = sup.cuadro({ t: 3.05, ojos: ojosSinteticos(0, 0, { cerrado: [true, false] }), x: NaN, y: NaN, fases: [] });
  assert.deepEqual(de(s, 'iris').map((p) => p.ojo), [1]);
  assert.deepEqual(de(s, 'cruz').map((p) => p.ojo), [1]);
});

test('sin cara: no hay imagen ni anillos, y se avisa', () => {
  const sup = crearSuperposicion();
  const s = sup.cuadro({ t: 0, ojos: null, x: NaN, y: NaN, fases: [] });
  assert.equal(de(s, 'imagen').length, 0);
  assert.equal(de(s, 'iris').length, 0);
  assert.equal(de(s, 'aviso').length, 1);
});

test('banda inferior: color hondo, una línea y la leyenda fija; textos dentro del lienzo y sin lenguaje diagnóstico', () => {
  const { salidas } = correrSierra({ spv: -10 });
  const s = salidas[salidas.length - 1];
  const banda = de(s, 'banda');
  assert.equal(banda.find((p) => p.tipo === 'rect').relleno, ESTILO.hondo);
  assert.deepEqual(banda.filter((p) => p.tipo === 'texto').map((p) => p.texto), ['Señal sintética · nistagmo en diente de sierra', LEYENDA]);
  assert.equal(LEYENDA, 'Demostrador de investigación. No es un dispositivo médico');
  const vetado = /diagn|probabilidad|patol|anormal|sin médico|reemplaza/i;
  for (const q of salidas) {
    for (const p of q.primitivas.filter((p) => p.tipo === 'texto')) {
      if (p.texto !== LEYENDA) assert.doesNotMatch(p.texto, vetado);
      assert.ok(p.x >= 0 && p.x <= 1920 && p.y >= 0 && p.y <= 1080, `${p.texto} fuera del lienzo`);
    }
  }
});

test('espejar: la vista «selfie» invierte las direcciones en el lienzo, no la lectura', () => {
  const r = rng(5);
  const t = tiemposCuadro(6, 30, r);
  const x = sierra(t, { spv: -10, amp: 4, ruido: 0.1, r });
  const fases = fasesDetectadas(t, x, 30);
  const sup = crearSuperposicion({ espejar: true, derechaPersona: 1 });
  let s;
  t.forEach((ti, i) => { s = sup.cuadro({ t: ti, ojos: ojosSinteticos(x[i], 0), x: x[i], y: 0, fases }); });
  const f = de(s, 'fase-lenta').find((p) => p.tipo === 'flecha');
  assert.ok(f.x1 < f.x0, 'fase lenta a la izquierda de la persona → izquierda del lienzo espejado');
  assert.match(de(s, 'lectura')[0].texto, /bate a la derecha/);
});

test('formato de números y textos de lectura', () => {
  assert.equal(num(6.94), '6,9');
  assert.equal(num(-2), '−2,0');
  assert.equal(textoLectura({ estado: 'ok', presente: true, spv: -6.9, eje: 'x', dirRapida: -1, frecuencia: 2 }), 'fase lenta 6,9 °/s · bate a la izquierda · 2,0 batidas por segundo');
  assert.equal(textoLectura({ estado: 'ok', presente: true, spv: 5, eje: 'y', dirRapida: -1, frecuencia: 1.5 }), 'fase lenta 5,0 °/s · bate hacia abajo · 1,5 batidas por segundo');
  assert.equal(textoLectura({ estado: 'midiendo' }), 'midiendo…');
});

// ---------------------------------------------------------------------------
// Sobre una captura simulada ya analizada (como en la exportación)
// ---------------------------------------------------------------------------
function capturaAnalizada() {
  const geo = geometria({ pxPorCm: 48, distCm: 50, anchoPx: 1440, altoPx: 900 });
  const op = { calibracion: true, seguimiento: { vels: [10], ejes: ['h'] }, okn: { vels: [10, 20], dirs: ['der', 'izq'] }, fijacion: true, excentrica: false };
  const bloques = cronograma(construirSecuencia(geo, op));
  const serie = capturaSimulada(bloques, { fs: 30, desfase: 0.2, gOkn: 0.6, ruido: 0.15 });
  return analizarCaptura(serie, { bloques, origen: 'app', espejado: false });
}

test('fasesDeAnalisis: las fases del análisis con la dirección de cada batida', () => {
  const res = capturaAnalizada();
  const fases = fasesDeAnalisis(res);
  const total = res.bloques.reduce((s, b) => s + (b.traza?.fases?.length ?? 0), 0);
  assert.equal(fases.length, total);
  for (const b of res.bloques.filter((q) => q.tipo === 'okn' && q.nistagmo)) {
    const fb = fases.filter((f) => f.bloque === b.id);
    const signo = b.dirFaseRapida === 'derecha' ? 1 : -1;
    const acuerdo = fb.filter((f) => f.signo === signo).length / fb.length;
    assert.ok(acuerdo >= 0.8, `${b.etiqueta}: ${Math.round(acuerdo * 100)} % de batidas hacia la ${b.dirFaseRapida}`);
  }
});

test('captura analizada completa: cada fase rápida produce su destello y la lectura coincide con el bloque', () => {
  const res = capturaAnalizada();
  const fases = fasesDeAnalisis(res);
  const c = res.cuadros;
  const sup = crearSuperposicion();
  const destellos = new Set();
  const lecturas = new Map();
  c.t.forEach((t, i) => {
    const s = sup.cuadro({ t, ojos: ojosSinteticos(Number.isFinite(c.x[i]) ? c.x[i] : 0, Number.isFinite(c.y[i]) ? c.y[i] : 0), x: c.x[i], y: c.y[i], fases });
    lecturas.set(t, s.lectura);
    if (de(s, 'fase-rapida').length) {
      const f = fases.find((q) => t - q.t >= 0 && t - q.t < DESTELLO_S);
      destellos.add(f.t);
    }
  });
  assert.equal(destellos.size, fases.length, 'todas las fases rápidas se marcan');
  // al final de cada bloque optocinético la lectura de 3 s da la VFL del bloque
  for (const b of res.bloques.filter((q) => q.tipo === 'okn' && q.analizable)) {
    const tFin = c.t.filter((t) => t < b.tb).pop();
    const l = lecturas.get(tFin);
    assert.equal(l.presente, true, b.etiqueta);
    cerca(Math.abs(l.spv), Math.abs(b.spv), Math.max(1.5, 0.2 * Math.abs(b.spv)), `${b.etiqueta}: lectura vs análisis`);
    assert.equal(l.dirRapida === 1 ? 'derecha' : 'izquierda', b.dirFaseRapida);
  }
  // CSV del tramo de un bloque, con tres cuadros marcados
  const b = res.bloques.find((q) => q.tipo === 'okn');
  const enTramo = c.t.filter((t) => t >= b.ta && t <= b.tb);
  const marcas = [{ t: enTramo[5], etiqueta: 'fijacion' }, { t: enTramo[40], etiqueta: 'fase_lenta' }, { t: enTramo[80], etiqueta: 'fase_rapida' }];
  const csv = csvTramo(res, { ta: b.ta, tb: b.tb, fases, marcas, lecturas }).split('\n');
  assert.equal(csv.length, enTramo.length + 1);
  const cols = csv[0].split(',');
  const filas = csv.slice(1).map((l) => l.split(','));
  assert.deepEqual(filas.map((f) => f[cols.indexOf('marca')]).filter(Boolean), ['fijacion', 'fase_lenta', 'fase_rapida']);
  const nFases = filas.filter((f) => f[cols.indexOf('fase_rapida')] === '1').length;
  assert.equal(nFases, fases.filter((f) => f.t >= b.ta && f.t <= b.tb).length);
  cerca(Number(filas[0][cols.indexOf('t_tramo_s')]), 0, 1 / 30);
  assert.ok(filas.some((f) => f[cols.indexOf('lectura_nistagmo')] === '1'));
});

test('rangoTrazado: cubre un diente de sierra amplio sin cortarlo', async () => {
  const { rangoTrazado } = await import('../src/demo/superposicion.js');
  const t = []; const x = []; const y = [];
  for (let i = 0; i < 600; i++) { const ti = i / 60; t.push(ti); x.push(((ti * 20) % 10) - 5 + 4); y.push(0); }
  const r = rangoTrazado(t, x, y);
  assert.ok(r >= 6 && r <= 30, `rango ${r}`);
  assert.ok(r >= 5.5, 'cubre ±5°');
  const quieto = rangoTrazado(t, t.map(() => 0.1), y);
  assert.equal(quieto, 6);
});

test('flecha de fase lenta vertical: queda dentro del panel de los ojos', async () => {
  const { crearSuperposicion, disposicion } = await import('../src/demo/superposicion.js');
  const sup = crearSuperposicion();
  const D = disposicion(1920, 1080);
  const ojo = (cx) => ({ iris: [cx, 500], radio: 12, parpados: Array.from({ length: 16 }, (_, j) => [cx + 30 * Math.cos(j * Math.PI / 8), 500 + 12 * Math.sin(j * Math.PI / 8)]), valido: true });
  let fuera = 0; let flechas = 0;
  for (let i = 0; i < 360; i++) {
    const t = i / 60;
    const yv = ((t * 25) % 6); // fase lenta hacia arriba a 25 °/s
    const s = sup.cuadro({ t, ojos: [ojo(860), ojo(1060)], x: 0, y: yv, fases: [] });
    for (const p of s.primitivas.filter((q) => q.capa === 'fase-lenta')) {
      flechas++;
      const ys = p.tipo === 'flecha' ? [p.y0, p.y1] : [p.y];
      if (ys.some((v) => v < D.ojos.y || v > D.ojos.y + D.ojos.h)) fuera++;
    }
  }
  assert.ok(flechas > 0, 'hay flechas');
  assert.equal(fuera, 0);
});
