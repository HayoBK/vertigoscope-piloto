// M2 — Semáforo de encuadre (regla pura). Entradas medidas en vivo sobre la cámara.
//   irisPx: diámetro del iris en pixeles del video (resolución nativa)
//   anchoCaraRel: ancho de la cara / ancho del cuadro
//   brillo: luminancia media de la zona de los ojos (0–255); saturados: fracción > 250
//   cx, cy: centro entre los ojos, normalizado (0–1)
export const UMBRALES = {
  irisVerde: 20, irisAmarillo: 12, caraMax: 0.9,
  luzVerde: [70, 200], luzAmarillo: [45, 225], saturadosMax: 0.05,
  centroVerde: [0.15, 0.2], centroAmarillo: [0.25, 0.3],
};

export function semaforo(m) {
  if (!m || !m.cara) {
    const rojo = { nivel: 'rojo', texto: 'No se ve la cara' };
    return { distancia: rojo, luz: rojo, centrado: rojo, listo: false };
  }
  const U = UMBRALES;
  let distancia;
  if (m.anchoCaraRel > U.caraMax) distancia = { nivel: 'amarillo', texto: 'Aléjese un poco' };
  else if (m.irisPx >= U.irisVerde) distancia = { nivel: 'verde', texto: 'Distancia correcta' };
  else if (m.irisPx >= U.irisAmarillo) distancia = { nivel: 'amarillo', texto: 'Acérquese un poco' };
  else distancia = { nivel: 'rojo', texto: 'Acérquese' };

  let luz;
  const [lv0, lv1] = U.luzVerde; const [la0, la1] = U.luzAmarillo;
  if (m.saturados > U.saturadosMax) luz = { nivel: 'amarillo', texto: 'Reflejo o luz directa' };
  else if (m.brillo >= lv0 && m.brillo <= lv1) luz = { nivel: 'verde', texto: 'Luz correcta' };
  else if (m.brillo >= la0 && m.brillo <= la1) luz = { nivel: 'amarillo', texto: m.brillo < lv0 ? 'Algo oscuro' : 'Algo claro' };
  else luz = { nivel: 'rojo', texto: m.brillo < la0 ? 'Muy oscuro' : 'Demasiada luz' };

  const dx = Math.abs(m.cx - 0.5); const dy = Math.abs(m.cy - 0.45);
  let centrado;
  if (dx <= U.centroVerde[0] && dy <= U.centroVerde[1]) centrado = { nivel: 'verde', texto: 'Centrado' };
  else if (dx <= U.centroAmarillo[0] && dy <= U.centroAmarillo[1]) centrado = { nivel: 'amarillo', texto: 'Casi centrado' };
  else centrado = { nivel: 'rojo', texto: dx > dy ? 'Muévase al centro' : (m.cy < 0.45 ? 'Baje el teléfono o la cara' : 'Suba el teléfono o la cara') };

  const listo = [distancia, luz, centrado].every((x) => x.nivel === 'verde');
  return { distancia, luz, centrado, listo };
}
