// Revisa el eje vertical en un JSON exportado por M3 («JSON» en el resultado, *_analisis.json;
// no lleva video ni cuadros). Uso: node scripts/revisar_vertical.mjs ruta/al/X_analisis.json
// Dice qué ganancia vertical aceptó la calibración, si el arreglo de signo (análisis 0.2.1) la
// rechazaría y qué leyó cada bloque OKN vertical (b11 a b18 en okn.html).
import { readFileSync } from 'node:fs';
import { calibrarLineal } from '../src/m3/senal.js';

const ruta = process.argv[2];
if (!ruta) { console.error('Uso: node scripts/revisar_vertical.mjs X_analisis.json'); process.exit(1); }
const j = JSON.parse(readFileSync(ruta, 'utf8'));
const r = j.resultado ?? j;
const cal = r.calibracion ?? {};
console.log(`Análisis ${r.version ?? '?'} · calibración: ${cal.metodo ?? '—'}`);
if (cal.cy) console.log(`  ganancia vertical aceptada (∂y/∂v): ${cal.cy[2].toFixed(1)} °/unidad → ${cal.cy[2] < 0 ? 'signo correcto' : 'SIGNO CONTRARIO: eje vertical invertido'}`);
if (Array.isArray(cal.puntos)) {
  console.log('  puntos (x°, y°) → (h, v):');
  for (const p of cal.puntos) console.log(`    (${p.x}, ${p.y}) → (${p.h?.toFixed?.(4)}, ${p.v?.toFixed?.(4)})  n=${p.nValidos ?? '?'}`);
  const c = calibrarLineal(cal.puntos);
  console.log(`  con el arreglo: ganancia vertical ${c.gananciaY?.toFixed(1)} → ${c.okY ? 'se acepta' : `se descarta (${c.motivo})`}`);
}
const v = (r.bloques ?? []).filter((b) => b.tipo === 'okn' && b.eje === 'y');
console.log(`\nOKN vertical (${v.length} bloques):`);
for (const b of v) {
  console.log(`  ${b.id}  ${String(b.etiqueta).padEnd(32)} VFL ${Number(b.spv).toFixed(1).padStart(6)} °/s · fase rápida ${String(b.dirFaseRapida).padEnd(8)} esperada ${String(b.dirEsperada).padEnd(7)} ${b.acierto ? 'OK' : 'INVERTIDO/NO'}  calidad ${(100 * b.calidad).toFixed(0)} %`);
}
