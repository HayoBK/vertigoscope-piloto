// M1 — Los 41 ítems del cuestionario de perfil sintomático (O&N, ON-26-496R1).
// Fuentes:
//   - Redacción en español: Supplementary Table S8 (codebook), que transcribe el
//     cuestionario original «Encuesta PerfilVertigo2016.pdf».
//   - Opciones de respuesta y su orden: el PDF original.
//   - Códigos de respuesta: Supplementary Table S1 / S8.
// Lógica de salto: el manual del score no define ninguna. La única condición es la
// que trae el propio cuestionario: Q39 («Para mujeres») se muestra solo si sexo = F.
// Q39 no entra en ningún score.

const SI_NO = [
  { codigo: 1, etiqueta: 'Sí' },
  { codigo: 0, etiqueta: 'No' },
];

// S1 patrón D: 0 = ningún oído; 1 = un oído; 2 = ambos oídos. Orden del PDF.
const OIDOS = [
  { codigo: 1, etiqueta: 'Un oído' },
  { codigo: 2, etiqueta: 'Ambos oídos' },
  { codigo: 0, etiqueta: 'Ningún oído' },
];

// S1 patrón G: 0 = sin cambio; 1 = menos mareo; 2 = más mareo. Orden del PDF.
const CAMBIO = [
  { codigo: 2, etiqueta: 'Genera más mareo' },
  { codigo: 1, etiqueta: 'Genera menos mareo' },
  { codigo: 0, etiqueta: 'No hay cambios' },
];

const ENC_SIENTE = 'Mientras está presentando su mareo/vértigo, ¿siente usted…';
const ENC_SINO = 'Responda sí o no…';
const ENC_AUDICION = 'Respecto a su audición, siente…';
const ENC_OIDOS = 'Sus oídos…';
const ENC_FRASES = '¿Cuál de las siguientes frases describe sus síntomas?';
const ENC_CAMBIO = 'Por favor indique si su mareo cambia…';

function sn(id, bloque, encabezado, texto) {
  return { id, bloque, encabezado, texto, opciones: SI_NO };
}

