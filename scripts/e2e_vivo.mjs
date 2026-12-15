// Prueba de la superposición «En vivo». Dos modos:
//   node scripts/e2e_vivo.mjs sintetico <video.y4m> [carpeta]   cámara simulada con un video sintético
//   node scripts/e2e_vivo.mjs camara [carpeta]                   cámara real del equipo (permiso automático)
// Con la cámara real NO se guardan capturas (pueden mostrar a una persona): solo se informa.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { abrirChrome, espera } from './cdp.mjs';

const BASE = process.env.BASE ?? 'http://localhost:8080';
const modo = process.argv[2];
const y4m = modo === 'sintetico' ? resolve(process.argv[3]) : null;
const SALIDA = modo === 'sintetico' ? (process.argv[4] ? resolve(process.argv[4]) : null) : null;
if (SALIDA) mkdirSync(SALIDA, { recursive: true });
const args = ['--use-fake-ui-for-media-stream'];
if (y4m) args.push('--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${y4m}`);

const ch = await abrirChrome({ ancho: 1100, alto: 1000, puerto: 9337, args });
let fallas = 0;
const chk = (ok, txt) => { console.log(`  ${ok ? '✔' : '✖'} ${txt}`); if (!ok) fallas++; };
try {
  await ch.navegar(`${BASE}/index.html#/demo/vivo`, 1500);
  if (y4m) await ch.evaluar(`document.querySelector('[name=banda]').value = 'Video sintético de prueba · franjas a 10 °/s · cámara simulada'`);
  await ch.evaluar(`document.querySelector('#f').requestSubmit()`);
  await ch.esperarQue('!!window.__demoVivo || !!document.querySelector(".aviso")', 60000, 300);
  const aviso = await ch.evaluar(`document.querySelector('.aviso')?.textContent ?? null`);
  if (aviso) throw new Error(aviso);
  const muestras = [];
  for (let k = 0; k < 12; k++) {
    await espera(1000);
    muestras.push(await ch.evaluar(`document.querySelector('#estado').textContent`));
    if (SALIDA && (k === 6 || k === 9 || k === 11)) {
      await ch.evaluar(`window.scrollTo(0, document.querySelector('#lienzo').getBoundingClientRect().top + window.scrollY - 10)`);
      const png = await ch.evaluar(`document.querySelector('#lienzo').toDataURL('image/png')`);
      const { writeFileSync } = await import('node:fs');
      writeFileSync(`${SALIDA}/vivo_${k}.png`, Buffer.from(png.split(',')[1], 'base64'));
    }
  }
  console.log(muestras.slice(-4).map((m) => `  ${m}`).join('\n'));
  const fps = Number((muestras[muestras.length - 1].match(/^(\d+) cuadros/) ?? [])[1]);
  chk(fps >= 10, `${fps} cuadros/s en vivo`);
  const sinCara = muestras.slice(-5).filter((m) => /sin cara/.test(m)).length;
  chk(sinCara < 5, sinCara ? `cara detectada en parte de las muestras (${5 - sinCara}/5)` : 'cara detectada');
  const lectura = await ch.evaluar(`(() => { const c = document.querySelector('#lienzo'); return { w: c.width, h: c.height }; })()`);
  chk(lectura.w === 1280 && lectura.h === 720, 'lienzo 1280×720');
  if (SALIDA) {
    await ch.captura(`${SALIDA}/pantalla_vivo.png`);
    console.log(`  capturas en ${SALIDA}`);
  }
  await ch.evaluar(`document.querySelector('#detener').click()`);
  const errs = ch.errores.filter((e) => !/Face Landmarker con GPU falló|XNNPACK delegate/.test(e));
  if (errs.length) { console.log('Errores de consola:\n' + errs.join('\n')); fallas++; }
} catch (e) {
  console.error('FALLA:', e.message);
  console.error(ch.consola.slice(-10).join('\n'));
  fallas++;
} finally {
  await ch.cerrar();
}
console.log(fallas ? `\n${fallas} chequeo(s) fallaron.` : '\nOK: superposición en vivo.');
process.exit(fallas ? 1 : 0);
