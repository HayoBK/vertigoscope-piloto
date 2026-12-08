// Prueba de punta a punta en Chrome headless + capturas de pantalla.
// Uso: node scripts/capturas.mjs <url-base> <carpeta-salida>
//   ej.: node scripts/capturas.mjs http://localhost:8080 ./capturas
// Responde el cuestionario completo tocando los botones reales (caso «Coexistencia
// MV + VPPB», mujer de 40 años, Q39 = más mareo), verifica que la pantalla de resultado
// muestre lo esperado y falla si hay errores de JavaScript en la consola.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CASOS } from '../src/m1/casos.js';

const BASE = process.argv[2] ?? 'http://localhost:8080';
const SALIDA = resolve(process.argv[3] ?? 'capturas');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PUERTO = 9333;
mkdirSync(SALIDA, { recursive: true });

const perfil = mkdtempSync(join(tmpdir(), 'vs-chrome-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${PUERTO}`, `--user-data-dir=${perfil}`, 'about:blank',
], { stdio: 'ignore' });

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let ws; let idMsg = 0; const pendientes = new Map(); const errores = [];

async function conectar() {
  for (let k = 0; k < 50; k++) {
    try {
      const lista = await (await fetch(`http://127.0.0.1:${PUERTO}/json/list`)).json();
      const pag = lista.find((t) => t.type === 'page');
      if (pag) return pag.webSocketDebuggerUrl;
    } catch { /* aún no */ }
    await espera(200);
  }
  throw new Error('Chrome no respondió');
}

function cdp(method, params = {}) {
  const id = ++idMsg;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res, rej) => pendientes.set(id, { res, rej }));
}

async function evaluar(expr) {
  const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`Error al evaluar: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
  return r.result.value;
}

async function ir(hash) {
  await evaluar(`location.hash = ${JSON.stringify(hash)}`);
  await espera(250);
}

async function captura(nombre, { completa = false } = {}) {
  let params = { format: 'png' };
  if (completa) {
    // En página completa la leyenda fija taparía contenido: se pone al final.
    await evaluar(`document.querySelector('.leyenda').style.position = 'static'`);
    const m = await cdp('Page.getLayoutMetrics');
    const { width, height } = m.cssContentSize;
    params = { ...params, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } };
  }
  const { data } = await cdp('Page.captureScreenshot', params);
  if (completa) await evaluar(`document.querySelector('.leyenda').style.position = ''`);
  writeFileSync(join(SALIDA, nombre), Buffer.from(data, 'base64'));
  console.log('  captura', nombre);
}

async function dispositivo(ancho, alto, movil) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: 2, mobile: movil });
}

try {
  ws = new WebSocket(await conectar());
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pendientes.has(m.id)) {
      const p = pendientes.get(m.id); pendientes.delete(m.id);
      m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      errores.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errores.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    }
  });
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await dispositivo(390, 844, true);

  await cdp('Page.navigate', { url: `${BASE}/index.html#/` });
  await espera(800);
  await evaluar('localStorage.clear()');
  await cdp('Page.reload');
  await espera(800);
  await captura('01_inicio.png');

  // Datos iniciales
  await ir('#/m1');
  await evaluar(`(() => {
    const f = document.querySelector('#f');
    f.participante.value = 'DEMO01'; f.edad.value = '40';
    f.querySelector('input[name=sexo][value=F]').checked = true;
  })()`);
  await captura('02_datos_iniciales.png');
  await evaluar(`document.querySelector('#f').requestSubmit()`);
  await espera(300);

  // Responder todas las preguntas tocando los botones
  const caso = CASOS.find((c) => c.id === 'mv_vppb');
  const resp = { ...caso.respuestas, sexo: 'F', Q39: 2 };
  for (let n = 1; n <= 45; n++) {
    const h = await evaluar('location.hash');
    if (!h.startsWith('#/m1/p/')) break;
    const id = await evaluar(`document.querySelector('.tag').textContent.split(' ')[0]`);
    if (id === 'Q01') await captura('03_pregunta_Q01.png');
    if (id === 'Q25') await captura('04_pregunta_Q25.png');
    const ok = await evaluar(`(() => { const b = document.querySelector('.opcion[data-c="${resp[id]}"]'); if (!b) return false; b.click(); return true; })()`);
    if (!ok) throw new Error(`No hay opción ${resp[id]} para ${id}`);
    await espera(320);
  }
  if ((await evaluar('location.hash')) !== '#/m1/revisar') throw new Error('No llegó a la revisión');
  await captura('05_revision.png');

  await evaluar(`document.querySelector('#calc').click()`);
  await espera(400);
  const lectura = await evaluar(`document.querySelector('.lectura-t')?.textContent`);
  console.log('  lectura en pantalla:', lectura);
  const esperado = 'Considerar coexistencia diagnóstica: MV + VPPB.';
  if (lectura !== esperado) throw new Error(`Resultado inesperado: «${lectura}» (esperado «${esperado}»)`);
  const pills = await evaluar(`[...document.querySelectorAll('.tabla-res tbody tr')].map(tr => tr.cells[0].querySelector('b').textContent + ':' + tr.cells[1].textContent.split('/')[0])`);
  console.log('  puntajes en pantalla:', pills.join(' '));
  await captura('06_resultado_operador.png', { completa: true });

  const hashRes = await evaluar('location.hash');
  await ir(hashRes.replace('#/m1/resultado/', '#/final/'));
  await captura('07_pantalla_final.png', { completa: true });

  await ir('#/casos/vppb');
  await captura('08_caso_prueba_VPPB.png', { completa: true });

  await ir('#/sesiones');
  await captura('09_sesiones.png');

  // Escritorio
  await dispositivo(1280, 900, false);
  await ir(hashRes);
  await captura('10_resultado_escritorio.png', { completa: true });
  await ir(hashRes.replace('#/m1/resultado/', '#/final/'));
  await captura('11_pantalla_final_escritorio.png', { completa: true });

  // PWA: service worker activo
  const sw = await evaluar(`navigator.serviceWorker.getRegistration().then(r => !!(r && (r.active || r.installing || r.waiting)))`);
  console.log('  service worker registrado:', sw);

  if (errores.length) throw new Error(`Errores de consola:\n${errores.join('\n')}`);
  console.log('OK: flujo completo sin errores de consola.');
} catch (e) {
  console.error('FALLA:', e.message);
  if (errores.length) console.error(errores.join('\n'));
  process.exitCode = 1;
} finally {
  ws?.close();
  chrome.kill();
  await espera(300);
  rmSync(perfil, { recursive: true, force: true });
}
