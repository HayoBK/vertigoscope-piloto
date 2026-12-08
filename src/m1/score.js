// M1 — Score clínico por diagnóstico (scores paralelos) y bandera de cautela central.
//
// Fuente de pesos, condiciones y cortes: Supplementary Table S4 (O&N, ON-26-496R1),
// idéntica ítem por ítem al «Manual de Sistema de Score (the magic)», sección 2 A–G.
// Lectura integrada y sugerencias de estudios: manual, secciones 3, 4 y 5.
//
// Módulo puro: sin navegador ni almacenamiento. Lo usan la app y las pruebas.
//
// Diferencia conocida manual vs S4 (se sigue S4, la versión publicada):
//   el manual lista en la bandera central un sexto elemento, «incompatibilidad entre
//   perfiles», sin definición operativa; S4 no lo incluye. No se implementa.
//
// Nota: el resultado es «compatibilidad» baja/intermedia/alta, no una probabilidad
// calibrada (Tabla 2: «the score is not a calibrated probability»).

import { ITEMS, itemAplica } from './items.js';

// Condición: { v: variable, eq | en | lt | gte }
// Cada elemento: { ref, cond, peso, texto }
export const SCORES = [
  {
    id: 'MV', nombre: 'Migraña vestibular', max: 9, cortes: { intermedia: 3, alta: 6 },
    elementos: [
      { ref: 'Q07', cond: { v: 'Q07', eq: 1 }, peso: 2, texto: 'Dolor de cabeza durante el mareo' },
      { ref: 'Q17', cond: { v: 'Q17', eq: 1 }, peso: 2, texto: 'Cefalea prolongada con náuseas/fotofobia' },
      { ref: 'Q09', cond: { v: 'Q09', eq: 1 }, peso: 1, texto: 'Sensibilidad a luz / cambios sensoriales' },
      { ref: 'Q08', cond: { v: 'Q08', eq: 1 }, peso: 1, texto: 'Presión en la cabeza' },
      { ref: 'Q14', cond: { v: 'Q14', eq: 1 }, peso: 1, texto: 'Antecedente familiar de cefalea' },
      { ref: 'Q25', cond: { v: 'Q25', en: [4, 5] }, peso: 1, texto: 'Crisis de 1 hora a 1 semana' },
      { ref: 'Edad', cond: { v: 'edad', lt: 50 }, peso: 1, texto: 'Edad menor de 50 años' },
    ],
  },
  {
    id: 'VPPB', nombre: 'Vértigo posicional paroxístico benigno', max: 9, cortes: { intermedia: 3, alta: 6 },
    elementos: [
      { ref: 'Q29', cond: { v: 'Q29', eq: 1 }, peso: 2, texto: 'Mareo al girar en la cama' },
      { ref: 'Q30', cond: { v: 'Q30', eq: 1 }, peso: 1, texto: 'Mareo al levantarse de la cama' },
      { ref: 'Q31', cond: { v: 'Q31', eq: 1 }, peso: 1, texto: 'Mareo al acostarse' },
      { ref: 'Q03', cond: { v: 'Q03', eq: 1 }, peso: 1, texto: 'Sensación de giro' },
      { ref: 'Q25', cond: { v: 'Q25', en: [1, 2] }, peso: 2, texto: 'Crisis de menos de 15 minutos' },
      { ref: 'Q27', cond: { v: 'Q27', eq: 1 }, peso: 1, texto: 'Normal entre crisis' },
      { ref: 'Q41', cond: { v: 'Q41', eq: 2 }, peso: 1, texto: 'Más mareo al mover rápido la cabeza' },
    ],
  },
  {
    id: 'EM', nombre: 'Enfermedad de Ménière (perfil audio-vestibular)', max: 8, cortes: { intermedia: 3, alta: 6 },
    nota: 'Orientación audio-vestibular, no diagnóstico positivo (S4).',
    elementos: [
      { ref: 'Q20', cond: { v: 'Q20', en: [1, 2] }, peso: 1, texto: 'Audición peor recientemente' },
      { ref: 'Q21', cond: { v: 'Q21', en: [1, 2] }, peso: 2, texto: 'Cambios auditivos durante la crisis' },
      { ref: 'Q22', cond: { v: 'Q22', en: [1, 2] }, peso: 1, texto: 'Tinnitus durante la crisis' },
      { ref: 'Q23', cond: { v: 'Q23', en: [1, 2] }, peso: 2, texto: 'Oído tapado durante la crisis' },
      { ref: 'Q25', cond: { v: 'Q25', en: [3, 4, 5] }, peso: 1, texto: 'Crisis de 15 minutos a 1 semana' },
      { ref: 'Q03', cond: { v: 'Q03', eq: 1 }, peso: 1, texto: 'Sensación de giro' },
    ],
  },
  {
    id: 'NV', nombre: 'Neuronitis / vestibulopatía unilateral', max: 8, cortes: { intermedia: 3, alta: 6 },
    elementos: [
      { ref: 'Q01', cond: { v: 'Q01', eq: 2 }, peso: 2, texto: 'Crisis importante reciente con síntomas residuales' },
      { ref: 'Q02', cond: { v: 'Q02', eq: 0 }, peso: 1, texto: 'Evolución menor de 3 meses' },
      { ref: 'Q25', cond: { v: 'Q25', en: [4, 5] }, peso: 2, texto: 'Crisis de 1 hora a 1 semana' },
      { ref: 'Q04', cond: { v: 'Q04', eq: 1 }, peso: 1, texto: 'Inestabilidad / sensación de barco' },
      { ref: 'Q05', cond: { v: 'Q05', eq: 1 }, peso: 1, texto: 'Náuseas' },
      { ref: 'Q41', cond: { v: 'Q41', eq: 2 }, peso: 1, texto: 'Más mareo al mover rápido la cabeza' },
    ],
  },
  {
    id: 'VB', nombre: 'Vestibulopatía bilateral', max: 9, cortes: { intermedia: 3, alta: 6 },
    elementos: [
      { ref: 'Edad', cond: { v: 'edad', gte: 60 }, peso: 1, texto: 'Edad 60 años o más' },
      { ref: 'Edad', cond: { v: 'edad', gte: 70 }, peso: 1, texto: 'Edad 70 años o más (adicional)' },
      { ref: 'Q19', cond: { v: 'Q19', eq: 1 }, peso: 2, texto: 'Dificultad para caminar en la oscuridad' },
      { ref: 'Q03', cond: { v: 'Q03', eq: 0 }, peso: 1, texto: 'Ausencia de giro' },
      { ref: 'Q02', cond: { v: 'Q02', eq: 2 }, peso: 1, texto: 'Más de un año de evolución' },
      { ref: 'Q41', cond: { v: 'Q41', eq: 2 }, peso: 2, texto: 'Más mareo al mover rápido la cabeza' },
      { ref: 'Q35', cond: { v: 'Q35', eq: 1 }, peso: 1, texto: 'Mareo al estar en movimiento' },
    ],
  },
  {
    id: 'MPPP', nombre: 'Mareo postural-perceptual persistente', max: 12, cortes: { intermedia: 4, alta: 7 },
    elementos: [
      { ref: 'Q01', cond: { v: 'Q01', eq: 0 }, peso: 1, texto: 'Mareo constante' },
      { ref: 'Q02', cond: { v: 'Q02', eq: 2 }, peso: 1, texto: 'Más de un año de evolución' },
      { ref: 'Q26', cond: { v: 'Q26', eq: 2 }, peso: 2, texto: 'Mareo constante sin crisis' },
      { ref: 'Q33', cond: { v: 'Q33', eq: 1 }, peso: 2, texto: 'Mareo en espacios con mucha gente' },
      { ref: 'Q18', cond: { v: 'Q18', eq: 1 }, peso: 2, texto: 'Hipervigilancia del equilibrio' },
      { ref: 'Q13', cond: { v: 'Q13', eq: 1 }, peso: 1, texto: 'Temor persistente al mareo' },
      { ref: 'Q15', cond: { v: 'Q15', eq: 1 }, peso: 1, texto: 'Miedo a caer' },
      { ref: 'Q35', cond: { v: 'Q35', eq: 1 }, peso: 1, texto: 'Mareo al estar en movimiento' },
      { ref: 'Q40', cond: { v: 'Q40', eq: 1 }, peso: 1, texto: 'Menos mareo al quedarse quieto' },
    ],
  },
];