export const ITEMS = [
  {
    id: 'Q01', bloque: 'Temporal', encabezado: null,
    texto: '¿Es su mareo/vértigo constante o se presenta en crisis?',
    opciones: [
      { codigo: 0, etiqueta: 'Es constante' },
      { codigo: 1, etiqueta: 'Se presenta en crisis' },
      { codigo: 2, etiqueta: 'Presenté una crisis importante reciente y desde entonces los síntomas han disminuido' },
    ],
  },
  {
    id: 'Q02', bloque: 'Temporal', encabezado: null,
    texto: '¿Hace cuánto tiempo presenta usted su problema de mareo?',
    opciones: [
      { codigo: 0, etiqueta: 'Menos de 3 meses' },
      { codigo: 1, etiqueta: 'Más de 3 meses pero menos de un año' },
      { codigo: 2, etiqueta: 'Más de un año' },
    ],
  },
  sn('Q03', 'Fenomenología', ENC_SIENTE, '¿Que usted o el mundo están girando?'),
  sn('Q04', 'Fenomenología', ENC_SIENTE, '¿Inestabilidad o como estar en un barco?'),
  sn('Q05', 'Fenomenología', ENC_SIENTE, '¿Náuseas?'),
  sn('Q06', 'Fenomenología', ENC_SIENTE, '¿Como si su cabeza flotara?'),
  sn('Q07', 'Migrañoso', ENC_SIENTE, '¿Dolor de cabeza?'),
  sn('Q08', 'Migrañoso', ENC_SIENTE, '¿Sensación de presión en su cabeza?'),
  sn('Q09', 'Migrañoso', ENC_SIENTE, '¿Es muy sensible a la luz, luces o cambios en los sonidos a su alrededor?'),
  sn('Q10', 'Migrañoso / auditivo', ENC_SIENTE, '¿Es muy sensible a sonidos, ruidos o cambios en los sonidos a su alrededor?'),
  sn('Q11', 'Auditivo / migrañoso', ENC_SIENTE, '¿Los sonidos lo hacen sentir más mareado o que el mundo se mueva?'),
  sn('Q12', 'Cautela', ENC_SINO, '¿Ha perdido el conocimiento o se ha desmayado?'),
  sn('Q13', 'Funcional', ENC_SINO, '¿Vive gran parte del día, la mayoría de los días, con temor de que pueda presentar mareo?'),
  sn('Q14', 'Migrañoso', ENC_SINO, '¿Alguien en su familia tiene dolores de cabeza recurrentes?'),
  sn('Q15', 'Funcional', ENC_SINO, '¿Tiene usted miedo a caer?'),
  sn('Q16', 'Funcional', ENC_SINO, '¿Siente gran ansiedad y angustia frente a su mareo?'),
  sn('Q17', 'Migrañoso', ENC_SINO, '¿Ha tenido dolores de cabeza prolongados con náuseas o sensibilidad a la luz?'),
  sn('Q18', 'Funcional', ENC_SINO, '¿Está usted pendiente gran parte del día de su equilibrio, de si está mareado o de si se va a marear?'),
  sn('Q19', 'Vestibular bilateral', ENC_SINO, '¿Tiene problemas para caminar en la oscuridad?'),
  { id: 'Q20', bloque: 'Auditivo', encabezado: ENC_AUDICION, texto: '¿Un cambio para peor, recientemente?', opciones: OIDOS },
  { id: 'Q21', bloque: 'Auditivo', encabezado: ENC_AUDICION, texto: '¿Cambios durante una crisis de mareo/vértigo?', opciones: OIDOS },
  { id: 'Q22', bloque: 'Auditivo', encabezado: ENC_OIDOS, texto: '¿Presentan ruido o pitidos cuando está mareado?', opciones: OIDOS },
  { id: 'Q23', bloque: 'Auditivo', encabezado: ENC_OIDOS, texto: '¿Se sienten tapados cuando está mareado?', opciones: OIDOS },
  { id: 'Q24', bloque: 'Auditivo', encabezado: ENC_OIDOS, texto: '¿Presentan dolor cuando está mareado?', opciones: OIDOS },
  {
    id: 'Q25', bloque: 'Temporal', encabezado: null,
    texto: 'Mi crisis típica de mareo/vértigo dura (elija solo una)',
    opciones: [
      { codigo: 1, etiqueta: 'Menos de 3 minutos' },
      { codigo: 2, etiqueta: 'Más de 3 pero menos de 15 minutos' },
      { codigo: 3, etiqueta: 'Más de 15 minutos pero menos de una hora' },
      { codigo: 4, etiqueta: 'Más de 1 hora pero menos de 12 horas' },
      { codigo: 5, etiqueta: 'Más de 12 horas pero menos de una semana' },
      { codigo: 6, etiqueta: 'Semanas a meses' },
      { codigo: 7, etiqueta: 'Varían demasiado' },
    ],
  },
  {
    id: 'Q26', bloque: 'Temporal', encabezado: null,
    texto: 'Habitualmente tengo una crisis (elija solo una)',
    opciones: [
      { codigo: 1, etiqueta: 'Sólo he presentado una crisis' },
      { codigo: 2, etiqueta: 'Mi mareo es constante, no presento crisis' },
      { codigo: 3, etiqueta: 'Tengo menos de una crisis al mes' },
      { codigo: 4, etiqueta: 'Al menos una vez al mes, pero menos de una a la semana' },
      { codigo: 5, etiqueta: 'Al menos una a la semana, pero menos de una al día' },
      { codigo: 6, etiqueta: 'Todos o casi todos los días' },
      { codigo: 7, etiqueta: 'Varía mucho' },
    ],
  },
  sn('Q27', 'Temporal', ENC_FRASES, 'Mareo en crisis súbitas, pero normal sin síntomas entre crisis'),
  sn('Q28', 'Cautela / funcional', ENC_FRASES, 'Mareo al estar sentado o estando quieto de pie'),
  sn('Q29', 'Posicional', ENC_FRASES, 'Mareo al girar en la cama de uno a otro lado'),
  sn('Q30', 'Posicional', ENC_FRASES, 'Mareo al levantarme de la cama'),
  sn('Q31', 'Posicional', ENC_FRASES, 'Mareo al acostarme en la cama'),
  sn('Q32', 'Posicional / movimiento cefálico', ENC_FRASES, 'Al estar de pie, mareo al girar o mover la cabeza, sobre todo rápidamente'),
  sn('Q33', 'Funcional / MPPP', ENC_FRASES, 'Mareo al estar en espacios llenos de mucha gente'),
  sn('Q34', 'Funcional / autonómico', ENC_FRASES, 'Adormecimiento de manos u opresión en el pecho cuando se marea'),
  sn('Q35', 'Funcional / general', ENC_FRASES, 'Mareo al estar en movimiento'),
  sn('Q36', 'Cautela / ortostático', ENC_FRASES, 'Mareo muy corto al levantarme rápido de una silla'),
  sn('Q37', 'Modificador temporal', ENC_FRASES, 'Amanezco bien, pero a las pocas horas aparece mi mareo'),
  { id: 'Q38', bloque: 'Modificador', encabezado: ENC_CAMBIO, texto: 'En ciertas posiciones', opciones: CAMBIO },
  { id: 'Q39', bloque: 'Modificador', encabezado: ENC_CAMBIO, texto: 'Para mujeres: en su período menstrual', opciones: CAMBIO, soloSi: { sexo: 'F' } },
  { id: 'Q40', bloque: 'Modificador', encabezado: ENC_CAMBIO, texto: 'Al quedarse quieto', opciones: CAMBIO },
  { id: 'Q41', bloque: 'Modificador', encabezado: ENC_CAMBIO, texto: 'Cuando mueve rápidamente su cabeza', opciones: CAMBIO },
];

export const ITEM_POR_ID = Object.fromEntries(ITEMS.map((it) => [it.id, it]));

/** ¿Corresponde mostrar (y exigir) este ítem para esta persona? */
export function itemAplica(item, datos) {
  if (!item.soloSi) return true;
  return Object.entries(item.soloSi).every(([k, v]) => datos?.[k] === v);
}

/** Ítems que se muestran a esta persona, en orden. */
export function itemsAplicables(datos) {
  return ITEMS.filter((it) => itemAplica(it, datos));
}

export function etiquetaRespuesta(id, codigo) {
  const it = ITEM_POR_ID[id];
  const op = it?.opciones.find((o) => o.codigo === codigo);
  return op ? op.etiqueta : '—';
}
