// Casos de prueba de M1 derivados del manual del score / Tabla S4.
// Los valores «esperado» están calculados A MANO desde S4 (no con el código), y las
// pruebas automáticas (tests/m1.score.test.js) verifican que el motor los reproduce.
// La app permite abrir cada caso en la pantalla de resultado («Casos de prueba»).
//
// Respuesta base (neutra): todos los sí/no = 0; Q01 = 1 (en crisis); Q02 = 1 (3–12 meses);
// Q20–Q24 = 0 (ningún oído); Q25 = 3 (15–60 min); Q26 = 3 (< 1 crisis/mes); Q38–Q41 = 0;
// edad 55; sexo M.
// Ojo: ningún valor de Q25 es neutro en S4. Con Q25 = 3 la base suma EM +1,
// y con Q03 = 0 (sin giro) suma VB +1. Base: MV 0, VPPB 0, EM 1, NV 0, VB 1, MPPP 0; bandera 0.

import { ITEMS } from './items.js';

export function respuestaBase(cambios = {}) {
  const r = { edad: 55, sexo: 'M' };
  for (const it of ITEMS) {
    if (it.soloSi) continue;
    r[it.id] = 0;
  }
  Object.assign(r, { Q01: 1, Q02: 1, Q25: 3, Q26: 3 });
  return { ...r, ...cambios };
}

