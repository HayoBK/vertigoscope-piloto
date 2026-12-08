// Almacenamiento local (solo en este dispositivo). Nada se envía a ningún servidor.
// Etapa 1: localStorage para las sesiones del cuestionario. Los videos (etapa 2)
// irán a IndexedDB.

const K_SESIONES = 'vs.sesiones.v1';
const K_ACTUAL = 'vs.actual.v1';

function leer(k, def) {
  try {
    const t = localStorage.getItem(k);
    return t ? JSON.parse(t) : def;
  } catch {
    return def;
  }
}

function escribir(k, v) {
  localStorage.setItem(k, JSON.stringify(v));
}

export function sesiones() {
  return leer(K_SESIONES, []);
}

export function sesion(id) {
  return sesiones().find((s) => s.id === id) ?? null;
}

export function guardarSesion(s) {
  const lista = sesiones().filter((x) => x.id !== s.id);
  lista.unshift({ ...s, actualizado: new Date().toISOString() });
  escribir(K_SESIONES, lista);
  return s;
}

export function borrarSesion(id) {
  escribir(K_SESIONES, sesiones().filter((s) => s.id !== id));
  if (actualId() === id) fijarActual(null);
}

export function borrarTodo() {
  localStorage.removeItem(K_SESIONES);
  localStorage.removeItem(K_ACTUAL);
}

export function actualId() {
  return leer(K_ACTUAL, null);
}

export function fijarActual(id) {
  if (id) escribir(K_ACTUAL, id);
  else localStorage.removeItem(K_ACTUAL);
}

export function nuevaSesion({ participante, edad, sexo, origen = 'cuestionario' }) {
  const ahora = new Date();
  const id = `${participante || 'anon'}_${ahora.toISOString().replace(/[-:T]/g, '').slice(0, 14)}`;
  const s = {
    id,
    creado: ahora.toISOString(),
    origen,
    participante,
    respuestas: { edad, sexo },
    m1: null, // resultado del cuestionario, al terminar
    ocular: null, // etapa 2
  };
  guardarSesion(s);
  fijarActual(id);
  return s;
}

export function descargarJSON(nombre, datos) {
  const blob = new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
