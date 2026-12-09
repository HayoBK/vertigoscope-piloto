// Prueba de flujo de M2 en Chrome headless con la cámara simulada de Chrome (patrón sin
// cara): autograbación completa (secuencia de prueba), ficha de la captura, análisis, modo
// operador, okn.html e importación con el JSON de okn.html. Toma capturas de pantalla.
// Uso: node scripts/e2e_m2.mjs [url-base] [carpeta-capturas]
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { abrirChrome, espera } from './cdp.mjs';

const BASE = process.argv[2] ?? 'http://localhost:8080';
const SALIDA = resolve(process.argv[3] ?? 'capturas_e2e');
mkdirSync(SALIDA, { recursive: true });
const DESCARGAS = mkdtempSync(join(tmpdir(), 'vs-desc-'));

const ch = await abrirChrome({
  puerto: 9335, ancho: 390, alto: 844, movil: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
let fallas = 0;
const ok = (c, txt) => { console.log(`  ${c ? '✔' : '✖'} ${txt}`); if (!c) fallas++; };
const cap = async (n, o) => { await ch.captura(join(SALIDA, n), o); console.log('  captura', n); };
try {
  await ch.cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DESCARGAS });
  await ch.navegar(`${BASE}/index.html#/`, 1200);
  await ch.evaluar(`(() => { localStorage.clear();
    localStorage.setItem('vs.pantalla.v1', JSON.stringify({ pxPorCm: 852 / 14.7, distCm: 30 }));
    localStorage.setItem('vs.captura.v1', JSON.stringify({ secuencia: 'prueba', equipo: 'Chrome headless (cámara simulada)' }));
    indexedDB.deleteDatabase('vertigoscope'); })()`);
  await ch.navegar(`${BASE}/index.html#/`, 1000);
  await cap('e2_01_inicio.png');

  // participante
  await ch.navegar(`${BASE}/index.html#/m2`, 800);
  await ch.evaluar(`(() => { const f = document.querySelector('#fp'); f.participante.value = 'DEMO02'; f.requestSubmit(); })()`);
  await espera(600);
  await cap('e2_02_m2_inicio.png', { completa: true });

  await ch.navegar(`${BASE}/index.html#/m2/pantalla`, 800);
  await cap('e2_03_medir_pantalla.png');

  // autograbación en horizontal (teléfono apaisado)
  await ch.dispositivo(844, 390, true);
  await ch.navegar(`${BASE}/index.html#/m2/auto`, 800);
  await cap('e2_04_autograbacion_config.png', { completa: true });
  await ch.evaluar(`document.querySelector('#f').requestSubmit()`);
  await ch.esperarQue(`!!document.querySelector('#sDist small') && document.querySelector('#sDist small').textContent !== '—'`, 60000, 500);
  await espera(1500);
  await ch.dispositivo(390, 844, true);
  await espera(500);
  await cap('e2_05_encuadre.png', { completa: true });
  const sem = await ch.evaluar(`document.querySelector('#sDist small').textContent`);
  ok(sem === 'No se ve la cara', `semáforo sin cara: «${sem}»`);
  await ch.dispositivo(844, 390, true);
  await ch.esperarQue(`!document.querySelector('#igual').hidden`, 20000, 500);
  // el formulario guardó su propia secuencia: la prueba usa la corta (~30 s)
  await ch.evaluar(`localStorage.setItem('vs.captura.v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('vs.captura.v1')), secuencia: 'prueba' }))`);
  await ch.evaluar(`document.querySelector('#igual').click()`);
  await espera(4500 + 1500); // pausa inicial + pausa
  await espera(200 + 2.5 * 1000 * 1.4); // segundo punto de calibración
  await cap('e2_06_estimulo_calibracion.png');
  await espera(10000);
  await cap('e2_07_estimulo_franjas.png');
  await ch.esperarQue(`location.hash.startsWith('#/m2/captura/')`, 90000, 1000);
  await espera(800);
  await ch.dispositivo(390, 844, true);
  await espera(400);
  await cap('e2_08_ficha_captura.png', { completa: true });
  const idCap = await ch.evaluar(`decodeURIComponent(location.hash.replace('#/m2/captura/', ''))`);
  const meta = await ch.evaluar(`import('/src/db.js').then((db) => db.leer('capturas', ${JSON.stringify(idCap)})).then((c) => ({ ...c.meta, bytes: c.video.size }))`);
  const bl = meta.protocolo.bloques;
  ok(bl.length === 2 && bl.every((b) => b.t0 > 0 && b.t1 > b.t0), `bloques con t0/t1 medidos: ${bl.map((b) => `${b.tipo} ${b.t0.toFixed(2)}–${b.t1.toFixed(2)} s`).join(', ')}`);
  ok(Math.abs(bl[0].t1 - bl[0].t0 - bl[0].dur) < 0.1, `duración medida de la calibración ${(bl[0].t1 - bl[0].t0).toFixed(3)} s (nominal ${bl[0].dur} s)`);
  ok(meta.bytes > 10000, `video guardado: ${(meta.bytes / 1e6).toFixed(2)} MB (${meta.camara.mime})`);
  ok(Number.isFinite(meta.camara.fpsMedidos), `cuadros/s medidos de la cámara: ${meta.camara.fpsMedidos?.toFixed(1)} (resolución ${meta.camara.ancho}×${meta.camara.alto})`);
  ok(meta.estimulo && meta.estimulo.hz > 20, `estímulo a ${meta.estimulo?.hz?.toFixed(0)} Hz, ${meta.estimulo?.saltos} saltos; velocidad lograda de las franjas ${bl[1].params.velLograda?.toFixed(2)} °/s (pedida ${bl[1].params.vel})`);

  // análisis (sin cara: nada analizable, pero sin errores)
  await ch.navegar(`${BASE}/index.html#/m3/${encodeURIComponent(idCap)}`, 1000);
  await ch.evaluar(`document.querySelector('#f').requestSubmit()`);
  await ch.esperarQue(`!!document.querySelector('#trazas') || !!document.querySelector('.aviso:not(:empty)')`, 300000, 1500);
  const nAn = await ch.evaluar(`document.querySelectorAll('#trazas .traza').length`);
  ok(nAn === 2, `análisis completo (${nAn} bloques; sin cara → no analizables)`);
  await cap('e2_09_analisis_sin_cara.png', { completa: true });

  // operador: grabación libre, detenida a mano a los 3 s
  await ch.navegar(`${BASE}/index.html#/m2/operador`, 1500);
  await ch.esperarQue(`document.querySelector('#sDist small')?.textContent !== '—'`, 30000, 500);
  await ch.evaluar(`document.querySelector('input[name=tipo][value=libre]').checked = true`);
  await cap('e2_10_operador.png', { completa: true });
  await ch.evaluar(`document.querySelector('#grabar').click()`);
  await espera(3000);
  await ch.evaluar(`document.querySelector('#grabar').click()`);
  await ch.esperarQue(`location.hash.startsWith('#/m2/captura/')`, 30000, 500);
  ok(true, 'captura del modo operador guardada');

  // okn.html: solo 10 °/s, sin calibración (~94 s)
  await ch.dispositivo(1280, 800, false);
  await ch.navegar(`${BASE}/estimulo/okn.html`, 800);
  await ch.evaluar(`(() => { const f = document.querySelector('#f'); f.ancho.value = '30.4'; f.dist.value = '57'; f.calib.checked = false;
    f.querySelectorAll('input[name=v]').forEach((i) => { i.checked = i.value === '10'; }); f.dispatchEvent(new Event('change')); })()`);
  await cap('e2_11_okn_html.png');
  await ch.evaluar(`document.querySelector('#f').requestSubmit()`);
  await espera(3500 + 10500 + 3000 + 6000);
  await cap('e2_12_okn_html_franjas.png');
  await ch.esperarQue(`document.querySelector('#fin').style.display === 'block'`, 150000, 2000);
  await ch.evaluar(`document.querySelector('#bajar').click()`);
  await espera(1500);
  const jsonOkn = readdirSync(DESCARGAS).find((n) => n.startsWith('okn_'));
  const okn = JSON.parse(readFileSync(join(DESCARGAS, jsonOkn), 'utf8'));
  ok(okn.bloques.length === 5 && okn.bloques.every((b) => b.t1 > b.t0), `okn.html: ${okn.bloques.length} bloques medidos, ${okn.estimulo.hz.toFixed(0)} Hz`);
  const vl = okn.bloques.filter((b) => b.tipo === 'okn').map((b) => b.params.velLograda);
  ok(vl.every((v) => Math.abs(v - 10) < 0.05), `okn.html: velocidad lograda ${vl.map((v) => v.toFixed(3)).join(', ')} °/s`);

  // importar: el video de la autograbación con el JSON de okn.html
  await ch.dispositivo(390, 844, true);
  await ch.navegar(`${BASE}/index.html#/m2/captura/${encodeURIComponent(idCap)}`, 1000);
  await ch.evaluar(`document.querySelector('#dv').click()`);
  await espera(2000);
  const vid = readdirSync(DESCARGAS).find((n) => n.startsWith('DEMO02_auto'));
  await ch.navegar(`${BASE}/index.html#/m2/importar`, 800);
  const { root } = await ch.cdp('DOM.getDocument');
  for (const [sel, archivo] of [['input[name=video]', join(DESCARGAS, vid)], ['input[name=json]', join(DESCARGAS, jsonOkn)]]) {
    const { nodeId } = await ch.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
    await ch.cdp('DOM.setFileInputFiles', { nodeId, files: [archivo] });
  }
  await cap('e2_13_importar.png', { completa: true });
  await ch.evaluar(`document.querySelector('#f').requestSubmit()`);
  await ch.esperarQue(`location.hash.startsWith('#/m2/captura/')`, 30000, 500);
  const prot = await ch.evaluar(`import('/src/db.js').then((db) => db.leer('capturas', decodeURIComponent(location.hash.replace('#/m2/captura/', '')))).then((c) => c.meta.protocolo)`);
  ok(prot.origen === 'okn.html' && prot.bloques.length === 5, `importado con protocolo de okn.html (${prot.bloques.length} bloques)`);

  await ch.navegar(`${BASE}/index.html#/m2`, 1200);
  await cap('e2_14_lista_capturas.png', { completa: true });

  const errs = ch.errores.filter((e) => !/XNNPACK delegate/.test(e));
  if (errs.length) { console.log('Errores de consola:\n' + errs.join('\n')); fallas++; }
} catch (e) {
  console.error('FALLA:', e.message);
  console.error(ch.consola.slice(-15).join('\n'));
  fallas++;
} finally {
  await ch.cerrar();
}
console.log(fallas ? `\n${fallas} chequeo(s) fallaron.` : '\nOK: flujo de M2 completo sin errores.');
process.exitCode = fallas ? 1 : 0;
