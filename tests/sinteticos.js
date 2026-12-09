// Señales sintéticas de velocidad conocida para probar M3 (reproducibles: semilla fija).
import { objetivo, ejeOkn, DESTELLO_S } from '../src/m2/protocolo.js';

export function rng(semilla = 1) {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gauss(r) {
  const u = Math.max(1e-12, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

/** Tiempos de cuadro a fs con fluctuación (s). */
export function tiemposCuadro(dur, fs, r, jitter = 0.002) {
  const t = [];
  for (let k = 0; k * (1 / fs) < dur; k++) t.push(k / fs + (k ? (r() - 0.5) * 2 * jitter : 0));
  return t;
}

/**
 * Nistagmo en diente de sierra: fase lenta a spv °/s; al alejarse amp grados se produce
 * una fase rápida de vuelta a vRapida °/s. Simulado a 1 kHz y muestreado en t.
 */
export function sierra(t, { spv, amp = 3, vRapida = 250, ruido = 0, r = rng(7) }) {
  const dt = 0.001;
  const tFin = t[t.length - 1] + dt;
  const pos = [];
  let x = 0; let ini = 0; let rapida = false;
  for (let s = 0; s <= tFin + dt; s += dt) {
    if (rapida) {
      x -= Math.sign(spv) * vRapida * dt;
      if (Math.sign(spv) * (x - ini) <= 0) { rapida = false; ini = x; }
    } else {
      x += spv * dt;
      if (Math.abs(x - ini) >= amp) { rapida = true; ini = x - Math.sign(spv) * amp; }
    }
    pos.push(x);
  }
  return t.map((ti) => pos[Math.min(pos.length - 1, Math.round(ti / dt))] + ruido * gauss(r));
}

/** Onda triangular del objetivo y ojo que la sigue con ganancia g y sacadas de recuperación. */
export function seguimiento(t, { vel, amp, g, ruido = 0, r = rng(11) }) {
  const dt = 0.001;
  const tFin = t[t.length - 1] + dt;
  const ojo = []; const obj = []; const vobj = [];
  let x = 0; let sac = 0;
  for (let s = 0; s <= tFin + dt; s += dt) {
    const periodo = 4 * amp;
    const q = (vel * s) % periodo;
    const [p, v] = q < amp ? [q, vel] : q < 3 * amp ? [2 * amp - q, -vel] : [q - 4 * amp, vel];
    if (sac !== 0) {
      x += Math.sign(sac) * 300 * dt;
      if (Math.sign(sac) * (p - x) <= 0) sac = 0;
    } else {
      x += g * v * dt;
      if (Math.abs(p - x) > 1.5) sac = Math.sign(p - x);
    }
    ojo.push(x); obj.push(p); vobj.push(v);
  }
  const at = (a, ti) => a[Math.min(a.length - 1, Math.round(ti / dt))];
  return {
    x: t.map((ti) => at(ojo, ti) + ruido * gauss(r)),
    obj: t.map((ti) => at(obj, ti)),
    vobj: t.map((ti) => at(vobj, ti)),
  };
}

/**
 * Captura completa simulada: dado el protocolo (bloques con t0, t1 en el reloj del
 * estímulo), simula el ojo en el reloj del video (t_video = t_estímulo + desfase), los
 * cuadros a fs con fluctuación, parpadeos, brillo con destellos y el mapa ojo → (h, v)
 * de una cámara sin espejar.
 */
/**
 * Trayectoria del ojo (grados, 1 kHz) ante el protocolo, en el reloj del video
 * (t_video = t_estímulo + desfase): sacadas a los puntos, seguimiento con ganancia gSeg y
 * sacadas de recuperación, nistagmo optocinético con VFL = gOkn · velocidad y batidas de 3°.
 */
export function simularOjo(bloques, { desfase = 0, gOkn = 0.6, gSeg = 0.9, extra = 1 } = {}) {
  const tFin = bloques[bloques.length - 1].t1 + desfase + extra;
  const dt = 0.001;
  const X = []; const Y = [];
  let x = 0; let y = 0; let iniOkn = null; let rapida = null; let latencia = 0; let objPrev = null;
  for (let s = 0; s <= tFin; s += dt) {
    const b = bloques.find((q) => s >= q.t0 + desfase && s < q.t1 + desfase);
    let obj = { x: 0, y: 0, vx: 0, vy: 0 };
    let okn = null;
    if (b) {
      const tb = s - (b.t0 + desfase);
      if (b.tipo === 'okn' && tb >= DESTELLO_S) okn = b;
      else obj = objetivo(b, tb) ?? { x, y, vx: 0, vy: 0 };
    }
    if (okn) {
      const { eje, signo } = ejeOkn(okn.params.dir);
      const vs = gOkn * okn.params.vel * signo;
      let p = eje === 'x' ? x : y;
      if (iniOkn === null) iniOkn = p;
      if (rapida !== null) {
        p -= Math.sign(vs) * 250 * dt;
        if (Math.sign(vs) * (p - rapida) <= 0) { iniOkn = p; rapida = null; }
      } else {
        p += vs * dt;
        if (Math.abs(p - iniOkn) >= 3) rapida = p - Math.sign(vs) * 3;
      }
      if (eje === 'x') x = p; else y = p;
      objPrev = null;
    } else {
      iniOkn = null; rapida = null;
      if (!objPrev || Math.hypot(obj.x - objPrev.x, obj.y - objPrev.y) > 0.5) latencia = 0.25;
      objPrev = obj;
      if (latencia > 0) latencia -= dt;
      else {
        const ex = obj.x - x; const ey = obj.y - y;
        const e = Math.hypot(ex, ey);
        if (e > 1.0) { x += (ex / e) * 300 * dt; y += (ey / e) * 300 * dt; }
        else { x += gSeg * obj.vx * dt + ex * 0.002; y += gSeg * obj.vy * dt + ey * 0.002; }
      }
    }
    X.push(x); Y.push(y);
  }
  return { X, Y, dt, tFin, en: (a, t) => a[Math.max(0, Math.min(a.length - 1, Math.round(t / dt)))] };
}

export function capturaSimulada(bloques, { fs = 30, desfase = 0.25, gOkn = 0.6, gSeg = 0.9, ruido = 0.15, semilla = 3, irisPx = 40 } = {}) {
  const r = rng(semilla);
  const { X, Y, dt, tFin } = simularOjo(bloques, { desfase, gOkn, gSeg });
  const t = tiemposCuadro(tFin, fs, r);
  const at = (a, ti) => a[Math.min(a.length - 1, Math.round(ti / dt))];
  const serie = { t, ok: [], hA: [], vA: [], hB: [], vB: [], dhA: [], dvA: [], dhB: [], dvB: [], apA: [], apB: [], parA: [], parB: [], brillo: [], irisRefPx: irisPx };
  // parpadeos de 150 ms cada ~4 s
  const parpadeos = [];
  for (let s = 2; s < tFin; s += 3 + 2 * r()) parpadeos.push(s);
  for (const ti of t) {
    const xd = at(X, ti) + ruido * gauss(r);
    const yd = at(Y, ti) + ruido * gauss(r);
    // cámara sin espejar: la derecha de la persona queda a la izquierda de la imagen
    // como en geometria.js: dPx respecto del centro de los cantos (con desvío fijo) y h = dPx / ancho del ojo
    const ancho = 2.6 * irisPx;
    const dPx = 0.03 * ancho - Math.sin(xd * Math.PI / 180) * 12 * irisPx / 11.7 + 0.002 * yd * ancho;
    const dVPx = 0.01 * ancho - Math.sin(yd * Math.PI / 180) * 12 * irisPx / 11.7;
    const h = dPx / ancho;
    const v = dVPx / ancho;
    const parp = parpadeos.some((p) => ti >= p && ti < p + 0.15);
    serie.ok.push(true);
    serie.hA.push(h + 0.001 * gauss(r)); serie.hB.push(h + 0.001 * gauss(r));
    serie.vA.push(v + 0.001 * gauss(r)); serie.vB.push(v + 0.001 * gauss(r));
    serie.dhA.push(dPx); serie.dhB.push(dPx); serie.dvA.push(dVPx); serie.dvB.push(dVPx);
    serie.apA.push(parp ? 0.05 : 0.3); serie.apB.push(parp ? 0.05 : 0.3);
    serie.parA.push(parp ? 0.9 : 0.05); serie.parB.push(parp ? 0.9 : 0.05);
    const b = bloques.find((q) => ti >= q.t0 + desfase && ti < q.t1 + desfase);
    let br = 80;
    if (b) {
      const tb = ti - (b.t0 + desfase);
      br = tb < DESTELLO_S ? 150 : b.tipo === 'okn' ? 105 : 82;
    }
    serie.brillo.push(br + gauss(r));
  }
  return serie;
}

/** Asigna t0 y t1 a los bloques como lo hace la app (pausa inicial y pausas entre bloques). */
export function cronograma(bloques, { pausaInicial = 3, pausa = 1.5 } = {}) {
  let t = pausaInicial;
  return bloques.map((b) => {
    t += pausa;
    const out = { ...b, t0: t, t1: t + b.dur };
    t += b.dur;
    return out;
  });
}
