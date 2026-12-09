// IndexedDB: videos de las capturas y resultados del análisis. Solo en este dispositivo.
const NOMBRE = 'vertigoscope';
const VERSION = 1;
let dbp = null;

function abrir() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(NOMBRE, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('capturas')) db.createObjectStore('capturas', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('analisis')) db.createObjectStore('analisis', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

async function tx(almacen, modo, fn) {
  const db = await abrir();
  return new Promise((res, rej) => {
    const t = db.transaction(almacen, modo);
    const req = fn(t.objectStore(almacen));
    t.oncomplete = () => res(req?.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export const guardar = (almacen, obj) => tx(almacen, 'readwrite', (s) => s.put(obj));
export const leer = (almacen, id) => tx(almacen, 'readonly', (s) => s.get(id));
export const borrar = (almacen, id) => tx(almacen, 'readwrite', (s) => s.delete(id));
export const todos = (almacen) => tx(almacen, 'readonly', (s) => s.getAll());

/** Lista de capturas sin el video (más liviano). */
export async function listaCapturas() {
  const l = await todos('capturas');
  return l.map(({ video, ...resto }) => ({ ...resto, bytes: video?.size ?? 0 })).sort((a, b) => b.creado.localeCompare(a.creado));
}

export async function estimarUso() {
  if (!navigator.storage?.estimate) return null;
  const e = await navigator.storage.estimate();
  return { usado: e.usage, cuota: e.quota };
}
