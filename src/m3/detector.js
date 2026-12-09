// MediaPipe Face Landmarker (con iris), servido desde vendor/: sin CDN, funciona sin red.
import { FilesetResolver, FaceLandmarker } from '../../vendor/mediapipe/vision_bundle.mjs';

let promesa = null;
let ultimaMarca = 0;
export let delegado = null;

/** Instancia única en modo VIDEO. Intenta GPU y cae a CPU. */
export function obtenerDetector() {
  if (promesa) return promesa;
  promesa = (async () => {
    const base = new URL('../../vendor/mediapipe/wasm', import.meta.url).href;
    const fileset = await FilesetResolver.forVisionTasks(base);
    const modelo = new URL('../../vendor/modelos/face_landmarker.task', import.meta.url).href;
    const opciones = (d) => ({
      baseOptions: { modelAssetPath: modelo, delegate: d },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    for (const d of ['GPU', 'CPU']) {
      try {
        const det = await FaceLandmarker.createFromOptions(fileset, opciones(d));
        delegado = d;
        return det;
      } catch (e) {
        console.warn(`Face Landmarker con ${d} falló`, e);
      }
    }
    promesa = null;
    throw new Error('No se pudo iniciar MediaPipe Face Landmarker');
  })();
  return promesa;
}

/** Marca de tiempo estrictamente creciente para detectForVideo (ms). */
export function marcaTiempo(candidata) {
  ultimaMarca = Math.max(ultimaMarca + 1, Math.round(candidata));
  return ultimaMarca;
}

export function parpadeos(res) {
  const cats = res.faceBlendshapes?.[0]?.categories ?? [];
  const v = (n) => cats.find((c) => c.categoryName === n)?.score ?? 0;
  // eyeBlinkRight de MediaPipe = ojo derecho de la persona (lado izquierdo de la imagen)
  return { A: v('eyeBlinkRight'), B: v('eyeBlinkLeft') };
}
