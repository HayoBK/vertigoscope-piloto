// Pruebas automáticas de M1 (node --test). Sin dependencias.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ITEMS, itemsAplicables } from '../src/m1/items.js';
import { SCORES, BANDERA, interpretar, validar, nivelDe, calcularScore } from '../src/m1/score.js';
import { CASOS, respuestaBase } from '../src/m1/casos.js';

// ---------------------------------------------------------------------------
// 1. Casos clínicos derivados del manual / S4 (valores esperados calculados a mano)
// ---------------------------------------------------------------------------
for (const caso of CASOS) {
  test(`caso «${caso.titulo}» reproduce el cálculo manual`, () => {
    const res = interpretar(caso.respuestas);
    assert.equal(res.completo, true, JSON.stringify(res.errores));
    const puntajes = Object.fromEntries(res.scores.map((s) => [s.id, s.puntaje]));
    const niveles = Object.fromEntries(res.scores.map((s) => [s.id, s.nivel]));
    assert.deepEqual(puntajes, caso.esperado.puntajes);
    assert.deepEqual(niveles, caso.esperado.niveles);
    assert.equal(res.bandera.n, caso.esperado.bandera.n);
    assert.equal(res.bandera.nivel, caso.esperado.bandera.nivel);
    assert.equal(res.lectura.tipo, caso.esperado.lectura.tipo);
    assert.deepEqual(res.lectura.ids, caso.esperado.lectura.ids);
  });
}

test('hay al menos 5 casos clínicos', () => {
  assert.ok(CASOS.length >= 5);
});

// ---------------------------------------------------------------------------
// 2. Pesos y cortes = Supplementary Table S4 (copia independiente, escrita a mano)
// ---------------------------------------------------------------------------
const S4 = {
  MV: { cortes: [3, 6], max: 9, pesos: { Q07: 2, Q17: 2, Q09: 1, Q08: 1, Q14: 1, Q25: 1, Edad: 1 } },
  VPPB: { cortes: [3, 6], max: 9, pesos: { Q29: 2, Q30: 1, Q31: 1, Q03: 1, Q25: 2, Q27: 1, Q41: 1 } },
  EM: { cortes: [3, 6], max: 8, pesos: { Q20: 1, Q21: 2, Q22: 1, Q23: 2, Q25: 1, Q03: 1 } },
  NV: { cortes: [3, 6], max: 8, pesos: { Q01: 2, Q02: 1, Q25: 2, Q04: 1, Q05: 1, Q41: 1 } },
  VB: { cortes: [3, 6], max: 9, pesos: { Edad: 2, Q19: 2, Q03: 1, Q02: 1, Q41: 2, Q35: 1 } }, // Edad: ≥60 +1, ≥70 +1
  MPPP: { cortes: [4, 7], max: 12, pesos: { Q01: 1, Q02: 1, Q26: 2, Q33: 2, Q18: 2, Q13: 1, Q15: 1, Q35: 1, Q40: 1 } },
};

test('los seis scores coinciden con S4 (ítems, pesos, cortes, máximo)', () => {
  assert.deepEqual(SCORES.map((s) => s.id), Object.keys(S4));
  for (const def of SCORES) {
    const ref = S4[def.id];
    const pesos = {};
    for (const e of def.elementos) pesos[e.ref] = (pesos[e.ref] ?? 0) + e.peso;
    assert.deepEqual(pesos, ref.pesos, def.id);
    assert.deepEqual([def.cortes.intermedia, def.cortes.alta], ref.cortes, def.id);
    assert.equal(def.max, ref.max, def.id);
    assert.equal(def.elementos.reduce((s, e) => s + e.peso, 0), def.max, `${def.id}: max = suma de pesos`);
  }
});

test('la bandera central tiene los 5 elementos de S4', () => {
  assert.deepEqual(BANDERA.elementos.map((e) => e.ref), ['Q12', 'Q25', 'Q28', 'Q36', 'Q40']);
});

// ---------------------------------------------------------------------------
// 3. Cortes de nivel (bordes)
// ---------------------------------------------------------------------------
test('cortes 0–2 / 3–5 / ≥6 y MPPP 0–3 / 4–6 / ≥7', () => {
  const c = { intermedia: 3, alta: 6 };
  assert.deepEqual([0, 2, 3, 5, 6, 9].map((p) => nivelDe(p, c)), ['baja', 'baja', 'intermedia', 'intermedia', 'alta', 'alta']);
  const m = { intermedia: 4, alta: 7 };
  assert.deepEqual([3, 4, 6, 7].map((p) => nivelDe(p, m)), ['baja', 'intermedia', 'intermedia', 'alta']);
});

test('MV exactamente en los bordes 2 → baja, 3 → intermedia, 6 → alta', () => {
  const mv = SCORES.find((s) => s.id === 'MV');
  const r2 = respuestaBase({ Q07: 1 }); // 2
  const r3 = respuestaBase({ Q07: 1, Q08: 1 }); // 3
  const r6 = respuestaBase({ Q07: 1, Q17: 1, Q08: 1, Q09: 1 }); // 6
  assert.deepEqual([r2, r3, r6].map((r) => [calcularScore(mv, r).puntaje, calcularScore(mv, r).nivel]),
    [[2, 'baja'], [3, 'intermedia'], [6, 'alta']]);
});

