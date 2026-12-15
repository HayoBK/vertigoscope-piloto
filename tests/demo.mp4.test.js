// Pruebas del muxer MP4 del modo demostración (estructura, tiempos y desplazamientos).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearMuxerMp4, leerCajas } from '../src/demo/mp4.js';
import { rng, tiemposCuadro } from './sinteticos.js';

const buscar = (cajas, ruta) => {
  let nivel = cajas; let c = null;
  for (const tipo of ruta.split('/')) { c = nivel.find((q) => q.tipo === tipo); if (!c) return null; nivel = c.hijos ?? []; }
  return c;
};

test('mp4: cajas bien formadas, una muestra por cuadro, tiempos del video original y datos en su lugar', () => {
  const r = rng(3);
  const t = tiemposCuadro(4, 30, r, 0.004); // cuadros por segundo variables
  const mux = crearMuxerMp4({ ancho: 1920, alto: 1080 });
  mux.configurar(Uint8Array.of(1, 0x64, 0, 0x28, 0xff, 0xe1, 0, 4, 0x67, 0x64, 0, 0x28, 1, 0, 4, 0x68, 0xee, 0x3c, 0x80));
  const muestras = t.map((ti, i) => Uint8Array.from({ length: 50 + (i % 7) * 13 }, (_, k) => (i * 31 + k) & 255));
  t.forEach((ti, i) => mux.agregar(muestras[i], Math.round((ti + 2.5) * 1e6), i % 60 === 0));
  const buf = mux.terminar();
  const cajas = leerCajas(buf);
  assert.deepEqual(cajas.map((c) => c.tipo), ['ftyp', 'moov', 'mdat'], 'faststart: moov antes de mdat');
  const dv = new DataView(buf.buffer);
  const stbl = buscar(cajas, 'moov/trak/mdia/minf/stbl');
  const hijo = (tipo) => stbl.hijos.find((c) => c.tipo === tipo);
  // stsz
  const stsz = hijo('stsz');
  assert.equal(dv.getUint32(stsz.inicio + 16), t.length);
  for (let i = 0; i < t.length; i++) assert.equal(dv.getUint32(stsz.inicio + 20 + 4 * i), muestras[i].length);
  // stts: suma de duraciones = último menos primero + un cuadro; cada duración ≈ intervalo real
  const stts = hijo('stts');
  const n = dv.getUint32(stts.inicio + 12);
  const durs = [];
  for (let k = 0; k < n; k++) { const c = dv.getUint32(stts.inicio + 16 + 8 * k); const d = dv.getUint32(stts.inicio + 20 + 8 * k); for (let j = 0; j < c; j++) durs.push(d); }
  assert.equal(durs.length, t.length);
  for (let i = 0; i + 1 < t.length; i++) assert.ok(Math.abs(durs[i] / 90000 - (t[i + 1] - t[i])) < 2e-5, `duración del cuadro ${i}`);
  // stss: cuadros clave
  const stss = hijo('stss');
  assert.equal(dv.getUint32(stss.inicio + 12), Math.ceil(t.length / 60));
  // stco apunta al primer byte del primer cuadro dentro de mdat
  const stco = hijo('stco');
  const off = dv.getUint32(stco.inicio + 16);
  const mdat = cajas[2];
  assert.equal(off, mdat.inicio + 8);
  assert.deepEqual(Array.from(buf.slice(off, off + muestras[0].length)), Array.from(muestras[0]));
  const ultimo = buf.slice(mdat.inicio + mdat.largo - muestras[t.length - 1].length, mdat.inicio + mdat.largo);
  assert.deepEqual(Array.from(ultimo), Array.from(muestras[t.length - 1]));
  // dimensiones en tkhd
  const tkhd = buscar(cajas, 'moov/trak/tkhd');
  assert.equal(dv.getUint32(tkhd.inicio + tkhd.largo - 8) >>> 16, 1920);
  assert.equal(dv.getUint32(tkhd.inicio + tkhd.largo - 4) >>> 16, 1080);
});

test('mp4: rechaza marcas de tiempo que no crecen y exige la configuración', () => {
  const mux = crearMuxerMp4({ ancho: 640, alto: 360 });
  mux.agregar(Uint8Array.of(1), 1000, true);
  assert.throws(() => mux.agregar(Uint8Array.of(2), 1000, false), /no crecientes/);
  assert.throws(() => mux.terminar(), /avcC/);
});
