// Modo demostración — muxer MP4 mínimo para una pista de video H.264 (sin dependencias).
// Recibe los trozos que entrega WebCodecs (VideoEncoder con avc: { format: 'avc' }) y arma
// un MP4 «faststart» (ftyp, moov, mdat) con duraciones por cuadro: respeta la marca de tiempo
// de cada cuadro del video original (cuadros por segundo variables incluidos). Módulo puro.

const ESCALA = 90000; // unidades por segundo de la pista

function caja(tipo, ...partes) {
  const cuerpo = partes.flat();
  const largo = 8 + cuerpo.reduce((s, p) => s + p.length, 0);
  const cab = new Uint8Array(8);
  new DataView(cab.buffer).setUint32(0, largo);
  for (let i = 0; i < 4; i++) cab[4 + i] = tipo.charCodeAt(i);
  return concatenar([cab, ...cuerpo]);
}
const cajaCompleta = (tipo, version, flags, ...partes) => caja(tipo, u8(version), u24(flags), ...partes);

function concatenar(partes) {
  const n = partes.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of partes) { out.set(p, o); o += p.length; }
  return out;
}
const u8 = (v) => Uint8Array.of(v & 255);
const u16 = (v) => Uint8Array.of((v >> 8) & 255, v & 255);
const u24 = (v) => Uint8Array.of((v >> 16) & 255, (v >> 8) & 255, v & 255);
const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0); return b; };
const ceros = (n) => new Uint8Array(n);
const texto = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const MATRIZ = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];

/**
 * crearMuxerMp4({ ancho, alto }):
 *   agregar(datos: Uint8Array, tsMicro, esClave)  en orden de presentación
 *   configurar(avcC: Uint8Array)                    decoderConfig.description del encoder
 *   terminar(durUltimoMicro?) → Uint8Array          archivo completo
 */
export function crearMuxerMp4({ ancho, alto }) {
  const muestras = [];
  let avcC = null;
  return {
    configurar(desc) { if (desc && !avcC) avcC = new Uint8Array(desc); },
    agregar(datos, tsMicro, esClave) {
      const prev = muestras[muestras.length - 1];
      if (prev && tsMicro <= prev.ts) throw new Error(`marcas de tiempo no crecientes (${tsMicro} ≤ ${prev.ts})`);
      muestras.push({ datos: new Uint8Array(datos), ts: tsMicro, clave: !!esClave });
    },
    get cuadros() { return muestras.length; },
    terminar(durUltimoMicro = null) {
      if (!avcC) throw new Error('falta la configuración del codificador (avcC)');
      if (!muestras.length) throw new Error('no hay cuadros');
      const t0 = muestras[0].ts;
      const tics = muestras.map((m) => Math.round(((m.ts - t0) * ESCALA) / 1e6));
      const durs = tics.map((t, i) => (i + 1 < tics.length ? tics[i + 1] - t : 0));
      const ultima = durUltimoMicro ? Math.round((durUltimoMicro * ESCALA) / 1e6) : durs.length > 1 ? durs[durs.length - 2] : Math.round(ESCALA / 30);
      durs[durs.length - 1] = Math.max(1, ultima);
      const durTotal = durs.reduce((s, d) => s + d, 0);
      const durMs = Math.round((durTotal / ESCALA) * 1000);

      // stts: corridas de duraciones iguales
      const stts = [];
      for (const d of durs) {
        const u = stts[stts.length - 1];
        if (u && u[1] === d) u[0]++; else stts.push([1, d]);
      }
      const claves = muestras.map((m, i) => (m.clave ? i + 1 : 0)).filter(Boolean);
      const tamanos = muestras.map((m) => m.datos.length);
      const bytesDatos = tamanos.reduce((s, n) => s + n, 0);

      const ftyp = caja('ftyp', texto('isom'), u32(0x200), texto('isom'), texto('iso2'), texto('avc1'), texto('mp41'));
      const armarMoov = (offset) => {
        const avc1 = caja('avc1',
          ceros(6), u16(1), // reservado, índice de referencia de datos
          ceros(16), u16(ancho), u16(alto), u32(0x480000), u32(0x480000), u32(0), u16(1),
          ceros(32), u16(0x18), u16(0xffff),
          caja('avcC', avcC));
        const stbl = caja('stbl',
          cajaCompleta('stsd', 0, 0, u32(1), avc1),
          cajaCompleta('stts', 0, 0, u32(stts.length), ...stts.map(([n, d]) => concatenar([u32(n), u32(d)]))),
          cajaCompleta('stss', 0, 0, u32(claves.length), ...claves.map(u32)),
          cajaCompleta('stsc', 0, 0, u32(1), u32(1), u32(muestras.length), u32(1)),
          cajaCompleta('stsz', 0, 0, u32(0), u32(muestras.length), ...tamanos.map(u32)),
          cajaCompleta('stco', 0, 0, u32(1), u32(offset)));
        const minf = caja('minf',
          cajaCompleta('vmhd', 0, 1, ceros(8)),
          caja('dinf', cajaCompleta('dref', 0, 0, u32(1), cajaCompleta('url ', 0, 1))),
          stbl);
        const mdia = caja('mdia',
          cajaCompleta('mdhd', 0, 0, u32(0), u32(0), u32(ESCALA), u32(durTotal), u16(0x55c4), u16(0)), // idioma «und»
          cajaCompleta('hdlr', 0, 0, u32(0), texto('vide'), ceros(12), texto('VideoHandler\0')),
          minf);
        const tkhd = cajaCompleta('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(durMs), ceros(8), u16(0), u16(0), u16(0), u16(0), ...MATRIZ.map(u32), u32(ancho << 16), u32(alto << 16));
        const mvhd = cajaCompleta('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(durMs), u32(0x10000), u16(0x100), ceros(10), ...MATRIZ.map(u32), ceros(24), u32(2));
        return caja('moov', mvhd, caja('trak', tkhd, mdia));
      };
      const largoMoov = armarMoov(0).length;
      const offset = ftyp.length + largoMoov + 8; // datos tras la cabecera de mdat
      const moov = armarMoov(offset);
      const cabMdat = concatenar([u32(8 + bytesDatos), texto('mdat')]);
      return concatenar([ftyp, moov, cabMdat, ...muestras.map((m) => m.datos)]);
    },
  };
}

/** Lector mínimo de cajas (para pruebas): [{ tipo, inicio, largo, hijos? }]. */
export function leerCajas(buf, inicio = 0, fin = buf.length) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const contenedores = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'dinf']);
  const out = [];
  let o = inicio;
  while (o + 8 <= fin) {
    const largo = dv.getUint32(o);
    const tipo = String.fromCharCode(buf[o + 4], buf[o + 5], buf[o + 6], buf[o + 7]);
    if (largo < 8 || o + largo > fin) throw new Error(`caja ${tipo} mal formada en ${o}`);
    const c = { tipo, inicio: o, largo };
    if (contenedores.has(tipo)) c.hijos = leerCajas(buf, o + 8, o + largo);
    out.push(c);
    o += largo;
  }
  if (o !== fin) throw new Error(`sobran ${fin - o} bytes`);
  return out;
}
