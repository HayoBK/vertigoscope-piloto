// Prueba de punta a punta de M3 con MediaPipe real: genera un video sintético de una cara
// con movimiento ocular conocido (pruebas/video_sintetico.html), lo analiza en la app y
// compara los resultados con la verdad. Uso:
//   node scripts/e2e_m3.mjs [url-base] [carpeta-capturas]
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { abrirChrome } from './cdp.mjs';
import { capturaSimulada } from '../tests/sinteticos.js';
import { analizarCaptura } from '../src/m3/analisis.js';

const BASE = process.argv[2] ?? 'http://localhost:8080';
const SALIDA = process.argv[3] ? resolve(process.argv[3]) : null;
const FOTO = resolve('pruebas/fixtures/portrait.jpg');
if (!existsSync(FOTO)) {
  mkdirSync('pruebas/fixtures', { recursive: true });
  const r = await fetch('https://storage.googleapis.com/mediapipe-assets/portrait.jpg');
  writeFileSync(FOTO, Buffer.from(await r.arrayBuffer()));
}
if (SALIDA) mkdirSync(SALIDA, { recursive: true });

const G_OKN = 0.6; const G_SEG = 0.9;
const ch = await abrirChrome({ ancho: 1280, alto: 900 });
let fallas = 0;
try {
  await ch.navegar(`${BASE}/pruebas/video_sintetico.html`, 1500);
  await ch.esperarQue('window.listo === true', 30000, 300);
  console.log('Generando video sintético (tiempo real)…');
  const ALTO = Number(process.env.ALTO ?? 1080);
  const gen = await ch.evaluar(`generar({ gOkn: ${G_OKN}, gSeg: ${G_SEG}, cabeza: true, alto: ${ALTO}, bitrate: ${ALTO >= 1000 ? 10_000_000 : 12_000_000} })`);
  console.log(`  ${ALTO}p · ${gen.id}: ${(gen.bytes / 1e6).toFixed(1)} MB, ${gen.duracion.toFixed(0)} s, iris ${gen.irisPx.toFixed(1)} px, ${gen.bloques} bloques`);

  await ch.navegar(`${BASE}/index.html#/m3/${gen.id}`, 1500);
  await ch.evaluar(`document.querySelector('#f').requestSubmit()`);
  const t0 = Date.now();
  await ch.esperarQue(`!!document.querySelector('#trazas') || !!document.querySelector('.aviso')`, 900000, 2000);
  console.log(`  análisis: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  const err = await ch.evaluar(`document.querySelector('#trazas') ? null : document.querySelector('.aviso')?.textContent`);
  if (err) throw new Error(err);

  const r = await ch.evaluar(`import('/src/db.js').then(async (db) => {
    const a = await db.leer('analisis', ${JSON.stringify(gen.id)});
    const R = a.resultado;
    const c = await db.leer('capturas', ${JSON.stringify(gen.id)});
    return { bloquesProt: c.meta.protocolo.bloques,
      proceso: a.proceso, fps: R.fpsVideo, validos: R.validosGlobal, alineacion: R.alineacion,
      calibracion: { metodo: R.calibracion.metodo, rms: R.calibracion.rms }, avisos: R.avisos,
      bloques: R.bloques.map((b) => ({ etiqueta: b.etiqueta, tipo: b.tipo, vel: b.params?.vel, calidad: b.calidad, analizable: b.analizable,
        spvEstimulo: b.spvEstimulo, acierto: b.acierto, dir: b.dirFaseRapida, esperada: b.dirEsperada, ganancia: b.ganancia,
        errorRms: b.errorRms, nistagmo: b.nistagmo, spvX: b.spvX, spvY: b.spvY })),
    };
  })`);
  const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '—');
  console.log(`  video ${f(r.fps, 1)} cuadros/s · válidos ${f(r.validos * 100, 0)} % · ${r.proceso.delegado} · ${f(r.proceso.msPorCuadro, 0)} ms/cuadro · saltados ${r.proceso.perdidosEnAnalisis} · iris refinado ${r.proceso.refinados}/${r.proceso.cuadros}`);
  console.log(`  sincronía: ${r.alineacion.metodo} · desfase ${f(r.alineacion.desfase, 3)} s · ${r.alineacion.coincidencias}/${r.alineacion.esperados}`);
  console.log(`  grados: ${r.calibracion.metodo} · residuo ${f(r.calibracion.rms)}°`);
  if (r.avisos.length) console.log('  avisos:', r.avisos.join(' | '));
  // «verdad» = el mismo análisis aplicado a la trayectoria simulada sin video ni ruido
  // (el ojo simulado corrige el error de posición, así que su ganancia lenta no es exactamente gSeg)
  const ideal = analizarCaptura(capturaSimulada(r.bloquesProt, { fs: 30, desfase: 0.2, gOkn: G_OKN, gSeg: G_SEG, ruido: 0, irisPx: 50 }), { bloques: r.bloquesProt, origen: 'app', espejado: false });
  const verdad = (b) => ideal.bloques.find((q) => q.etiqueta === b.etiqueta);
  const chequeos = [];
  const chk = (ok, txt) => { chequeos.push({ ok, txt }); if (!ok) fallas++; };
  chk(r.alineacion.metodo === 'destellos', 'sincronía por destellos');
  chk(/5 puntos/.test(r.calibracion.metodo), 'calibración de 5 puntos aceptada');
  for (const b of r.bloques) {
    if (b.tipo === 'okn') {
      const vd = verdad(b).spvEstimulo;
      const err = Math.abs(b.spvEstimulo - vd);
      chk(b.analizable, `${b.etiqueta}: analizable (${f(b.calidad * 100, 0)} %)`);
      chk(b.acierto, `${b.etiqueta}: fase rápida ${b.dir} (esperada ${b.esperada})`);
      chk(err <= Math.max(1.5, 0.2 * Math.abs(vd)), `${b.etiqueta}: VFL ${f(b.spvEstimulo)} °/s vs verdad ${f(vd)} (error ${f(err)})`);
    } else if (b.tipo === 'seguimiento') {
      const gv = verdad(b).ganancia;
      chk(Math.abs(b.ganancia - gv) <= 0.15, `${b.etiqueta}: ganancia ${f(b.ganancia)} vs verdad ${f(gv)} · error ${f(b.errorRms)}°`);
    } else if (b.tipo === 'fijacion') {
      chk(!b.nistagmo, `${b.etiqueta}: sin nistagmo (VFL ${f(b.spvX)} / ${f(b.spvY)} °/s)`);
    }
  }
  for (const c of chequeos) console.log(`  ${c.ok ? '✔' : '✖'} ${c.txt}`);
  if (SALIDA) {
    await ch.navegar(`${BASE}/index.html#/m3/${gen.id}`, 2500);
    await ch.captura(`${SALIDA}/e2e_analisis_video_sintetico.png`, { completa: true });
    console.log(`  captura en ${SALIDA}`);
  }
  if (process.env.VOLCAR) {
    const d = await ch.evaluar(`import('/src/db.js').then(async (db) => { const a = await db.leer('analisis', ${JSON.stringify(gen.id)}); const c = await db.leer('capturas', ${JSON.stringify(gen.id)}); return { serie: a.serie, bloques: c.meta.protocolo.bloques, verdad: c.meta.verdad, resultado: { alineacion: a.resultado.alineacion, calibracion: a.resultado.calibracion } }; })`);
    writeFileSync(process.env.VOLCAR, JSON.stringify(d));
    console.log('  serie volcada en', process.env.VOLCAR);
  }
  // no dejar el video sintético guardado
  await ch.evaluar(`import('/src/db.js').then(async (db) => { await db.borrar('capturas', ${JSON.stringify(gen.id)}); await db.borrar('analisis', ${JSON.stringify(gen.id)}); })`);
  const errs = ch.errores.filter((e) => !/Face Landmarker con GPU falló|XNNPACK delegate/.test(e));
  if (errs.length) { console.log('Errores de consola:\n' + errs.join('\n')); fallas++; }
} catch (e) {
  console.error('FALLA:', e.message);
  console.error(ch.consola.slice(-15).join('\n'));
  console.error(ch.logChrome.join('').split('\n').slice(-15).join('\n'));
  fallas++;
} finally {
  await ch.cerrar();
}
console.log(fallas ? `\n${fallas} chequeo(s) fallaron.` : '\nOK: M3 recupera el movimiento ocular conocido del video sintético.');
process.exitCode = fallas ? 1 : 0;
