# VertigoScope · piloto

Demostrador de investigación del proyecto FONDEF IDeA I+D 2027. **No es un dispositivo médico.**
Solo para voluntarios adultos sanos. Código desechable; la app definitiva será nativa.
Especificación: `Hilos/H5_PoC/ESPEC_PILOTO_APP.md` (carpeta del proyecto en OneDrive).

App web de una página, instalable (PWA), sin servidor ni dependencias. Todo se guarda en el
dispositivo (localStorage para sesiones, IndexedDB para videos y análisis); nada sale del
teléfono. `datos/` y `pruebas/fixtures/` están en `.gitignore`: los videos nunca van a git.

## Uso
Publicada (HTTPS, para el teléfono): https://hayobk.github.io/vertigoscope-piloto/ — cada push a `master` la actualiza.

```
npm run serve        # http://localhost:8080
npm test             # pruebas de M1, señal y análisis ocular (node --test, sin dependencias)
node scripts/capturas.mjs http://localhost:8080 ./capturas   # punta a punta de M1 + capturas (Chrome)
node scripts/e2e_m2.mjs   http://localhost:8080 ./capturas   # flujo de M2 con la cámara simulada de Chrome
node scripts/e2e_m3.mjs   http://localhost:8080 [./capturas] # M3 con MediaPipe real sobre un video sintético
node scripts/e2e_demo.mjs  http://localhost:8080 [carpeta]    # modo demostración: exporta el video anotado del sintético y lo verifica con ffprobe
node scripts/e2e_vivo.mjs  sintetico video.y4m [carpeta]      # «En vivo» con cámara simulada · `camara` usa la cámara real (no guarda imágenes)
```
La cámara solo funciona en `localhost` o por HTTPS (exigencia del navegador).
`estimulo/okn.html` es el estímulo optocinético para el modo operador; es autocontenido.

## Estado
- Etapa 1 (hecha): carcasa + M1 cuestionario.
- Etapa 2 (hecha): M2 captura (autograbación guiada con estímulo, modo operador, importar video)
  + M3 análisis ocular en el dispositivo (MediaPipe Face Landmarker, local).

## Modo demostración (`#/demo`, `src/demo/`)
- `superposicion.js` (puro, probado en `tests/demo.superposicion.test.js`): por cuadro recibe iris, párpados, posición en grados y
  fases rápidas, y devuelve primitivas: recorte de los ojos estabilizado con los cantos, anillo del iris, cruz, estela de 0,5 s,
  flecha de fase lenta, destello de fase rápida (naranja, 150 ms), trazado de 3 s, lectura cada 0,5 s y banda inferior.
- «En vivo» (`vivo.js`): sobre la cámara; grados por diámetro del iris, sin calibrar: muestra, no mide.
- «Exportar video anotado» (`exportar.js`, `mp4.js`): sobre una captura analizada, MP4 H.264 1920×1080 con WebCodecs (Chrome de
  escritorio), con la marca de tiempo de cada cuadro original; los cuadros que la reproducción salte se buscan uno a uno.
  Más tres PNG de cuadros marcados y el CSV del tramo. Sin WebCodecs no exporta (no hay otra vía).
- Fuente IBM Plex Sans en `vendor/fuentes/` (OFL).

## M2/M3 — cómo funciona
- **Sincronía:** cada bloque del estímulo empieza con un destello blanco de 200 ms; M3 detecta los
  destellos en el brillo del video y los alinea con los t0 del protocolo (respaldo: reloj de la grabación).
- **Posición del ojo:** centro del iris (refinado por centroide de oscuridad dentro de la abertura
  palpebral) en un marco de la cabeza (similitud de Procrustes sobre 25 puntos rígidos).
- **Grados:** calibración lineal de 5 puntos; si falla, respaldo por diámetro del iris (11,7 mm).
- **Señal** (`src/m3/senal.js`, módulo puro): remuestreo uniforme, mediana-3, derivada de
  Savitzky-Golay, fases rápidas por umbral adaptativo, VFL = mediana de la fase lenta,
  ganancia de seguimiento por regresión. Probado con señales sintéticas de velocidad conocida.
- **Sin diagnóstico combinado:** la pantalla final muestra dos tarjetas separadas.

`vendor/` trae MediaPipe Tasks Vision 1.3.0 (Apache 2.0) y el modelo `face_landmarker.task` (float16),
para que funcione sin internet (ver `vendor/LEEME.txt`).

## M1 — fuentes
| Qué | Fuente |
|---|---|
| Pesos, condiciones y cortes | Supplementary Table S4 del paper O&N ON-26-496R1 (`002 - Super Preguntas Predictivas/ReviewCycle3/Envio3/Supplementary Tables/`), idéntica al «Manual de Sistema de Score» |
| Codificación de respuestas | Supplementary Tables S1 y S8 |
| Redacción y opciones | S8 y `Encuesta PerfilVertigo2016.pdf` |
| Lectura integrada y sugerencias | Manual, secciones 3–5 |

Decisiones de implementación (no definidas en las fuentes):
- La bandera central sigue S4 (5 elementos). El manual agrega «incompatibilidad entre perfiles» sin definición operativa: no se implementa.
- «Un score claramente domina» = un único score en nivel alto. Dos o más altos → coexistencia. Ninguno → no concluyente.
- Única lógica de salto: Q39 (período menstrual) solo si sexo = F. Q39 no puntúa.
- Se exige responder todos los ítems; no se recogen nombre, RUT ni los textos libres «¿Quiere añadir algún detalle?».
- La salida es «compatibilidad» baja/intermedia/alta, no probabilidad (Tabla 2: el score no está calibrado).

## Estructura
```
index.html, manifest.webmanifest, sw.js, icons/
src/app.js          carcasa: rutas, inicio, sesiones, pantalla final
src/store.js        almacenamiento local
src/m1/items.js     41 ítems
src/m1/score.js     motor del score (módulo puro)
src/m1/casos.js     casos de prueba con valores esperados calculados a mano
src/m1/ui.js        pantallas del cuestionario y del resultado
src/db.js           IndexedDB (capturas y análisis)
src/m2/             protocolo (puro), semáforo (puro), cámara, encuadre, estímulo, pantallas
src/m3/             senal, geometria, analisis (puros), detector, procesar, grafico, pantallas
estimulo/okn.html   estímulo optocinético autocontenido (modo operador)
vendor/             MediaPipe + modelo
tests/              pruebas automáticas; tests/sinteticos.js genera capturas simuladas
pruebas/            generador de video sintético (solo pruebas locales)
scripts/            pruebas en Chrome headless (cdp.mjs es un cliente mínimo de DevTools)
```
