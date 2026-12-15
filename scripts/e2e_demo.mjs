// Prueba de punta a punta del modo demostración con el video sintético: genera el video,
// lo analiza en la app, marca tres cuadros, exporta el video anotado y verifica el MP4 con
// ffprobe (1920×1080, H.264, un cuadro por cada cuadro analizado del tramo). Uso:
//   node scripts/e2e_demo.mjs [url-base] [carpeta-salida]
// La carpeta de salida recibe el MP4, los PNG, el CSV y capturas de pantalla. Son del video
// sintético; no subir a git.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { abrirChrome } from './cdp.mjs';

const BASE = process.argv[2] ?? 'http://localhost:8080';
const SALIDA = resolve(process.argv[3] ?? 'datos/e2e_demo');
mkdirSync(SALIDA, { recursive: true });
const FOTO = resolve('pruebas/fixtures/portrait.jpg');
if (!existsSync(FOTO)) {
  mkdirSync('pruebas/fixtures', { recursive: true });
  const r = await fetch('https://storage.googleapis.com/mediapipe-assets/portrait.jpg');
  writeFileSync(FOTO, Buffer.from(await r.arrayBuffer()));
}

const ch = await abrirChrome({ ancho: 1100, alto: 1400, puerto: 9336 });
let fallas = 0;
const chk = (ok, txt) => { console.log(`  ${ok ? '✔' : '✖'} ${txt}`); if (!ok) fallas++; };
let id = null;
try {
  await ch.navegar(`${BASE}/pruebas/video_sintetico.html`, 1500);
  await ch.esperarQue('window.listo === true', 30000, 300);
  console.log('Generando video sintético 1080p (tiempo real)…');
  const gen = await ch.evaluar(`generar({ gOkn: 0.6, cabeza: true, alto: 1080, bitrate: 10_000_000,
    opciones: { calibracion: true, seguimiento: { vels: [], ejes: [] }, okn: { vels: [10], dirs: ['der', 'izq'] }, fijacion: true, excentrica: false } })`);
  id = gen.id;
  console.log(`  ${gen.id}: ${(gen.bytes / 1e6).toFixed(1)} MB, ${gen.duracion.toFixed(0)} s`);

  await ch.navegar(`${BASE}/index.html#/m3/${id}`, 1500);
  await ch.evaluar(`document.querySelector('#f').requestSubmit()`);
  await ch.esperarQue(`!!document.querySelector('#trazas') || !!document.querySelector('.aviso')`, 900000, 2000);
  const err = await ch.evaluar(`document.querySelector('#trazas') ? null : document.querySelector('.aviso')?.textContent`);
  if (err) throw new Error(err);
  console.log('  análisis listo');

  await ch.navegar(`${BASE}/index.html#/demo/exportar/${id}`, 2000);
  await ch.esperarQue('!!window.__demoExportar', 30000, 300);
  // tramo: el bloque optocinético a la derecha (seleccionado por omisión); marcas
  const plan = await ch.evaluar(`import('/src/db.js').then(async (db) => {
    const a = await db.leer('analisis', ${JSON.stringify(id)});
    const R = a.resultado; const c = R.cuadros; const E = window.__demoExportar;
    const ta = Number(E.f.ta.value); const tb = Number(E.f.tb.value);
    const enT = c.t.filter((t) => t >= ta && t <= tb);
    const fz = E.fases.filter((q) => q.t > ta + 3.2 && q.t < tb - 0.5);
    const fRap = c.t.find((t) => t > fz[1].t + 0.02);
    const fLenta = c.t.filter((t) => t < fz[1].t - 0.2).pop();
    const fij = R.bloques.find((b) => b.tipo === 'fijacion');
    return { ta, tb, n: enT.length, fps: R.fpsVideo, fRap, fLenta, fases: fz.length, fij: fij ? [fij.ta, fij.tb] : null, banda: E.f.banda.value };
  })`);
  console.log(`  tramo ${plan.ta}–${plan.tb} s · ${plan.n} cuadros · banda «${plan.banda}»`);
  await ch.evaluar(`(async () => {
    const E = window.__demoExportar;
    E.ir(${plan.fLenta}); await new Promise((r) => setTimeout(r, 2500));
  })()`);
  await ch.captura(`${SALIDA}/pantalla_exportar.png`, { completa: true });
  // Las tres marcas: el tramo se amplía hacia atrás para incluir 2 s de fijación previa
  const ta2 = Math.max(0, plan.ta - 3);
  const marcas = [{ t: null, etiqueta: 'fijacion' }, { t: plan.fLenta, etiqueta: 'fase_lenta' }, { t: plan.fRap, etiqueta: 'fase_rapida' }];
  const tFijacion = await ch.evaluar(`import('/src/db.js').then(async (db) => { const a = await db.leer('analisis', ${JSON.stringify(id)}); const c = a.resultado.cuadros; return c.t.filter((t) => t >= ${ta2 + 0.6} && t <= ${plan.ta - 0.4}).filter((t, i, arr) => i === Math.floor(arr.length / 2))[0]; })`);
  marcas[0].t = tFijacion;
  await ch.evaluar(`(() => { const E = window.__demoExportar; E.f.ta.value = ${ta2.toFixed(2)}; E.marcas.splice(0, 9, ...${JSON.stringify(marcas)}); return true; })()`);
  console.log(`  marcas: ${marcas.map((m) => `${m.etiqueta} ${m.t.toFixed(3)}`).join(' · ')}`);

  console.log('Exportando…');
  const t0 = Date.now();
  const out = await ch.evaluar(`(async () => {
    const o = await window.__demoExportar.exportar();
    if (!o) return { error: document.querySelector('#salida').textContent };
    const b64 = async (blob) => { const buf = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); };
    return { informe: o.informe, csv: o.csv, mp4: await b64(o.mp4), pngs: await Promise.all(o.pngs.map(async (p) => ({ etiqueta: p.etiqueta, t: p.t, b64: p.blob ? await b64(p.blob) : null }))) };
  })()`, 1800000);
  if (out.error) throw new Error(out.error);
  const i = out.informe;
  console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)} s · ${i.enMp4}/${i.cuadrosTramo} cuadros · recuperados ${i.recuperados} · perdidos ${i.perdidos} · extra ${i.extra} · ${i.codec}`);
  await ch.captura(`${SALIDA}/pantalla_exportado.png`, { completa: false });
  const mp4 = `${SALIDA}/anotado.mp4`;
  writeFileSync(mp4, Buffer.from(out.mp4, 'base64'));
  writeFileSync(`${SALIDA}/tramo.csv`, out.csv);
  out.pngs.forEach((p, k) => p.b64 && writeFileSync(`${SALIDA}/cuadro${k + 1}_${p.etiqueta}.png`, Buffer.from(p.b64, 'base64')));

  chk(i.perdidos === 0, `sin cuadros perdidos (${i.perdidos})`);
  chk(i.enMp4 === i.codificados && i.codificados >= i.cuadrosTramo, `MP4 con ${i.enMp4} cuadros (tramo: ${i.cuadrosTramo})`);
  chk(out.pngs.filter((p) => p.b64).length === 3, 'tres PNG');
  const filasCsv = out.csv.split('\n').length - 1;
  chk(filasCsv === i.cuadrosTramo, `CSV con ${filasCsv} filas`);
  const marcasCsv = out.csv.split('\n').slice(1).map((l) => l.split(',').pop()).filter(Boolean);
  chk(marcasCsv.join() === 'fijacion,fase_lenta,fase_rapida', `marcas en el CSV: ${marcasCsv.join(', ')}`);
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height,nb_read_frames,avg_frame_rate,duration', '-of', 'json', mp4]).toString()).streams[0];
  chk(probe.codec_name === 'h264' && probe.width === 1920 && probe.height === 1080, `ffprobe: ${probe.codec_name} ${probe.width}×${probe.height} · ${probe.avg_frame_rate} · ${probe.duration} s`);
  chk(Number(probe.nb_read_frames) === i.enMp4, `ffprobe decodifica ${probe.nb_read_frames} cuadros (esperados ${i.enMp4})`);
  // cuadros del MP4 para revisar a ojo
  for (const [k, ts] of [[1, 1.0], [2, (plan.fRap - ta2)]]) execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(ts), '-i', mp4, '-frames:v', '1', `${SALIDA}/mp4_cuadro_${k}.png`]);
  const errs = ch.errores.filter((e) => !/Face Landmarker con GPU falló|XNNPACK delegate/.test(e));
  if (errs.length) { console.log('Errores de consola:\n' + errs.join('\n')); fallas++; }
} catch (e) {
  console.error('FALLA:', e.message);
  console.error(ch.consola.slice(-15).join('\n'));
  fallas++;
} finally {
  if (id) await ch.evaluar(`import('/src/db.js').then(async (db) => { await db.borrar('capturas', ${JSON.stringify(id)}); await db.borrar('analisis', ${JSON.stringify(id)}); })`).catch(() => {});
  await ch.cerrar();
}
console.log(fallas ? `\n${fallas} chequeo(s) fallaron.` : `\nOK: video anotado exportado sin perder cuadros. Archivos en ${SALIDA}`);
process.exit(fallas ? 1 : 0); // sin esperar los temporizadores de evaluar()
