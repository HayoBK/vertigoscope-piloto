// Pruebas del protocolo (M2), de la geometría de puntos faciales y del análisis completo
// de una captura simulada (M3), sin navegador.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { geometria, construirSecuencia, objetivo, faseOkn, triangular, OPCIONES_COMPLETA, OPCIONES_RAPIDA, duracionTotal } from '../src/m2/protocolo.js';
import { similitud, aplicarSim, referencia, posicionEnCabeza, centroideIris, RIGIDOS, PUNTOS } from '../src/m3/geometria.js';
import { analizarCaptura, csvBloques, csvCuadros, resumenBloque } from '../src/m3/analisis.js';
import { rng, gauss, capturaSimulada, cronograma } from './sinteticos.js';

const cerca = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (tol ${tol})`);

// ---------------------------------------------------------------------------
// Protocolo
// ---------------------------------------------------------------------------
const GEO_IPHONE = geometria({ pxPorCm: 852 / 14.7, distCm: 30, anchoPx: 852, altoPx: 393 }); // iPhone horizontal
const GEO_MAC = geometria({ pxPorCm: 1470 / 30.4, distCm: 50, anchoPx: 1470, altoPx: 840 });

test('geometría: ida y vuelta grados ↔ px y amplitudes que caben en pantalla', () => {
  for (const g of [-15, -5, 0, 3, 10]) cerca(GEO_MAC.pxAGrados(GEO_MAC.gradosAPx(g)), g, 1e-9);
  // 10° a 30 cm = 5,29 cm
  cerca(GEO_IPHONE.gradosAPx(10) / GEO_IPHONE.pxPorCm, 30 * Math.tan(10 * Math.PI / 180), 1e-9);
  assert.ok(GEO_IPHONE.maxH > 10 && GEO_IPHONE.maxV < 7, `iPhone: ${GEO_IPHONE.maxH}, ${GEO_IPHONE.maxV}`);
  const cal = construirSecuencia(GEO_IPHONE)[0];
  assert.ok(Math.abs(cal.params.puntos[3][1]) <= GEO_IPHONE.maxV, 'el punto vertical se recorta a la pantalla');
});

test('secuencias completa y rápida: bloques y duración', () => {
  const c = construirSecuencia(GEO_MAC, OPCIONES_COMPLETA);
  const tipos = c.map((b) => b.tipo);
  assert.equal(tipos.filter((t) => t === 'seguimiento').length, 6);
  assert.equal(tipos.filter((t) => t === 'okn').length, 8);
  assert.equal(tipos[0], 'calibracion');
  assert.ok(duracionTotal(c) > 180 && duracionTotal(c) < 300, `${duracionTotal(c)} s`);
  const r = construirSecuencia(GEO_MAC, OPCIONES_RAPIDA);
  assert.ok(duracionTotal(r) < duracionTotal(c));
});

test('el objetivo del seguimiento se mueve exactamente a la velocidad pedida', () => {
  for (const vel of [5, 10, 20]) {
    const b = construirSecuencia(GEO_MAC).find((q) => q.tipo === 'seguimiento' && q.params.vel === vel && q.params.eje === 'h');
    const dt = 0.001;
    let maxErr = 0;
    for (let tb = 1.5; tb < b.dur - 0.01; tb += 0.05) {
      const a = objetivo(b, tb); const c = objetivo(b, tb + dt);
      if (Math.sign(a.vx) !== Math.sign(c.vx)) continue; // cambio de sentido
      maxErr = Math.max(maxErr, Math.abs((c.x - a.x) / dt - a.vx));
      assert.equal(Math.abs(a.vx), vel);
      assert.ok(Math.abs(a.x) <= b.params.amp + 1e-9);
    }
    assert.ok(maxErr < 1e-6, `velocidad numérica vs pedida: ${maxErr}`);
  }
  assert.deepEqual(triangular(0, 10, 10), { p: 0, v: 0 });
});

test('OKN: las franjas avanzan a la velocidad y en la dirección pedidas', () => {
  const b = construirSecuencia(GEO_MAC).find((q) => q.tipo === 'okn' && q.params.dir === 'aba' && q.params.vel === 20);
  const f1 = faseOkn(b, 2); const f2 = faseOkn(b, 4);
  cerca((f2.y - f1.y) / 2, -20, 1e-9);
  assert.equal(f2.x, 0);
});

// ---------------------------------------------------------------------------
// Geometría de puntos faciales
// ---------------------------------------------------------------------------
test('similitud 2D: recupera rotación, escala y traslación', () => {
  const r = rng(1);
  const src = Array.from({ length: 25 }, () => [r() * 400, r() * 400]);
  const ang = 0.12; const s = 1.15;
  const dst = src.map(([x, y]) => [s * (Math.cos(ang) * x - Math.sin(ang) * y) + 30, s * (Math.sin(ang) * x + Math.cos(ang) * y) - 12]);
  const T = similitud(src, dst);
  cerca(Math.hypot(T.a, T.b), s, 1e-9);
  cerca(Math.atan2(T.b, T.a), ang, 1e-9);
  const p = aplicarSim(T, src[3]);
  cerca(p[0], dst[3][0], 1e-6); cerca(p[1], dst[3][1], 1e-6);
});

function caraSintetica(r) {
  const px = Array.from({ length: 478 }, () => [300 + r() * 400, 200 + r() * 400]);
  // ojos: cantos, párpados e iris
  const ojo = (def, cx, cy) => {
    px[def.canto1] = [cx - 30, cy]; px[def.canto2] = [cx + 30, cy];
    px[def.sup] = [cx, cy - 10]; px[def.inf] = [cx, cy + 10];
    px[def.iris] = [cx, cy];
    px[def.borde[0]] = [cx + 12, cy]; px[def.borde[1]] = [cx, cy - 12]; px[def.borde[2]] = [cx - 12, cy]; px[def.borde[3]] = [cx, cy + 12];
  };
  ojo(PUNTOS.ojoA, 420, 380); ojo(PUNTOS.ojoB, 580, 380);
  return px;
}

test('posición del ojo en el marco de la cabeza: invariante a mover y girar la cabeza', () => {
  const r = rng(2);
  const ref = referencia(caraSintetica(r));
  const base = caraSintetica(rng(2));
  // la persona gira la cabeza 8°, se acerca (×1,2), se corre; el iris se mueve 6 px a la derecha de la cabeza
  const ang = 8 * Math.PI / 180; const s = 1.2;
  const mover = ([x, y]) => [s * (Math.cos(ang) * x - Math.sin(ang) * y) + 40, s * (Math.sin(ang) * x + Math.cos(ang) * y) - 25];
  const px = base.map((p, i) => (i === PUNTOS.ojoA.iris || i === PUNTOS.ojoB.iris ? mover([p[0] + 6, p[1] + 2]) : mover(p)));
  const pos = posicionEnCabeza(px, ref);
  for (const o of pos.ojos) {
    cerca(o.h, 6 / 60, 1e-6, 'h'); // 6 px sobre un ojo de 60 px
    cerca(o.v, 2 / 60, 1e-6, 'v');
    cerca(o.irisPx, 24, 1e-6, 'iris en px de referencia');
  }
  assert.ok(RIGIDOS.every((i) => !Object.values(PUNTOS.ojoA).flat().includes(i) || [33, 133].includes(i)));
});

test('refinamiento subpíxel del iris con párpado superior y ruido: error < 0,3 px en horizontal', () => {
  const r = rng(3);
  const w = 64; const h = 44;
  for (const [cx, cy] of [[31.3, 22.6], [28.75, 23.2], [35.1, 21.9]]) {
    const g = new Float32Array(w * h);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy);
        let val = 205; // esclerótica
        if (d < 10) val = 70; // iris
        if (d < 3.5) val = 25; // pupila
        // borde suave (antialias)
        if (d >= 10 && d < 11) val = 70 + (d - 10) * 135;
        if (j < cy - 7) val = 125; // párpado superior tapa la parte alta del iris
        g[j * w + i] = val + 4 * gauss(r);
      }
    }
    const res = centroideIris(g, w, h, cx - 2, cy + 1.5, 10);
    assert.equal(res.ok, true);
    cerca(res.cx, cx, 0.3, 'x');
  }
});

// ---------------------------------------------------------------------------
// Análisis completo de una captura simulada
// ---------------------------------------------------------------------------
test('captura simulada completa (30 cuadros/s, desfase 0,25 s): sincronía, calibración y resultados por bloque', () => {
  const bloques = cronograma(construirSecuencia(GEO_MAC, OPCIONES_COMPLETA));
  const serie = capturaSimulada(bloques, { fs: 30, desfase: 0.25, gOkn: 0.6, gSeg: 0.9 });
  const res = analizarCaptura(serie, { origen: 'app', bloques, espejado: false });

  assert.equal(res.alineacion.metodo, 'destellos');
  cerca(res.alineacion.desfase, 0.25, 1 / 30);
  assert.equal(res.calibracion.metodo, 'calibración de 5 puntos');
  assert.ok(res.calibracion.rms < 1, `rms calibración ${res.calibracion.rms}`);

  for (const b of res.bloques) assert.ok(b.analizable, `${b.etiqueta}: calidad ${b.calidad}`);

  const okn = res.bloques.filter((b) => b.tipo === 'okn');
  assert.equal(okn.length, 8);
  for (const b of okn) {
    assert.equal(b.acierto, true, `${b.etiqueta}: fase rápida ${b.dirFaseRapida}, esperada ${b.dirEsperada}`);
    cerca(b.spvEstimulo, 0.6 * b.params.vel, Math.max(1, 0.15 * 0.6 * b.params.vel), `VFL ${b.etiqueta}`);
  }
  for (const b of res.bloques.filter((q) => q.tipo === 'seguimiento')) cerca(b.ganancia, 0.9, 0.1, `ganancia ${b.etiqueta}`);
  for (const b of res.bloques.filter((q) => q.tipo === 'fijacion' || q.tipo === 'excentrica')) assert.equal(b.nistagmo, false, b.etiqueta);

  // exportaciones
  const csv = csvBloques(res, { participante: 'SIM', modo: 'autograbacion' });
  assert.equal(csv.split('\n').length, res.bloques.length + 1);
  assert.equal(csvCuadros(res).split('\n').length, serie.t.length + 1);
  assert.ok(res.bloques.every((b) => resumenBloque(b).resultado));
});

test('captura a 60 cuadros/s sin calibración (modo operador, respaldo por iris)', () => {
  const todos = construirSecuencia(GEO_MAC, OPCIONES_RAPIDA);
  const bloques = cronograma(todos.filter((b) => b.tipo === 'okn' || b.tipo === 'fijacion'));
  const serie = capturaSimulada(bloques, { fs: 60, desfase: -1.7, gOkn: 0.6 });
  const res = analizarCaptura(serie, { origen: 'okn.html', bloques, espejado: false });
  assert.equal(res.alineacion.metodo, 'destellos');
  cerca(res.alineacion.desfase, -1.7, 1 / 60);
  assert.match(res.calibracion.metodo, /iris/);
  for (const b of res.bloques.filter((q) => q.tipo === 'okn')) {
    assert.equal(b.acierto, true, b.etiqueta);
    cerca(b.spvEstimulo, 6, 1.2, b.etiqueta);
  }
});

test('grabación libre sin protocolo: un solo bloque analizado por ventanas', () => {
  const r = rng(4);
  const fs = 30;
  const n = 30 * fs;
  const serie = { t: [], ok: [], hA: [], vA: [], hB: [], vB: [], dhA: [], dvA: [], dhB: [], dvB: [], apA: [], apB: [], parA: [], parB: [], brillo: [], irisRefPx: 40 };
  let x = 0; let ini = 0;
  for (let k = 0; k < n; k++) {
    const t = k / fs;
    const spv = 15 * Math.exp(-t / 8); // derecha, decae
    x += spv / fs;
    if (x - ini > 3) { x = ini; }
    const xd = x + 0.1 * gauss(r);
    const d = -Math.sin(xd * Math.PI / 180) * 12 * 40 / 11.7;
    serie.t.push(t); serie.ok.push(true);
    for (const c of ['hA', 'hB', 'vA', 'vB', 'dvA', 'dvB']) serie[c].push(0);
    serie.dhA.push(d); serie.dhB.push(d);
    serie.apA.push(0.3); serie.apB.push(0.3); serie.parA.push(0); serie.parB.push(0);
    serie.brillo.push(90 + gauss(r));
  }
  const res = analizarCaptura(serie, null);
  assert.equal(res.bloques.length, 1);
  const b = res.bloques[0];
  assert.equal(b.tipo, 'libre');
  assert.equal(b.nistagmo, true);
  assert.equal(b.dirFaseRapida, 'izquierda');
  assert.ok(b.decaimiento && b.decaimiento.tau > 4 && b.decaimiento.tau < 14, `τ ${b.decaimiento?.tau}`);
});

// ---------------------------------------------------------------------------
// Semáforo de encuadre
// ---------------------------------------------------------------------------
import { semaforo } from '../src/m2/semaforo.js';

test('semáforo de encuadre', () => {
  const bien = { cara: true, irisPx: 30, anchoCaraRel: 0.5, brillo: 120, saturados: 0, cx: 0.5, cy: 0.45 };
  assert.equal(semaforo(bien).listo, true);
  assert.equal(semaforo({ ...bien, irisPx: 8 }).distancia.nivel, 'rojo');
  assert.equal(semaforo({ ...bien, irisPx: 15 }).distancia.nivel, 'amarillo');
  assert.equal(semaforo({ ...bien, anchoCaraRel: 0.95 }).distancia.nivel, 'amarillo');
  assert.equal(semaforo({ ...bien, brillo: 30 }).luz.nivel, 'rojo');
  assert.equal(semaforo({ ...bien, saturados: 0.2 }).luz.nivel, 'amarillo');
  assert.equal(semaforo({ ...bien, cx: 0.9 }).centrado.nivel, 'rojo');
  assert.equal(semaforo({ cara: false }).listo, false);
});

test('centroide del iris con máscara de párpados: la piel oscura no lo arrastra', async () => {
  const { centroideIris, mascaraPoligono } = await import('../src/m3/geometria.js');
  const w = 60, h = 60;
  const ojo = [[8, 30], [20, 20], [40, 20], [52, 30], [40, 40], [20, 40]];
  for (const desp of [-6, -3, 0, 3, 6]) {
    const g = new Float32Array(w * h).fill(60); // piel oscura
    const m = mascaraPoligono(w, h, ojo);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      if (!m[j * w + i]) continue;
      const d = Math.hypot(i + 0.5 - (30 + desp), j + 0.5 - 30);
      g[j * w + i] = d < 9 ? 25 : 215; // iris oscuro, esclera clara
    }
    const sin = centroideIris(g, w, h, 30, 30, 9 * 1.3);
    const con = centroideIris(g, w, h, 30, 30, 9 * 1.3, { mascara: m });
    assert.ok(con.ok);
    assert.ok(Math.abs(con.cx - (30 + desp)) < 0.6, `con máscara ${con.cx} vs ${30 + desp}`);
    assert.ok(!sin.ok || Math.abs(con.cx - (30 + desp)) <= Math.abs(sin.cx - (30 + desp)) + 1e-9);
  }
});

test('eje vertical de signo conocido: franjas abajo → fase lenta abajo, bate arriba (y al revés), aun con la calibración vertical invertida', () => {
  const bloques = cronograma(construirSecuencia(GEO_MAC, OPCIONES_COMPLETA));
  const verticales = (res) => res.bloques.filter((b) => b.tipo === 'okn' && b.eje === 'y');
  const revisar = (res, nombre) => {
    const v = verticales(res);
    assert.ok(v.some((b) => b.params.dir === 'aba') && v.some((b) => b.params.dir === 'arr'), nombre);
    for (const b of v) {
      const abajo = b.params.dir === 'aba';
      assert.equal(b.dirFaseRapida, abajo ? 'arriba' : 'abajo', `${nombre} ${b.etiqueta}`);
      assert.ok(abajo ? b.spv < 0 : b.spv > 0, `${nombre} ${b.etiqueta}: VFL ${b.spv}`);
      assert.equal(b.acierto, true, `${nombre} ${b.etiqueta}`);
    }
  };
  // 1. calibración correcta
  const serie = capturaSimulada(bloques, { fs: 30, desfase: 0.25 });
  const res = analizarCaptura(serie, { origen: 'app', bloques, espejado: false });
  assert.ok(res.calibracion.cy, 'vertical calibrado');
  assert.ok(res.calibracion.cy[2] < 0, `ganancia vertical ${res.calibracion.cy?.[2]}`);
  revisar(res, 'calibrada');
  // 2. los puntos de arriba y abajo de la calibración leen al revés (v espejado en torno a la mediana)
  const bCal = bloques.find((b) => b.tipo === 'calibracion');
  const mal = { ...serie, vA: [...serie.vA], vB: [...serie.vB] };
  const idx = serie.t.map((t, i) => i).filter((i) => serie.t[i] >= bCal.t0 + 0.25 && serie.t[i] < bCal.t1 + 0.25);
  for (const k of ['vA', 'vB']) {
    const med = [...idx.map((i) => serie[k][i])].sort((a, b) => a - b)[idx.length >> 1];
    for (const i of idx) mal[k][i] = 2 * med - serie[k][i];
  }
  const res2 = analizarCaptura(mal, { origen: 'app', bloques, espejado: false });
  assert.match(res2.calibracion.metodo, /solo horizontal/);
  assert.ok(res2.avisos.some((a) => /signo contrario/.test(a)), res2.avisos.join(' | '));
  revisar(res2, 'calibración vertical invertida');
});