export const BANDERA = {
  id: 'CENTRAL', nombre: 'Bandera de cautela central / no concluyente', max: 5,
  elementos: [
    { ref: 'Q12', cond: { v: 'Q12', eq: 1 }, peso: 1, texto: 'Pérdida de conocimiento / desmayo' },
    { ref: 'Q25', cond: { v: 'Q25', en: [6, 7] }, peso: 1, texto: 'Duración de semanas a meses o muy variable' },
    { ref: 'Q28', cond: { v: 'Q28', eq: 1 }, peso: 1, texto: 'Mareo sentado o quieto de pie' },
    { ref: 'Q36', cond: { v: 'Q36', eq: 1 }, peso: 1, texto: 'Mareo muy corto al levantarse rápido' },
    { ref: 'Q40', cond: { v: 'Q40', eq: 2 }, peso: 1, texto: 'Más mareo al quedarse quieto' },
  ],
};

export const NIVELES = { baja: 'baja', intermedia: 'intermedia', alta: 'alta' };

// Códigos válidos por ítem (S1). Se derivan de las opciones de items.js.
const CODIGOS_VALIDOS = Object.fromEntries(ITEMS.map((it) => [it.id, it.opciones.map((o) => o.codigo)]));

/** Devuelve la lista de problemas de las respuestas (vacía si están completas y válidas). */
export function validar(r) {
  const errores = [];
  if (!Number.isInteger(r?.edad) || r.edad < 0 || r.edad > 120) {
    errores.push({ campo: 'edad', motivo: 'falta o fuera de rango (entero 0–120)' });
  }
  for (const it of ITEMS) {
    const v = r?.[it.id];
    if (!itemAplica(it, r)) {
      if (v !== undefined && v !== null && !CODIGOS_VALIDOS[it.id].includes(v)) {
        errores.push({ campo: it.id, motivo: `código inválido: ${v}` });
      }
      continue;
    }
    if (v === undefined || v === null) errores.push({ campo: it.id, motivo: 'sin respuesta' });
    else if (!CODIGOS_VALIDOS[it.id].includes(v)) errores.push({ campo: it.id, motivo: `código inválido: ${v}` });
  }
  return errores;
}

