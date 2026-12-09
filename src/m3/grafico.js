// M3 — Trazado de un bloque en un canvas: posición horizontal y vertical (grados) en el
// tiempo, objetivo (si hay) y fases rápidas marcadas.
const C = { x: '#0f5f5a', y: '#c2410c', obj: '#94a3b8', fase: '#be123c', eje: '#cbd5e1', texto: '#5b6b6a' };

export function dibujarTraza(lienzo, bloque) {
  const tr = bloque.traza;
  const dpr = window.devicePixelRatio || 1;
  const anchoCss = lienzo.clientWidth || 600;
  const altoCss = 170;
  lienzo.width = Math.round(anchoCss * dpr);
  lienzo.height = Math.round(altoCss * dpr);
  lienzo.style.height = `${altoCss}px`;
  const ctx = lienzo.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, anchoCss, altoCss);
  if (!tr || !tr.t.length) return;

  const m = { l: 34, r: 8, t: 8, b: 20 };
  const w = anchoCss - m.l - m.r; const h = altoCss - m.t - m.b;
  const t0 = tr.t[0]; const t1 = tr.t[tr.t.length - 1];
  const vals = [...tr.x, ...tr.y, ...(tr.objetivo?.x ?? [])].filter(Number.isFinite);
  let lo = Math.min(...vals, -2); let hi = Math.max(...vals, 2);
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const X = (t) => m.l + ((t - t0) / Math.max(1e-6, t1 - t0)) * w;
  const Y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * h;

  // ejes
  ctx.strokeStyle = C.eje; ctx.lineWidth = 1;
  ctx.font = '10px -apple-system, system-ui, sans-serif'; ctx.fillStyle = C.texto;
  const paso = niceStep((hi - lo) / 4);
  for (let v = Math.ceil(lo / paso) * paso; v <= hi; v += paso) {
    ctx.beginPath(); ctx.moveTo(m.l, Y(v)); ctx.lineTo(m.l + w, Y(v)); ctx.stroke();
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(`${Math.round(v * 10) / 10}°`, m.l - 4, Y(v));
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const pasoT = niceStep((t1 - t0) / 6);
  for (let t = Math.ceil(t0 / pasoT) * pasoT; t <= t1; t += pasoT) ctx.fillText(`${(t - t0).toFixed(pasoT < 1 ? 1 : 0)} s`, X(t), m.t + h + 4);

  // fases rápidas
  ctx.strokeStyle = C.fase; ctx.globalAlpha = 0.35;
  for (const tf of tr.fases ?? []) { ctx.beginPath(); ctx.moveTo(X(tf), m.t); ctx.lineTo(X(tf), m.t + h); ctx.stroke(); }
  ctx.globalAlpha = 1;

  const linea = (arr, color, ancho, guiones = []) => {
    ctx.strokeStyle = color; ctx.lineWidth = ancho; ctx.setLineDash(guiones);
    ctx.beginPath();
    let abierto = false;
    arr.forEach((v, i) => {
      if (!Number.isFinite(v)) { abierto = false; return; }
      if (!abierto) { ctx.moveTo(X(tr.t[i]), Y(v)); abierto = true; } else ctx.lineTo(X(tr.t[i]), Y(v));
    });
    ctx.stroke(); ctx.setLineDash([]);
  };
  if (tr.objetivo) linea(tr.objetivo.x, C.obj, 2, [5, 4]);
  const principal = bloque.eje ?? 'x';
  linea(principal === 'x' ? tr.y : tr.x, principal === 'x' ? C.y : C.x, 1, []);
  linea(principal === 'x' ? tr.x : tr.y, principal === 'x' ? C.x : C.y, 1.6, []);
}

function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-6)));
  const f = raw / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
}

export const LEYENDA_TRAZA = `<span class="ley"><i style="background:${C.x}"></i>horizontal (+ derecha)</span>
<span class="ley"><i style="background:${C.y}"></i>vertical (+ arriba)</span>
<span class="ley"><i style="background:${C.obj}"></i>objetivo</span>
<span class="ley"><i style="background:${C.fase}"></i>fase rápida</span>`;
