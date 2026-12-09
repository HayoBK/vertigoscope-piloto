// Cliente mínimo del protocolo de depuración de Chrome (sin dependencias) para pruebas en headless.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const espera = (ms) => new Promise((r) => setTimeout(r, ms));

export async function abrirChrome({ puerto = 9334, args = [], ancho = 1280, alto = 900, movil = false } = {}) {
  const chromePath = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const perfil = mkdtempSync(join(tmpdir(), 'vs-cdp-'));
  const proc = spawn(chromePath, [
    '--headless=new', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required', `--remote-debugging-port=${puerto}`, `--user-data-dir=${perfil}`,
    ...args, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const logChrome = [];
  proc.stderr.on('data', (d) => { logChrome.push(String(d)); if (logChrome.length > 50) logChrome.shift(); });
  let wsUrl = null;
  for (let k = 0; k < 60 && !wsUrl; k++) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      wsUrl = l.find((t) => t.type === 'page')?.webSocketDebuggerUrl;
    } catch { /* aún no */ }
    if (!wsUrl) await espera(200);
  }
  if (!wsUrl) throw new Error('Chrome no respondió');
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pend = new Map();
  const errores = [];
  const consola = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) {
      const p = pend.get(m.id); pend.delete(m.id);
      m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      errores.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    } else if (m.method === 'Runtime.consoleAPICalled') {
      const txt = m.params.args.map((a) => a.value ?? a.description).join(' ');
      consola.push(`[${m.params.type}] ${txt}`);
      if (m.params.type === 'error') errores.push(txt);
    }
  });
  let cerrado = false;
  ws.addEventListener('close', () => {
    cerrado = true;
    for (const p of pend.values()) p.rej(new Error('Chrome cerró la conexión'));
    pend.clear();
  });
  proc.on('exit', (c, sig) => consola.push(`[chrome] salió (${c ?? sig})`));
  const cdp = (method, params = {}) => {
    if (cerrado) return Promise.reject(new Error('Chrome cerró la conexión'));
    const i = ++id;
    ws.send(JSON.stringify({ id: i, method, params }));
    return new Promise((res, rej) => pend.set(i, { res, rej }));
  };
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: 2, mobile: movil });
  const evaluar = async (expr, timeout = 600000) => {
    const r = await Promise.race([
      cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }),
      espera(timeout).then(() => { throw new Error(`Tiempo agotado evaluando: ${expr.slice(0, 80)}`); }),
    ]);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const captura = async (ruta, { completa = false } = {}) => {
    let params = { format: 'png' };
    if (completa) {
      await evaluar(`document.querySelector('.leyenda') && (document.querySelector('.leyenda').style.position = 'static')`);
      const m = await cdp('Page.getLayoutMetrics');
      params = { ...params, captureBeyondViewport: true, clip: { x: 0, y: 0, width: m.cssContentSize.width, height: m.cssContentSize.height, scale: 1 } };
    }
    const { data } = await cdp('Page.captureScreenshot', params);
    if (completa) await evaluar(`document.querySelector('.leyenda') && (document.querySelector('.leyenda').style.position = '')`);
    writeFileSync(ruta, Buffer.from(data, 'base64'));
  };
  const navegar = async (url, ms = 800) => { await cdp('Page.navigate', { url }); await espera(ms); };
  const esperarQue = async (expr, timeout = 600000, cada = 1000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (await evaluar(expr)) return true;
      await espera(cada);
    }
    throw new Error(`Tiempo agotado esperando: ${expr}`);
  };
  const cerrar = async () => {
    try { await Promise.race([cdp('Browser.close'), espera(2000)]); } catch { /* ya cerrado */ }
    ws.close(); proc.kill('SIGKILL'); proc.stderr.destroy(); proc.unref();
    await espera(300); rmSync(perfil, { recursive: true, force: true });
  };
  return { logChrome, cdp, evaluar, captura, navegar, esperarQue, cerrar, errores, consola, dispositivo: (w, h, mov) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: mov }) };
}