export function cumple(cond, r) {
  const x = r?.[cond.v];
  if (x === undefined || x === null) return false;
  if ('eq' in cond) return x === cond.eq;
  if ('en' in cond) return cond.en.includes(x);
  if ('lt' in cond) return x < cond.lt;
  if ('gte' in cond) return x >= cond.gte;
  throw new Error(`Condición no reconocida: ${JSON.stringify(cond)}`);
}

export function nivelDe(puntaje, cortes) {
  if (puntaje >= cortes.alta) return NIVELES.alta;
  if (puntaje >= cortes.intermedia) return NIVELES.intermedia;
  return NIVELES.baja;
}

/** Calcula un score: puntaje, nivel y los elementos que aportaron (mayor peso primero). */
export function calcularScore(def, r) {
  const aportes = def.elementos.filter((e) => cumple(e.cond, r));
  const puntaje = aportes.reduce((s, e) => s + e.peso, 0);
  return {
    id: def.id,
    nombre: def.nombre,
    puntaje,
    max: def.max,
    nivel: nivelDe(puntaje, def.cortes),
    aportes: [...aportes].sort((a, b) => b.peso - a.peso).map(({ ref, peso, texto }) => ({ ref, peso, texto })),
  };
}

/** Bandera de cautela central: 0–1 sin bandera; 2 no concluyente; ≥3 revisión prioritaria (S4). */
export function calcularBandera(r) {
  const activos = BANDERA.elementos.filter((e) => cumple(e.cond, r)).map(({ ref, texto }) => ({ ref, texto }));
  const n = activos.length;
  const nivel = n >= 3 ? 'prioritaria' : n === 2 ? 'no_concluyente' : 'sin_bandera';
  return { n, max: BANDERA.max, nivel, activos };
}

const TEXTO_BANDERA = {
  sin_bandera: 'Sin bandera especial.',
  no_concluyente: 'Cuadro no concluyente: considerar evaluación médica prioritaria.',
  prioritaria: 'Priorizar revisión médica.',
};

/**
 * Lectura integrada (manual, sección 3) y sugerencias operativas (secciones 4 y 5).
 * «Claramente domina» no está definido en el manual: aquí, un único score en nivel alto.
 */
export function interpretar(r) {
  const errores = validar(r);
  const scores = SCORES.map((d) => calcularScore(d, r));
  const bandera = calcularBandera(r);
  const altos = scores.filter((s) => s.nivel === NIVELES.alta).map((s) => s.id);

  let lectura;
  if (altos.length === 1) lectura = { tipo: 'principal', ids: altos, texto: `Sugerencia diagnóstica principal: ${altos[0]}.` };
  else if (altos.length >= 2) lectura = { tipo: 'coexistencia', ids: altos, texto: `Considerar coexistencia diagnóstica: ${altos.join(' + ')}.` };
  else lectura = { tipo: 'no_concluyente', ids: [], texto: 'Ningún score es alto: resultado no concluyente.' };

  const nivel = Object.fromEntries(scores.map((s) => [s.id, s.nivel]));
  const alto = (id) => nivel[id] === NIVELES.alta;
  const almenosInter = (id) => nivel[id] !== NIVELES.baja;
  const sugerencias = [];
  if (alto('MV')) sugerencias.push('Priorizar evaluación orientada a migraña vestibular.');
  if (alto('VPPB')) sugerencias.push('Maniobras posicionales diagnósticas.');
  if (almenosInter('EM')) sugerencias.push('Audiometría y revisión otológica.');
  if (almenosInter('VB') || almenosInter('NV')) sugerencias.push('Impulso cefálico / pruebas vestibulares.');
  if (alto('MPPP')) sugerencias.push('Evaluación funcional dirigida y descartar coexistencias.');
  if (bandera.nivel !== 'sin_bandera') sugerencias.push('Revisión médica prioritaria: no resolver solo por encuesta.');

  return {
    completo: errores.length === 0,
    errores,
    scores,
    bandera: { ...bandera, texto: TEXTO_BANDERA[bandera.nivel] },
    lectura,
    sugerencias,
  };
}
