// M1 — Pantallas del cuestionario y del resultado para el operador.
import { itemsAplicables, etiquetaRespuesta } from './items.js';
import { interpretar } from './score.js';
import { CASOS } from './casos.js';
import * as store from '../store.js';
import { esc, ir } from '../util.js';

const NOMBRE_NIVEL = { baja: 'Baja', intermedia: 'Intermedia', alta: 'Alta' };

// ---------------------------------------------------------------------------
// Datos iniciales (sin nombre ni RUT: solo un código de participante)
// ---------------------------------------------------------------------------
export function vistaInicioM1(raiz) {
  const actual = store.sesion(store.actualId());
  const enCurso = actual && !actual.m1 && Number.isInteger(actual.respuestas?.edad);
  // sesión abierta desde la captura ocular: falta edad y sexo; se completa la misma sesión
  const desdeCaptura = actual && !actual.m1 && !Number.isInteger(actual.respuestas?.edad);
  raiz.innerHTML = `
    <h1>Cuestionario</h1>
    <p class="sub">41 preguntas, una por pantalla. Lo responde la persona; el resultado es para el operador.</p>
    ${enCurso ? `
      <div class="aviso">
        Hay un cuestionario en curso (<b>${esc(actual.participante)}</b>).
        <div class="fila"><a class="btn" href="#/m1/p/1">Continuar</a></div>
      </div>` : ''}
    <form id="f" class="tarjeta" autocomplete="off">
      <label>Código del participante
        <input name="participante" required maxlength="20" pattern="[A-Za-z0-9_-]+" placeholder="p. ej. V01"
          ${desdeCaptura ? `value="${esc(actual.participante)}" readonly` : ''}>
        <small>${desdeCaptura ? 'Mismo participante de la captura ocular.' : 'Sin nombre ni RUT. Solo letras, números, guion.'}</small>
      </label>
      <label>Edad (años)
        <input name="edad" type="number" inputmode="numeric" min="18" max="110" required>
      </label>
      <fieldset>
        <legend>Sexo</legend>
        <label class="opcion-inline"><input type="radio" name="sexo" value="F" required> Femenino</label>
        <label class="opcion-inline"><input type="radio" name="sexo" value="M"> Masculino</label>
      </fieldset>
      <button class="btn primario" type="submit">Comenzar</button>
    </form>`;
  raiz.querySelector('#f').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const edad = parseInt(fd.get('edad'), 10);
    const sexo = fd.get('sexo');
    if (desdeCaptura) {
      actual.respuestas = { ...actual.respuestas, edad, sexo };
      store.guardarSesion(actual);
    } else {
      store.nuevaSesion({ participante: String(fd.get('participante')).trim(), edad, sexo });
    }
    ir('#/m1/p/1');
  });
}

// ---------------------------------------------------------------------------
// Una pregunta por pantalla
// ---------------------------------------------------------------------------
export function vistaPregunta(raiz, n) {
  const s = store.sesion(store.actualId());
  if (!s) return ir('#/m1');
  const lista = itemsAplicables(s.respuestas);
  const i = Math.min(Math.max(1, n), lista.length) - 1;
  const it = lista[i];
  const valor = s.respuestas[it.id];
  const pct = Math.round((i / lista.length) * 100);

  raiz.innerHTML = `
    <div class="progreso" aria-label="Progreso"><div style="width:${pct}%"></div></div>
    <div class="meta-preg"><span>Pregunta ${i + 1} de ${lista.length}</span><span class="tag">${esc(it.id)} · ${esc(it.bloque)}</span></div>
    ${it.encabezado ? `<p class="encabezado">${esc(it.encabezado)}</p>` : ''}
    <h2 class="pregunta">${esc(it.texto)}</h2>
    <div class="opciones" role="radiogroup">
      ${it.opciones.map((o) => `
        <button class="opcion ${valor === o.codigo ? 'sel' : ''}" role="radio" aria-checked="${valor === o.codigo}" data-c="${o.codigo}">
          ${esc(o.etiqueta)}
        </button>`).join('')}
    </div>
    <div class="nav-preg">
      <button class="btn" id="atras" ${i === 0 ? 'disabled' : ''}>Atrás</button>
      <a class="btn" href="#/m1/revisar">Revisar</a>
      <button class="btn primario" id="sig" ${valor === undefined ? 'disabled' : ''}>Siguiente</button>
    </div>`;

  const siguiente = () => ir(i + 1 < lista.length ? `#/m1/p/${i + 2}` : '#/m1/revisar');
  raiz.querySelectorAll('.opcion').forEach((b) => b.addEventListener('click', () => {
    const c = Number(b.dataset.c);
    const ses = store.sesion(store.actualId());
    ses.respuestas[it.id] = c;
    ses.m1 = null; // cualquier cambio invalida un resultado previo
    store.guardarSesion(ses);
    raiz.querySelectorAll('.opcion').forEach((x) => x.classList.toggle('sel', x === b));
    setTimeout(siguiente, 160);
  }));
  raiz.querySelector('#atras').addEventListener('click', () => ir(`#/m1/p/${i}`));
  raiz.querySelector('#sig').addEventListener('click', siguiente);
}