export const CASOS = [
  {
    id: 'vppb',
    titulo: 'VPPB típico',
    descripcion: 'Mareo breve al girar, levantarse y acostarse en la cama; giro; normal entre crisis; más mareo al mover rápido la cabeza.',
    respuestas: respuestaBase({ Q29: 1, Q30: 1, Q31: 1, Q03: 1, Q25: 1, Q27: 1, Q41: 2 }),
    // VPPB 2+1+1+1+2+1+1 = 9 · EM: Q03 +1 · NV: Q41 +1 · VB: Q41 +2 (Q03 = 1 no suma)
    esperado: {
      puntajes: { MV: 0, VPPB: 9, EM: 1, NV: 1, VB: 2, MPPP: 0 },
      niveles: { MV: 'baja', VPPB: 'alta', EM: 'baja', NV: 'baja', VB: 'baja', MPPP: 'baja' },
      bandera: { n: 0, nivel: 'sin_bandera' },
      lectura: { tipo: 'principal', ids: ['VPPB'] },
    },
  },
  {
    id: 'mv',
    titulo: 'Migraña vestibular típica (35 años)',
    descripcion: 'Cefalea durante la crisis, cefalea prolongada con fotofobia, fotosensibilidad, presión cefálica, antecedente familiar; crisis de 1 a 12 h.',
    respuestas: respuestaBase({ edad: 35, Q07: 1, Q17: 1, Q09: 1, Q08: 1, Q14: 1, Q25: 4 }),
    // MV 2+2+1+1+1+1(Q25)+1(edad) = 9 · EM: Q25=4 +1 · NV: Q25=4 +2 · VB: Q03=0 +1
    esperado: {
      puntajes: { MV: 9, VPPB: 0, EM: 1, NV: 2, VB: 1, MPPP: 0 },
      niveles: { MV: 'alta', VPPB: 'baja', EM: 'baja', NV: 'baja', VB: 'baja', MPPP: 'baja' },
      bandera: { n: 0, nivel: 'sin_bandera' },
      lectura: { tipo: 'principal', ids: ['MV'] },
    },
  },
  {
    id: 'em',
    titulo: 'Perfil audio-vestibular (Ménière)',
    descripcion: 'Hipoacusia reciente y fluctuante en crisis, tinnitus y plenitud ótica en crisis; crisis de 15–60 min con giro.',
    respuestas: respuestaBase({ Q20: 1, Q21: 1, Q22: 1, Q23: 2, Q25: 3, Q03: 1, Q27: 1 }),
    // EM 1+2+1+2+1+1 = 8 · VPPB: Q03 +1, Q27 +1 = 2 · VB: 0 (hay giro)
    esperado: {
      puntajes: { MV: 0, VPPB: 2, EM: 8, NV: 0, VB: 0, MPPP: 0 },
      niveles: { MV: 'baja', VPPB: 'baja', EM: 'alta', NV: 'baja', VB: 'baja', MPPP: 'baja' },
      bandera: { n: 0, nivel: 'sin_bandera' },
      lectura: { tipo: 'principal', ids: ['EM'] },
    },
  },
  {
    id: 'nv',
    titulo: 'Neuronitis vestibular (45 años)',
    descripcion: 'Crisis importante reciente con síntomas residuales, menos de 3 meses, crisis de 12 h a 1 semana, inestabilidad, náuseas, giro.',
    respuestas: respuestaBase({ edad: 45, Q01: 2, Q02: 0, Q25: 5, Q04: 1, Q05: 1, Q41: 2, Q03: 1 }),
    // NV 2+1+2+1+1+1 = 8 · MV: Q25=5 +1, edad +1 = 2 · VPPB: Q03 +1, Q41 +1 = 2
    // EM: Q25=5 +1, Q03 +1 = 2 · VB: Q41 +2 = 2
    esperado: {
      puntajes: { MV: 2, VPPB: 2, EM: 2, NV: 8, VB: 2, MPPP: 0 },
      niveles: { MV: 'baja', VPPB: 'baja', EM: 'baja', NV: 'alta', VB: 'baja', MPPP: 'baja' },
      bandera: { n: 0, nivel: 'sin_bandera' },
      lectura: { tipo: 'principal', ids: ['NV'] },
    },
  },
  {
    id: 'vb',
    titulo: 'Vestibulopatía bilateral (75 años)',
    descripcion: 'Dificultad para caminar a oscuras, sin giro, más de un año, más mareo con movimientos rápidos de cabeza y al estar en movimiento.',
    respuestas: respuestaBase({ edad: 75, Q19: 1, Q03: 0, Q02: 2, Q41: 2, Q35: 1 }),
    // VB 1+1+2+1+1+2+1 = 9 · MPPP: Q02 +1, Q35 +1 = 2 · VPPB: Q41 +1 · NV: Q41 +1 · EM: Q25=3 +1
    esperado: {
      puntajes: { MV: 0, VPPB: 1, EM: 1, NV: 1, VB: 9, MPPP: 2 },
      niveles: { MV: 'baja', VPPB: 'baja', EM: 'baja', NV: 'baja', VB: 'alta', MPPP: 'baja' },
      bandera: { n: 0, nivel: 'sin_bandera' },
      lectura: { tipo: 'principal', ids: ['VB'] },
    },
  },
  {
    id: 'mppp',
    titulo: 'MPPP',
    descripcion: 'Mareo constante sin crisis por más de un año, en espacios con gente y en movimiento; hipervigilancia, temor, miedo a caer; mejora quieto.',
    respuestas: respuestaBase({ Q01: 0, Q02: 2, Q26: 2, Q33: 1, Q18: 1, Q13: 1, Q15: 1, Q35: 1, Q40: 1 }),
    // MPPP 1+1+2+2+2+1+1+1+1 = 12 · VB: Q03=0 +1, Q02=2 +1, Q35 +1 = 3 (intermedia) · EM: 1
    esperado: {
      puntajes: { MV: 0, VPPB: 0, EM: 1, NV: 0, VB: 3, MPPP: 12 },
      niveles: { MV: 'baja', VPPB: 'baja', EM: 'baja', NV: 'baja', VB: 'intermedia', MPPP: 'alta' },
      bandera: { n: 0, nivel: 'sin_bandera' },
      lectura: { tipo: 'principal', ids: ['MPPP'] },
    },
  },
  {
    id: 'mv_vppb',
    titulo: 'Coexistencia MV + VPPB (40 años)',
    descripcion: 'Rasgos migrañosos y posicionales a la vez (ejemplo de coexistencia del manual, sección 3).',
    respuestas: respuestaBase({ edad: 40, Q07: 1, Q17: 1, Q09: 1, Q14: 1, Q29: 1, Q30: 1, Q31: 1, Q03: 1, Q25: 2, Q27: 1 }),
    // MV 2+2+1+1+1(edad) = 7 · VPPB 2+1+1+1+2+1 = 8 · EM: Q03 +1
    esperado: {
      puntajes: { MV: 7, VPPB: 8, EM: 1, NV: 0, VB: 0, MPPP: 0 },
      niveles: { MV: 'alta', VPPB: 'alta', EM: 'baja', NV: 'baja', VB: 'baja', MPPP: 'baja' },
      bandera: { n: 0, nivel: 'sin_bandera' },
      lectura: { tipo: 'coexistencia', ids: ['MV', 'VPPB'] },
    },
  },
  {
    id: 'bandera',
    titulo: 'Bandera de cautela central (5 de 5)',
    descripcion: 'Desmayo, duración de semanas a meses, mareo quieto, mareo muy breve al pararse, más mareo al quedarse quieto.',
    respuestas: respuestaBase({ Q12: 1, Q25: 6, Q28: 1, Q36: 1, Q40: 2 }),
    // Bandera 5 → prioritaria · EM: Q25=6 no suma = 0 · VB: Q03=0 +1
    esperado: {
      puntajes: { MV: 0, VPPB: 0, EM: 0, NV: 0, VB: 1, MPPP: 0 },
      niveles: { MV: 'baja', VPPB: 'baja', EM: 'baja', NV: 'baja', VB: 'baja', MPPP: 'baja' },
      bandera: { n: 5, nivel: 'prioritaria' },
      lectura: { tipo: 'no_concluyente', ids: [] },
    },
  },
  {
    id: 'bandera2',
    titulo: 'Bandera con 2 elementos (no concluyente)',
    descripcion: 'Desmayo y mareo sentado o quieto de pie; sin otros rasgos.',
    respuestas: respuestaBase({ Q12: 1, Q28: 1 }),
    esperado: {
      puntajes: { MV: 0, VPPB: 0, EM: 1, NV: 0, VB: 1, MPPP: 0 },
      niveles: { MV: 'baja', VPPB: 'baja', EM: 'baja', NV: 'baja', VB: 'baja', MPPP: 'baja' },
      bandera: { n: 2, nivel: 'no_concluyente' },
      lectura: { tipo: 'no_concluyente', ids: [] },
    },
  },
];
