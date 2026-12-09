// M2 — Cámara y grabación (navegador).

export async function abrirCamara({ frontal = true } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Este navegador no da acceso a la cámara (en el teléfono se necesita HTTPS).');
  }
  const pedir = (video) => navigator.mediaDevices.getUserMedia({ audio: false, video });
  const base = { facingMode: { ideal: frontal ? 'user' : 'environment' } };
  let stream;
  try {
    stream = await pedir({ ...base, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } });
  } catch (e) {
    if (e.name === 'NotAllowedError') throw new Error('Permiso de cámara denegado.');
    stream = await pedir(base);
  }
  const pista = stream.getVideoTracks()[0];
  return { stream, pista, ajustes: pista.getSettings(), capacidades: pista.getCapabilities?.() ?? null };
}

export function cerrarCamara(stream) {
  stream?.getTracks().forEach((t) => t.stop());
}

export function formatoGrabacion() {
  const candidatos = [
    'video/mp4;codecs=avc1.640028',
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  return candidatos.find((m) => window.MediaRecorder?.isTypeSupported?.(m)) ?? '';
}

export const extension = (mime) => (mime.includes('mp4') ? 'mp4' : 'webm');

/**
 * Grabador. iniciar() resuelve con performance.now() del evento «start», que es el cero
 * del reloj de la grabación. El desfase real con el primer cuadro se corrige después con
 * los destellos.
 */
export function crearGrabador(stream, { bitsPorSegundo = 8_000_000 } = {}) {
  const mime = formatoGrabacion();
  const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: bitsPorSegundo });
  const trozos = [];
  rec.ondataavailable = (e) => { if (e.data?.size) trozos.push(e.data); };
  return {
    mime: rec.mimeType || mime,
    iniciar() {
      return new Promise((res, rej) => {
        rec.onstart = () => res(performance.now());
        rec.onerror = (e) => rej(e.error ?? new Error('Error de grabación'));
        rec.start(1000);
      });
    },
    detener() {
      return new Promise((res) => {
        rec.onstop = () => res(new Blob(trozos, { type: rec.mimeType || mime || 'video/webm' }));
        if (rec.state !== 'inactive') rec.stop(); else res(new Blob(trozos, { type: rec.mimeType || mime }));
      });
    },
  };
}

/** Cuenta los cuadros que entrega la cámara (requestVideoFrameCallback) para medir los fps logrados. */
export function medidorFps(video) {
  let n = 0; let t0 = null; let t1 = null; let activo = false; let maxIntervalo = 0; let previo = null;
  const cb = (now, meta) => {
    if (!activo) return;
    const t = (meta.captureTime ?? meta.expectedDisplayTime ?? now) / 1000;
    if (t0 === null) t0 = t;
    if (previo !== null) maxIntervalo = Math.max(maxIntervalo, t - previo);
    previo = t; t1 = t; n++;
    video.requestVideoFrameCallback(cb);
  };
  return {
    disponible: 'requestVideoFrameCallback' in HTMLVideoElement.prototype,
    iniciar() { activo = true; if (this.disponible) video.requestVideoFrameCallback(cb); },
    detener() {
      activo = false;
      const dur = t1 !== null && t0 !== null ? t1 - t0 : 0;
      return { cuadros: n, fps: dur > 0 ? (n - 1) / dur : null, maxIntervaloMs: maxIntervalo * 1000 };
    },
  };
}

export function infoDispositivo(equipo) {
  return {
    equipo: equipo || null,
    userAgent: navigator.userAgent,
    plataforma: navigator.userAgentData?.platform ?? navigator.platform ?? null,
    movil: navigator.userAgentData?.mobile ?? /iPhone|Android/.test(navigator.userAgent),
    pantalla: { ancho: screen.width, alto: screen.height, dpr: window.devicePixelRatio },
    ventana: { ancho: window.innerWidth, alto: window.innerHeight },
  };
}

export function adivinarEquipo() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return (ua.match(/Android [^;]+; ([^;)]+)/)?.[1] ?? 'Android').trim();
  if (/Macintosh/.test(ua)) return 'Mac';
  return '';
}
