// Pruebas de M3 con señales sintéticas de velocidad conocida (node --test).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  mediana, remuestrear, derivada, analizarNistagmo, analizarSeguimiento, calibrarLineal,
  aplicarCalibracion, detectarDestellos, alinear, ajusteExponencial, ventanasNistagmo,
  gradosPorIris, dilatarInvalidos,
} from '../src/m3/senal.js';
import { rng, gauss, tiemposCuadro, sierra, seguimiento } from './sinteticos.js';

const cerca = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (tol ${tol})`);

/** Señal de cuadros (con fluctuación y parpadeos) → remuestreada a fs fijo, como en la app. */
function aUniforme(t, x, fs) {
  return remuestrear(t, dilatarInvalidos(x, 1), fs).x;
}

// ---------------------------------------------------------------------------
test('remuestrear: exacto en una rampa; interpola huecos cortos y deja en NaN los largos', () => {
  const r = rng(1);
  const t = tiemposCuadro(2, 30, r, 0.003);
  const x = t.map((ti) => 5 * ti);
  x[20] = NaN; // hueco de un cuadro → se interpola
  for (let i = 40; i < 46; i++) x[i] = NaN; // hueco de ~200 ms → NaN
  const res = remuestrear(t, x, 30);
  res.t.forEach((ti, k) => {
    if (ti > 40 / 30 && ti < 46 / 30 - 0.01) assert.ok(Number.isNaN(res.x[k]), `t=${ti} debió quedar NaN`);
    else if (Number.isFinite(res.x[k])) cerca(res.x[k], 5 * ti, 1e-9);
  });
  assert.ok(Number.isFinite(res.x[Math.round(20)]));
});

test('derivada: rampa de 7 °/s da 7 °/s a 30 y 60 cuadros/s', () => {
  for (const fs of [30, 60]) {
    const x = Array.from({ length: 60 }, (_, i) => 7 * (i / fs) + 3);
    const v = derivada(x, fs).filter(Number.isFinite);
    v.forEach((q) => cerca(q, 7, 1e-9));
  }
});

// ---------------------------------------------------------------------------
// Nistagmo de velocidad conocida
// ---------------------------------------------------------------------------
for (const fs of [30, 60]) {
  for (const spv of [5, -5, 10, -10, 20, -20]) {
    test(`nistagmo sintético ${spv > 0 ? '+' : ''}${spv} °/s a ${fs} cuadros/s: VFL, dirección y frecuencia`, () => {
      const r = rng(100 + fs + spv);
      const t = tiemposCuadro(10, fs, r);
      // amplitud realista: ~2,5 batidas/s o 3° como mínimo
      const amp = Math.max(3, Math.abs(spv) / 2.5);
      let x = sierra(t, { spv, amp, ruido: 0.15, r });
      // dos parpadeos de 150 ms
      x = x.map((q, i) => ((t[i] > 3 && t[i] < 3.15) || (t[i] > 7 && t[i] < 7.15) ? NaN : q));
      const res = analizarNistagmo(aUniforme(t, x, fs), fs);
      cerca(res.spv, spv, Math.max(0.5, 0.1 * Math.abs(spv)), 'VFL');
      assert.equal(res.dirRapida, -Math.sign(spv), 'la fase rápida va contra la lenta');
      assert.equal(res.presente, true);
      const frecEsperada = Math.abs(spv) / amp;
      cerca(res.frecuencia, frecEsperada, 0.25 * frecEsperada + 0.2, 'frecuencia');
    });
  }
}

test('nistagmo de 30 °/s a 60 cuadros/s', () => {
  const r = rng(5);
  const t = tiemposCuadro(10, 60, r);
  const res = analizarNistagmo(aUniforme(t, sierra(t, { spv: 30, amp: 4, ruido: 0.15, r }), 60), 60);
  cerca(res.spv, 30, 3, 'VFL');
  assert.equal(res.dirRapida, -1);
});

test('caso exigente: 20 °/s con batidas de 3° (6,7 Hz) a 60 cuadros/s, error ≤ 20 %', () => {
  const r = rng(77);
  const t = tiemposCuadro(10, 60, r);
  const res = analizarNistagmo(aUniforme(t, sierra(t, { spv: -20, amp: 3, ruido: 0.15, r }), 60), 60);
  cerca(res.spv, -20, 4, 'VFL');
  assert.equal(res.dirRapida, 1);
});

test('fijación sin nistagmo (ruido y microsacadas al azar): no se declara nistagmo', () => {
  const r = rng(9);
  const t = tiemposCuadro(20, 30, r);
  let off = 0;
  const x = t.map(() => {
    if (r() < 0.02) off += (r() - 0.5) * 1.5; // microsacada
    return off + 0.15 * gauss(r);
  });
  const res = analizarNistagmo(aUniforme(t, x, 30), 30);
  assert.equal(res.presente, false);
  assert.ok(Math.abs(res.spv) < 1, `VFL ${res.spv}`);
});

// ---------------------------------------------------------------------------
// Seguimiento
// ---------------------------------------------------------------------------
for (const vel of [5, 10, 20]) {
  test(`seguimiento de ${vel} °/s con ganancia 0,85: ganancia recuperada`, () => {
    const r = rng(20 + vel);
    const fs = 30;
    const t = tiemposCuadro(10, fs, r);
    const s = seguimiento(t, { vel, amp: 10, g: 0.85, ruido: 0.15, r });
    const grid = remuestrear(t, s.x, fs);
    const obj = remuestrear(t, s.obj, fs).x;
    const vobj = grid.t.map((ti) => {
      const q = (vel * ti) % 40;
      return q < 10 ? vel : q < 30 ? -vel : vel;
    });
    const res = analizarSeguimiento(grid.x, obj, vobj, fs);
    cerca(res.ganancia, 0.85, 0.07, 'ganancia');
    assert.ok(res.errorRms < 2, `error ${res.errorRms}`);
  });
}

// ---------------------------------------------------------------------------
// Calibración
// ---------------------------------------------------------------------------
test('calibración de 5 puntos recupera el mapa (cámara espejada o no)', () => {
  const r = rng(30);
  for (const signo of [1, -1]) {
    const puntos = [[0, 0], [10, 0], [-10, 0], [0, 7], [0, -7]].map(([x, y]) => ({
      x, y, h: 0.02 + signo * 0.018 * x + 0.001 * y + 0.0003 * gauss(r), v: -0.01 - 0.02 * y + 0.0003 * gauss(r),
    }));
    const cal = calibrarLineal(puntos);
    assert.equal(cal.ok, true);
    assert.ok(cal.rms < 0.5, `rms ${cal.rms}`);
    const p = aplicarCalibracion(cal, 0.02 + signo * 0.018 * 5, -0.01 - 0.02 * -3);
    cerca(p.x, 5, 0.3); cerca(p.y, -3, 0.3);
  }
});

test('calibración con un punto mal fijado se descarta', () => {
  const puntos = [[0, 0], [10, 0], [-10, 0], [0, 7], [0, -7]].map(([x, y]) => ({ x, y, h: 0.018 * x, v: -0.02 * y }));
  puntos[1].h = -0.15; // la persona no miró el punto de la derecha
  assert.equal(calibrarLineal(puntos).ok, false);
});

test('respaldo por iris: 12 mm · sen(10°) de desplazamiento ≈ 10°', () => {
  const irisPx = 40;
  const dPx = 12 * Math.sin(10 * Math.PI / 180) * irisPx / 11.7;
  cerca(gradosPorIris(dPx, irisPx), 10, 1e-9);
});

// ---------------------------------------------------------------------------
// Sincronía
// ---------------------------------------------------------------------------
test('detección de destellos en el brillo (con franjas después del destello)', () => {
  const r = rng(40);
  const t = tiemposCuadro(30, 30, r);
  const inicios = [3, 8.4, 14.1, 20.7, 26.2];
  const b = t.map((ti) => {
    const k = inicios.findIndex((s) => ti >= s && ti < s + 4);
    const base = k >= 0 ? (ti - inicios[k] < 0.2 ? 150 : 105) : 80;
    return base + 1.5 * gauss(r);
  });
  const { tiempos } = detectarDestellos(t, b);
  assert.equal(tiempos.length, inicios.length);
  tiempos.forEach((d, i) => cerca(d, inicios[i], 1 / 30 + 0.005));
});

test('alineación por destellos: recupera el desfase con un destello perdido y uno espurio', () => {
  const esperados = [4.5, 17.2, 29.9, 42.6, 55.3, 68.0];
  const desfase = 0.437;
  const detectados = esperados.filter((_, i) => i !== 2).map((e, i) => e + desfase + (i % 2 ? 0.015 : -0.012));
  detectados.push(35.0);
  detectados.sort((a, b) => a - b);
  const al = alinear(esperados, detectados);
  assert.ok(al);
  cerca(al.desfase, desfase, 0.02);
  assert.equal(al.coincidencias, 5);
  assert.equal(alinear(esperados, [100]), null);
});

// ---------------------------------------------------------------------------
// Posrotatorio
// ---------------------------------------------------------------------------
test('decaimiento posrotatorio: τ = 8 s recuperado de las ventanas de VFL', () => {
  const ts = Array.from({ length: 25 }, (_, i) => 1 + i);
  const r = rng(50);
  const ys = ts.map((t) => -20 * Math.exp(-t / 8) * (1 + 0.04 * gauss(r)));
  const fit = ajusteExponencial(ts, ys);
  cerca(fit.tau, 8, 0.8);
  assert.ok(fit.r2 > 0.95);
});

test('ventanas de VFL siguen un nistagmo que decae', () => {
  const fs = 30;
  const r = rng(60);
  const t = tiemposCuadro(30, fs, r);
  // concatenar tramos de 3 s con VFL decreciente
  const x = [];
  let acum = 0;
  for (let k = 0; k < 10; k++) {
    const spv = -20 * Math.exp(-(k * 3 + 1.5) / 8);
    const tt = t.filter((ti) => ti >= k * 3 && ti < (k + 1) * 3).map((ti) => ti - k * 3);
    const seg = sierra(tt, { spv, amp: 5, ruido: 0.1, r });
    x.push(...seg.map((q) => q + acum));
    acum = x[x.length - 1];
  }
  const w = ventanasNistagmo(aUniforme(t, x, fs), fs, { ventana: 3, paso: 3 });
  const primeras = mediana(w.slice(0, 2).map((q) => q.spv));
  const ultimas = mediana(w.slice(-3).map((q) => q.spv));
  assert.ok(primeras < -10 && Math.abs(ultimas) < Math.abs(primeras) / 2, `${primeras} → ${ultimas}`);
});

test('calibración por eje: un vertical malo no invalida el horizontal', () => {
  const pts = [[0, 0], [10, 0], [-10, 0], [0, 7], [0, -7]];
  const r = rng(11);
  // horizontal limpio; vertical casi sin señal (párpados) y con ruido
  const puntos = pts.map(([x, y]) => ({ x, y, h: 0.02 * x + 0.001 * gauss(r), v: 0.0005 * y + 0.01 * gauss(r) }));
  const c = calibrarLineal(puntos, { esperada: { x: 50, y: 50 } });
  assert.equal(c.ok, false);
  assert.equal(c.okX, true);
  assert.equal(c.okY, false);
  assert.ok(c.rmsX < 0.5, `rmsX ${c.rmsX}`);
});

test('calibración: ganancia vertical de signo contrario se descarta (el eje no se invierte)', () => {
  const pts = [[0, 0], [10, 0], [-10, 0], [0, 7], [0, -7]];
  // v > 0 es abajo en la imagen: mirar arriba (y > 0) debe dar v < 0. Aquí, al revés.
  const puntos = pts.map(([x, y]) => ({ x, y, h: 0.018 * x, v: 0.02 * y }));
  const c = calibrarLineal(puntos, { esperada: { x: 50, y: 50 } });
  assert.ok(c.gananciaY > 0);
  assert.equal(c.okX, true);
  assert.equal(c.okY, false);
  assert.match(c.motivo, /vertical de signo contrario/);
  // sin ganancia esperada también se exige el signo
  assert.equal(calibrarLineal(puntos).okY, false);
  // el signo correcto se acepta
  assert.equal(calibrarLineal(pts.map(([x, y]) => ({ x, y, h: 0.018 * x, v: -0.02 * y }))).ok, true);
});
