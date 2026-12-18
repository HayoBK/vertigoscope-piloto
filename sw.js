// Service worker: guarda la carcasa para funcionar sin conexión.
// Estrategia: red primero para la propia app (así un cambio se ve al recargar),
// caché como respaldo sin conexión. Nunca guarda ni envía datos del participante.
const CACHE = 'vertigoscope-v0.3.2';
const ARCHIVOS = [
  './', './index.html', './manifest.webmanifest',
  './src/styles.css', './src/app.js', './src/util.js', './src/store.js',
  './src/m1/items.js', './src/m1/score.js', './src/m1/casos.js', './src/m1/ui.js', './src/db.js',
  './src/m2/protocolo.js', './src/m2/semaforo.js', './src/m2/camara.js', './src/m2/encuadre.js', './src/m2/estimulo.js', './src/m2/ui.js',
  './src/m3/senal.js', './src/m3/geometria.js', './src/m3/analisis.js', './src/m3/detector.js', './src/m3/procesar.js', './src/m3/grafico.js', './src/m3/ui.js',
  './src/demo/superposicion.js', './src/demo/lienzo.js', './src/demo/mp4.js', './src/demo/ojos.js', './src/demo/vivo.js', './src/demo/exportar.js', './src/demo/ui.js',
  './vendor/fuentes/ibm-plex-sans-latin-400-normal.woff2', './vendor/fuentes/ibm-plex-sans-latin-500-normal.woff2', './vendor/fuentes/ibm-plex-sans-latin-600-normal.woff2',
  './vendor/mediapipe/vision_bundle.mjs', './vendor/mediapipe/wasm/vision_wasm_internal.js', './vendor/mediapipe/wasm/vision_wasm_internal.wasm',
  './vendor/modelos/face_landmarker.task', './estimulo/okn.html',
  './icons/icon.svg', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        const copia = r.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copia));
        return r;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))),
  );
});
