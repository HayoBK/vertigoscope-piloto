// Recorrido de demostración de punta a punta en Chrome headless con la cámara simulada
// (patrón sin cara): cuestionario de ejemplo → autograbación corta → análisis → pantalla final.
// Uso: node scripts/e2e_recorrido.mjs [url-base] [carpeta-capturas]
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { abrirChrome, espera } from './cdp.mjs';

const BASE = process.argv[2] ?? 'http://localhost:8080';
const SALIDA = resolve(process.argv[3] ?? 'capturas_e2e');
mkdirSync(SALIDA, { recursive: true });

const ch = await abrirChrome({
  puerto: 9337, ancho: 390, alto: 844, movil: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
let fallas = 0;
const ok = (c, txt) => { console.log(`  ${c ? '✔' : '✖'} ${txt}`); if (!c) fallas++; };
const cap = async (n, o) => { await ch.captura(join(SALIDA, n), o); console.log('  captura', n); };
const texto = () => ch.evaluar('document.querySelector("#vista").innerText');
try {
  await ch.navegar(`${BASE}/index.html#/`, 1200);
  await ch.evaluar(`(() => { localStorage.clear();
    localStorage.setItem('vs.pantalla.v1', JSON.stringify({ pxPorCm: 852 / 14.7, distCm: 30 }));
    indexedDB.deleteDatabase('vertigoscope'); })()`);
  await ch.navegar(`${BASE}/index.html#/`, 1000);
  ok((await texto()).includes('Recorrido de demostración'), 'inicio: tarjeta del recorrido');

  await ch.navegar(`${BASE}/index.html#/recorrido`, 800);
  await cap('r01_recorrido.png', { completa: true });
  await ch.evaluar(`document.querySelector('#nueva').click()`);
  await espera(600);
  ok((await ch.evaluar('location.hash')) === '#/m1/revisar', 'Empezar → revisar respuestas');
  ok(await ch.evaluar(`!document.querySelector('#calc').disabled`), 'cuestionario de ejemplo completo');
  await cap('r02_revisar.png');
  await ch.evaluar(`document.querySelector('#calc').click()`);
  await espera(600);
  const t2 = await texto();
  ok(t2.includes('Resultado del cuestionario') && t2.includes('Siguiente: registro de los ojos'), 'resultado del cuestionario con «Siguiente»');
  await cap('r03_resultado_m1.png', { completa: true });

  await ch.dispositivo(844, 390, true);
  await ch.evaluar(`[...document.querySelectorAll('a')].find((a) => a.textContent.includes('Siguiente')).click()`);
  await espera(800);
  ok((await texto()).includes('Recorrido de demostración (~'), 'autograbación con la secuencia de demostración');
  await cap('r04_auto.png', { completa: true });
  await ch.evaluar(`document.querySelector('#f').requestSubmit()`);
  await ch.esperarQue(`!!document.querySelector('#igual') && !document.querySelector('#igual').hidden`, 60000, 500);
  await ch.evaluar(`document.querySelector('#igual').click()`);
  await espera(25000);
  await cap('r05_franjas.png');
  await ch.esperarQue(`location.hash.startsWith('#/m2/captura/')`, 90000, 1000);
  const idCap = await ch.evaluar(`decodeURIComponent(location.hash.replace('#/m2/captura/', ''))`);
  const meta = await ch.evaluar(`import('/src/db.js').then((db) => db.leer('capturas', ${JSON.stringify(idCap)})).then((c) => c.meta)`);
  const bl = meta.protocolo.bloques;
  ok(bl.length === 3 && bl[0].tipo === 'calibracion' && bl.slice(1).every((b) => b.tipo === 'okn' && b.params.vel === 20), `bloques: ${bl.map((b) => `${b.tipo} ${b.params.dir ?? ''}`).join(', ')}; duración ${meta.duracion?.toFixed(1)} s`);

  await ch.dispositivo(390, 844, true);
  await ch.navegar(`${BASE}/index.html#/m3/${encodeURIComponent(idCap)}`, 1000);
  await ch.evaluar(`document.querySelector('#f').requestSubmit()`);
  await ch.esperarQue(`!!document.querySelector('#trazas') || !!document.querySelector('.aviso:not(:empty)')`, 300000, 1500);
  ok((await ch.evaluar(`document.querySelectorAll('#trazas .traza').length`)) === 3, 'análisis completo (sin cara → no analizable, sin errores)');
  await ch.evaluar(`[...document.querySelectorAll('a')].find((a) => a.textContent === 'Pantalla final').click()`);
  await espera(800);
  const tf = await texto();
  ok(/recorrido de demostración · cuestionario de ejemplo/i.test(tf) && !tf.includes('Cuestionario no completado') && !tf.includes('Sin captura analizada'), 'pantalla final con los dos resultados');
  await cap('r06_final.png', { completa: true });

  await ch.navegar(`${BASE}/index.html#/recorrido`, 800);
  ok((await ch.evaluar(`document.querySelectorAll('.pill.alta').length`)) === 3, 'recorrido: los tres pasos en «Listo»');
} catch (e) {
  console.error(e); fallas++;
} finally {
  await ch.cerrar();
}
console.log(fallas ? `${fallas} falla(s)` : 'Recorrido OK');
process.exit(fallas ? 1 : 0);
