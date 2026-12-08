# VertigoScope · piloto

Demostrador de investigación del proyecto FONDEF IDeA I+D 2027. **No es un dispositivo médico.**
Solo para voluntarios adultos sanos. Código desechable; la app definitiva será nativa.
Especificación: `Hilos/H5_PoC/ESPEC_PILOTO_APP.md` (carpeta del proyecto en OneDrive).

App web de una página, instalable (PWA), sin servidor ni dependencias. Todo se guarda en el
dispositivo (localStorage); nada sale del teléfono. `datos/` está en `.gitignore`.

## Uso
```
npm run serve        # http://localhost:8080
npm test             # pruebas de M1 (node --test, sin dependencias)
node scripts/capturas.mjs http://localhost:8080 ./capturas   # prueba de punta a punta + capturas (Chrome)
```

## Estado
- Etapa 1 (hecha): carcasa + M1 cuestionario.
- Etapa 2 (pendiente): M2 captura guiada + M3 análisis ocular.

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
tests/              pruebas automáticas
scripts/capturas.mjs
```