// ---------------------------------------------------------------------------
// Revisión de respuestas antes de calcular
// ---------------------------------------------------------------------------
export function vistaRevisar(raiz) {
  const s = store.sesion(store.actualId());
  if (!s) return ir('#/m1');
  const lista = itemsAplicables(s.respuestas);
  const faltan = lista.filter((it) => s.respuestas[it.id] === undefined).length;
  raiz.innerHTML = `
    ${s.demo ? `<div class="solo-operador">Cuestionario de ejemplo · caso de prueba «${esc(s.demo.titulo)}»</div>` : ''}
    <h1>Revisar respuestas</h1>
    <p class="sub">${esc(s.participante)} · ${s.respuestas.edad} años · ${s.respuestas.sexo === 'F' ? 'Femenino' : 'Masculino'}</p>
    ${faltan ? `<div class="aviso">Faltan ${faltan} respuestas. Toque una fila para responderla.</div>` : ''}
    <ol class="revision">
      ${lista.map((it, k) => {
        const v = s.respuestas[it.id];
        return `<li class="${v === undefined ? 'falta' : ''}"><a href="#/m1/p/${k + 1}">
          <span class="rid">${it.id}</span><span class="rtx">${esc(it.texto)}</span>
          <span class="rv">${v === undefined ? 'Sin responder' : esc(etiquetaRespuesta(it.id, v))}</span></a></li>`;
      }).join('')}
    </ol>
    <div class="fila pie-acciones">
      <button class="btn primario" id="calc" ${faltan ? 'disabled' : ''}>Calcular resultado</button>
    </div>`;
  raiz.querySelector('#calc').addEventListener('click', () => {
    const ses = store.sesion(store.actualId());
    const res = interpretar(ses.respuestas);
    if (!res.completo) return;
    ses.m1 = { calculado: new Date().toISOString(), fuente: 'Tabla S4, O&N ON-26-496R1', ...res };
    store.guardarSesion(ses);
    ir(`#/m1/resultado/${encodeURIComponent(ses.id)}`);
  });
}