// ---------------------------------------------------------------------------
// 4. Edad
// ---------------------------------------------------------------------------
test('edad: MV suma bajo 50; VB suma desde 60 y otra vez desde 70', () => {
  const mv = SCORES.find((s) => s.id === 'MV');
  const vb = SCORES.find((s) => s.id === 'VB');
  const pMV = (edad) => calcularScore(mv, respuestaBase({ edad })).puntaje;
  const pVB = (edad) => calcularScore(vb, respuestaBase({ edad, Q03: 1 })).puntaje; // Q03=1 para aislar edad
  assert.deepEqual([49, 50].map(pMV), [1, 0]);
  assert.deepEqual([59, 60, 69, 70, 90].map(pVB), [0, 1, 1, 2, 2]);
});

// ---------------------------------------------------------------------------
// 5. Bandera: 0–1 sin bandera; 2 no concluyente; ≥3 prioritaria
// ---------------------------------------------------------------------------
test('niveles de la bandera central', () => {
  const nivel = (c) => interpretar(respuestaBase(c)).bandera.nivel;
  assert.equal(nivel({}), 'sin_bandera');
  assert.equal(nivel({ Q12: 1 }), 'sin_bandera');
  assert.equal(nivel({ Q12: 1, Q36: 1 }), 'no_concluyente');
  assert.equal(nivel({ Q12: 1, Q36: 1, Q25: 7 }), 'prioritaria');
  assert.ok(interpretar(respuestaBase({ Q12: 1, Q36: 1 })).sugerencias.some((s) => s.startsWith('Revisión médica')));
});

// ---------------------------------------------------------------------------
// 6. Sugerencias operativas (manual, sección 5)
// ---------------------------------------------------------------------------
test('sugerencias: VPPB alto → maniobras; EM intermedio → audiometría; VB intermedio → impulso cefálico', () => {
  const vppb = interpretar(CASOS.find((c) => c.id === 'vppb').respuestas).sugerencias;
  assert.ok(vppb.includes('Maniobras posicionales diagnósticas.'));
  const em = interpretar(respuestaBase({ Q21: 1, Q23: 1 })).sugerencias; // EM 2+2+1 = 5 intermedia
  assert.ok(em.includes('Audiometría y revisión otológica.'));
  const mppp = interpretar(CASOS.find((c) => c.id === 'mppp').respuestas).sugerencias;
  assert.ok(mppp.includes('Impulso cefálico / pruebas vestibulares.'));
  assert.ok(mppp.includes('Evaluación funcional dirigida y descartar coexistencias.'));
});

// ---------------------------------------------------------------------------
// 7. Ítems la codificación S1 y validación
// ---------------------------------------------------------------------------
test('41 ítems Q01–Q41 en orden, con códigos de S1', () => {
  assert.deepEqual(ITEMS.map((i) => i.id), Array.from({ length: 41 }, (_, k) => `Q${String(k + 1).padStart(2, '0')}`));
  const codigos = (id) => ITEMS.find((i) => i.id === id).opciones.map((o) => o.codigo).sort();
  assert.deepEqual(codigos('Q01'), [0, 1, 2]);
  assert.deepEqual(codigos('Q02'), [0, 1, 2]);
  assert.deepEqual(codigos('Q25'), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(codigos('Q26'), [1, 2, 3, 4, 5, 6, 7]);
  for (const id of ['Q20', 'Q21', 'Q22', 'Q23', 'Q24', 'Q38', 'Q39', 'Q40', 'Q41']) assert.deepEqual(codigos(id), [0, 1, 2]);
  for (let k = 3; k <= 19; k++) assert.deepEqual(codigos(`Q${String(k).padStart(2, '0')}`), [0, 1]);
  for (let k = 27; k <= 37; k++) assert.deepEqual(codigos(`Q${k}`), [0, 1]);
});

test('Q39 solo aplica a mujeres', () => {
  assert.equal(itemsAplicables({ sexo: 'M' }).length, 40);
  assert.equal(itemsAplicables({ sexo: 'F' }).length, 41);
  assert.deepEqual(validar(respuestaBase({ sexo: 'M' })), []);
  assert.deepEqual(validar(respuestaBase({ sexo: 'F' })).map((e) => e.campo), ['Q39']);
  assert.deepEqual(validar(respuestaBase({ sexo: 'F', Q39: 2 })), []);
});

test('validación: respuesta faltante, código fuera de rango y edad', () => {
  const r = respuestaBase({ Q20: 3 });
  delete r.Q05;
  r.edad = undefined;
  const campos = validar(r).map((e) => e.campo).sort();
  assert.deepEqual(campos, ['Q05', 'Q20', 'edad']);
  assert.equal(interpretar(r).completo, false);
});

test('los aportes se listan de mayor a menor peso', () => {
  const res = interpretar(CASOS.find((c) => c.id === 'vppb').respuestas);
  const vppb = res.scores.find((s) => s.id === 'VPPB');
  const pesos = vppb.aportes.map((a) => a.peso);
  assert.deepEqual(pesos, [...pesos].sort((a, b) => b - a));
  assert.equal(vppb.aportes.length, 7);
});