// ---------------------------------------------------------------------------
// Resultado para el operador
// ---------------------------------------------------------------------------
export function htmlResultado(res, { compacto = false } = {}) {
  const banderaClase = { sin_bandera: 'ok', no_concluyente: 'alerta', prioritaria: 'peligro' }[res.bandera.nivel];
  return `
    <div class="lectura ${res.lectura.tipo}">
      <div class="lectura-t">${esc(res.lectura.texto)}</div>
    </div>
    <div class="bandera ${banderaClase}">
      <b>Bandera de cautela central:</b> ${res.bandera.n} de ${res.bandera.max}. ${esc(res.bandera.texto)}
      ${res.bandera.activos.length ? `<ul>${res.bandera.activos.map((a) => `<li>${a.ref} · ${esc(a.texto)}</li>`).join('')}</ul>` : ''}
    </div>
    <table class="tabla-res">
      <thead><tr><th>Diagnóstico</th><th>Puntaje</th><th>Compatibilidad</th>${compacto ? '' : '<th>Ítems que más pesaron</th>'}</tr></thead>
      <tbody>
        ${[...res.scores].sort((a, b) => b.puntaje / b.max - a.puntaje / a.max).map((s) => `
          <tr>
            <td><b>${s.id}</b><br><small>${esc(s.nombre)}</small></td>
            <td class="num">${s.puntaje}<small>/${s.max}</small></td>
            <td><span class="pill ${s.nivel}">${NOMBRE_NIVEL[s.nivel]}</span></td>
            ${compacto ? '' : `<td class="aportes">${s.aportes.length
              ? s.aportes.map((a) => `<span>${a.ref.startsWith('Q') ? a.ref + ' ' : ''}${esc(a.texto)} <b>+${a.peso}</b></span>`).join('')
              : '<small>—</small>'}</td>`}
          </tr>`).join('')}
      </tbody>
    </table>
    ${compacto ? '' : `
    <h3>Sugerencia operativa</h3>
    ${res.sugerencias.length ? `<ul class="sug">${res.sugerencias.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p><small>Sin sugerencias específicas.</small></p>'}
    <p class="nota">Pesos y cortes: Supplementary Table S4 (O&amp;N, ON-26-496R1), idénticos al manual del score.
    El resultado es compatibilidad (baja / intermedia / alta), no una probabilidad calibrada.
    EM se lee como perfil audio-vestibular, no como diagnóstico.</p>`}`;
}

export function vistaResultado(raiz, id) {
  const s = store.sesion(id ?? store.actualId());
  if (!s) return ir('#/');
  if (!s.m1) return ir('#/m1/revisar');
  raiz.innerHTML = `
    <div class="solo-operador">Pantalla para el operador</div>
    <h1>Resultado del cuestionario</h1>
    <p class="sub">${esc(s.participante)} · ${s.respuestas.edad} años · ${new Date(s.m1.calculado).toLocaleString('es-CL')}</p>
    ${htmlResultado(s.m1)}
    <div class="fila pie-acciones">
      <button class="btn" id="exp">Exportar JSON</button>
      <a class="btn" href="#/m1/revisar">Ver respuestas</a>
      ${s.demo && !s.ocular
        ? `<a class="btn" href="#/recorrido">Recorrido</a><a class="btn primario" href="#/m2/auto">Siguiente: registro de los ojos</a>`
        : `<a class="btn primario" href="#/final/${encodeURIComponent(s.id)}">Pantalla final</a>`}
    </div>`;
  raiz.querySelector('#exp').addEventListener('click', () => store.descargarJSON(`${s.id}_cuestionario.json`, s));
}

// ---------------------------------------------------------------------------
// Casos de prueba (los mismos de las pruebas automáticas)
// ---------------------------------------------------------------------------
export function vistaCasos(raiz) {
  raiz.innerHTML = `
    <h1>Casos de prueba</h1>
    <p class="sub">Los ${CASOS.length} casos derivados del manual que verifican las pruebas automáticas (<code>npm test</code>).
    Cada uno muestra el resultado del motor junto al esperado calculado a mano.</p>
    <ul class="lista-casos">
      ${CASOS.map((c) => `<li><a href="#/casos/${c.id}"><b>${esc(c.titulo)}</b><br><small>${esc(c.descripcion)}</small></a></li>`).join('')}
    </ul>`;
}

export function vistaCaso(raiz, cid) {
  const c = CASOS.find((x) => x.id === cid);
  if (!c) return ir('#/casos');
  const res = interpretar(c.respuestas);
  const obtenido = Object.fromEntries(res.scores.map((s) => [s.id, s.puntaje]));
  const filas = Object.entries(c.esperado.puntajes).map(([k, v]) => {
    const ok = obtenido[k] === v;
    return `<tr class="${ok ? '' : 'falla'}"><td>${k}</td><td class="num">${v}</td><td class="num">${obtenido[k]}</td><td>${ok ? '✓' : '✗'}</td></tr>`;
  }).join('');
  const bOk = res.bandera.n === c.esperado.bandera.n;
  const todoOk = Object.entries(c.esperado.puntajes).every(([k, v]) => obtenido[k] === v) && bOk
    && res.lectura.tipo === c.esperado.lectura.tipo;
  const activas = Object.entries(c.respuestas)
    .filter(([k, v]) => /^Q\d\d$/.test(k) && v !== 0 && !(k === 'Q01' && v === 1) && !(k === 'Q02' && v === 1) && !(k === 'Q25' && v === 3) && !(k === 'Q26' && v === 3))
    .map(([k, v]) => `${k} = ${v} <small>(${esc(etiquetaRespuesta(k, v))})</small>`);
  raiz.innerHTML = `
    <div class="solo-operador">Caso de prueba · no es un participante</div>
    <h1>${esc(c.titulo)}</h1>
    <p class="sub">${esc(c.descripcion)}</p>
    <details class="tarjeta"><summary>Respuestas distintas de la base (edad ${c.respuestas.edad})</summary>
      <p>${activas.join(' · ') || '—'}</p>
      <small>Base: sí/no = No; Q01 = en crisis; Q02 = 3–12 meses; Q25 = 15–60 min; Q26 = &lt;1 crisis/mes; oídos = ninguno; modificadores = sin cambio.</small>
    </details>
    <div class="verif ${todoOk ? 'ok' : 'peligro'}">${todoOk ? 'El motor reproduce el cálculo manual.' : 'DISCREPANCIA con el cálculo manual.'}</div>
    <table class="tabla-res compacta"><thead><tr><th>Score</th><th>Esperado (a mano)</th><th>Motor</th><th></th></tr></thead>
      <tbody>${filas}<tr class="${bOk ? '' : 'falla'}"><td>Bandera</td><td class="num">${c.esperado.bandera.n}</td><td class="num">${res.bandera.n}</td><td>${bOk ? '✓' : '✗'}</td></tr></tbody></table>
    ${htmlResultado(res)}
    <div class="fila pie-acciones"><a class="btn" href="#/casos">Todos los casos</a></div>`;
}
