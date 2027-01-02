const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_DURATION_SECONDS = 9 * 60;
const CHANNELS = ["Voz", "Batería", "Bajo", "Resto"];
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const state = { auth: null, file: null, job: null, busy: false, recovering: false, recoveryRun: 0 };

const el = (id) => document.getElementById(id);
const statusEl = el("salaSeparationStatus");
const startButton = el("salaSeparationStart");
const retryButton = el("salaSeparationRetry");
const fileInput = el("salaSeparationFile");

function status(message) {
  if (statusEl) statusEl.textContent = message;
}
function progress(value, visible = true) {
  const wrap = el("salaSeparationProgress");
  if (!wrap) return;
  wrap.hidden = !visible;
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  el("salaSeparationBar").style.width = pct + "%";
  el("salaSeparationPct").textContent = pct + "%";
}
function setBusy(value) {
  state.busy = value;
  startButton.disabled = value || !state.file || !state.auth;
  retryButton.disabled = value || !state.job || !state.auth;
}
function randomEssayId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, byte => alphabet[byte % alphabet.length]).join("");
}
function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, x => x.toString(16).padStart(2, "0")).join("");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
}
function safeSlug(value) {
  return String(value || "cancion").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 40) || "cancion";
}
function fileExtension(file) {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (["mp3", "m4a", "wav", "ogg", "webm"].includes(ext)) return ext;
  throw new Error("Formato no admitido. Usá MP3, M4A, WAV, OGG o WEBM.");
}
function contentType(file, ext) {
  if (file.type && ["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/wav", "audio/ogg", "audio/webm"].includes(file.type)) return file.type;
  return ({ mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", webm: "audio/webm" })[ext];
}
function readDuration(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement("audio");
    const timeout = setTimeout(() => finish(new Error("No se pudo leer la duración del audio.")), 15000);
    const finish = (error, value) => {
      clearTimeout(timeout);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      URL.revokeObjectURL(url);
      error ? reject(error) : resolve(value);
    };
    audio.preload = "metadata";
    audio.onloadedmetadata = () => Number.isFinite(audio.duration) && audio.duration > 0
      ? finish(null, audio.duration) : finish(new Error("El archivo no informa una duración válida."));
    audio.onerror = () => finish(new Error("Safari no pudo leer este archivo de audio."));
    audio.src = url;
  });
}
function apiConfig() {
  const config = window.I3D_CONFIG || {};
  const url = String(config.SUPABASE_URL || "").replace(/\/+$/, "");
  const key = String(config.SUPABASE_PUBLISHABLE_KEY || config.SUPABASE_ANON_KEY || "");
  if (!/^https:\/\//.test(url) || !key) throw new Error("La conexión LAB de SALA no está configurada.");
  return { url, key };
}
async function postFunction(name, payload) {
  const { url, key } = apiConfig();
  const headers = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_")) headers.Authorization = "Bearer " + key;
  const response = await fetch(url + "/functions/v1/" + name, {
    method: "POST", headers, body: JSON.stringify(payload), cache: "no-store"
  });
  let data = {};
  try { data = await response.json(); } catch (_) { /* respuesta no JSON */ }
  if (!response.ok) throw new Error(String(data.error || data.message || "Error HTTP " + response.status));
  return data;
}
async function uploadSigned(urlBase, path, token, file, mime) {
  const safePath = path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(urlBase + "/storage/v1/object/upload/sign/ensayos-privado/" + safePath + "?token=" + encodeURIComponent(token), {
    method: "PUT", headers: { "Content-Type": mime || file.type || "application/octet-stream" }, body: file
  });
  if (!response.ok) {
    let detail = "";
    try {
      const body = await response.json();
      detail = String(body.message || body.error || body.code || "").slice(0, 120);
    } catch (_) { /* respuesta no JSON */ }
    throw new Error("No se pudo subir el audio a Storage privado (HTTP " + response.status +
      (detail ? ": " + detail : "") + ").");
  }
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function rememberJob(job) {
  state.job = job;
  retryButton.hidden = !job;
  retryButton.disabled = state.busy || !job || !state.auth;
}
function statusLabel(job) {
  const labels = {
    authorized: "Trabajo autorizado; esperando al worker.",
    uploaded: "Audio recibido por el proveedor.",
    submitted: "Separación solicitada.",
    processing: "LALAL.AI está separando los canales.",
    downloading: "Descargando los cuatro canales.",
    persisted: "Guardando resultados privados.",
    provider_deleted: "Resultados guardados; cerrando tarea del proveedor.",
    completed: "Separación terminada."
  };
  return labels[job] || "Estado: " + String(job || "desconocido");
}

async function recoverExistingWork(auth) {
  if (!auth || (state.busy && !state.recovering)) return;
  const recoveryRun = ++state.recoveryRun;
  state.recovering = true;
  state.job = null;
  retryButton.hidden = true;
  setBusy(true);
  try {
    const response = await postFunction("sala-separation", {
      action: "recover",
      device_id: auth.deviceId,
      device_token: auth.deviceToken,
      pro_code: auth.proCode
    });
    if (state.auth !== auth || state.recoveryRun !== recoveryRun) return;
    const items = Array.isArray(response.items) ? response.items : [];
    const candidates = items.filter(item => {
      const topics = Array.isArray(item.ensayo?.temas) ? item.ensayo.temas : [];
      const validPaths = new Set(topics
        .filter(topic => topic?.storage_bucket === "ensayos-privado" && typeof topic.storage_path === "string")
        .map(topic => topic.storage_path));
      const matchingJobs = Array.isArray(item.jobs)
        ? item.jobs.filter(job => validPaths.has(job.source_path))
        : [];
      const markedTopic = topics.some(topic =>
        topic?.storage_bucket === "ensayos-privado" &&
        topic?.studio_source === "sala-pro-studio" &&
        typeof topic.storage_path === "string");
      return matchingJobs.length > 0 || markedTopic;
    });
    const item = candidates[0];
    if (!item?.ensayo?.id) {
      status("Banda PRO validada. No hay audios anteriores para recuperar; elegí una canción para comenzar.");
      return;
    }
    const ensayo = item.ensayo;
    const topics = Array.isArray(ensayo.temas) ? ensayo.temas : [];
    const validPaths = new Set(topics
      .filter(topic => topic?.storage_bucket === "ensayos-privado" && typeof topic.storage_path === "string")
      .map(topic => topic.storage_path));
    const existing = Array.isArray(item.jobs)
      ? item.jobs.filter(job => validPaths.has(job.source_path))[0] || null
      : null;
    const topic = existing
      ? topics.find(entry => entry?.storage_path === existing.source_path)
      : topics.find(entry => entry?.studio_source === "sala-pro-studio" &&
          entry?.storage_bucket === "ensayos-privado" && typeof entry.storage_path === "string");
    const job = {
      ensayoId: ensayo.id,
      sourcePath: existing?.source_path || topic?.storage_path || "",
      idempotencyKey: uuid(),
      fileName: topic?.nombre || topic?.titulo || ensayo.nombre || "Audio recuperado",
      jobId: existing?.id || null,
      recovered: true
    };
    if (!job.sourcePath) {
      status("Encontré el ensayo, pero no pude verificar la ruta del audio. No voy a volver a subirlo automáticamente.");
      return;
    }
    rememberJob(job);
    if (!existing) {
      status("Encontré el audio guardado en SALA, pero todavía no tiene un trabajo de separación. Podés reanudarlo sin volver a subir el archivo.");
      retryButton.hidden = false;
      return;
    }
    if (existing.status === "completed") {
      await showResults(job, auth);
      return;
    }
    status("Audio recuperado del servidor. " + statusLabel(existing.status) + " Podés consultar el estado sin volver a subirlo.");
    retryButton.hidden = false;
  } catch (error) {
    if (state.auth === auth && state.recoveryRun === recoveryRun) status("Banda PRO validada, pero no se pudo consultar la recuperación: " + (error?.message || "error desconocido"));
  } finally {
    if (state.auth === auth && state.recoveryRun === recoveryRun) {
      state.recovering = false;
      setBusy(false);
    }
  }
}

async function createOrResumeJob() {
  const job = state.job;
  const response = await postFunction("sala-separation", {
    action: "create",
    ensayo_id: job.ensayoId,
    device_id: state.auth.deviceId,
    device_token: state.auth.deviceToken,
    source_path: job.sourcePath,
    idempotency_key: job.idempotencyKey
  });
  if (!response.job || !response.job.id) throw new Error("El servidor no devolvió el identificador del trabajo.");
  job.jobId = response.job.id;
  rememberJob(job);
  return response;
}
async function showResults(job, auth = state.auth) {
  status("Separación terminada. Solicitando acceso privado a los cuatro canales…");
  const response = await postFunction("sala-separation", {
    action: "results", ensayo_id: job.ensayoId, job_id: job.jobId,
    device_id: auth.deviceId, device_token: auth.deviceToken
  });
  if (state.auth !== auth) return;
  if (!response.ready || !Array.isArray(response.files)) throw new Error("El servidor todavía no habilitó los cuatro resultados.");
  const byChannel = new Map(response.files.map(file => [file.channel, file.signedUrl]));
  if (CHANNELS.some(channel => !byChannel.get(channel))) throw new Error("Falta uno de los cuatro canales esperados.");
  status("Cargando Voz, Batería, Bajo y Resto en la consola…");
  const loaded = await window.i3dSeparador.loadStems(
    CHANNELS.map(channel => byChannel.get(channel)),
    { id: job.jobId, name: job.fileName || "Canción separada" }
  );
  if (state.auth !== auth) return;
  if (!loaded || !loaded.ok) throw new Error(loaded?.mensaje || "La consola no pudo abrir los cuatro canales.");
  progress(100);
  status("Listo: Voz, Batería, Bajo y Resto están cargados en la consola.");
  retryButton.hidden = true;
}
async function pollJob(job) {
  for (let attempt = 0; attempt < 90; attempt++) {
    const response = await postFunction("sala-separation", {
      action: "status", ensayo_id: job.ensayoId, job_id: job.jobId,
      device_id: state.auth.deviceId, device_token: state.auth.deviceToken
    });
    const current = response.job?.status;
    status(statusLabel(current));
    const percent = ({ authorized: 5, uploaded: 20, submitted: 30, processing: 45, downloading: 70, persisted: 88, provider_deleted: 96, completed: 100 })[current] || 10;
    progress(percent);
    if (current === "completed") return showResults(job);
    if (current === "failed" || current === "upload_review") {
      throw new Error(current === "upload_review"
        ? "El proveedor no confirmó la carga. El trabajo quedó detenido para revisión segura; no se repetirá la subida automáticamente."
        : "El trabajo terminó con error: " + String(response.job.error_code || "separation_failed"));
    }
    await wait(2500);
  }
  status("El trabajo sigue pendiente. Podés volver a consultar sin volver a subir el audio.");
  retryButton.hidden = false;
}
async function startSeparation() {
  if (!state.auth) throw new Error("Abrí Studio desde SALA con tu Banda PRO activa.");
  const file = state.file;
  if (!file) throw new Error("Primero elegí una canción.");
  if (file.size < 1 || file.size > MAX_FILE_BYTES) throw new Error("El audio debe pesar hasta 50 MB.");
  const ext = fileExtension(file);
  const mime = contentType(file, ext);
  const duration = await readDuration(file);
  if (duration > MAX_DURATION_SECONDS + 3) throw new Error("La canción supera el máximo actual de 9 minutos.");
  const ensayoId = randomEssayId();
  const path = ensayoId + "/001-" + safeSlug(file.name.replace(/\.[^.]+$/, "")) + "." + ext;
  const seconds = Math.max(1, Math.round(duration));
  const topic = {
    n: 1, nombre: file.name.slice(0, 60), inicio: 0, fin: seconds,
    storage_path: path, storage_bucket: "ensayos-privado", tipo: mime, notas: [],
    studio_source: "sala-pro-studio"
  };
  const metadata = {
    nombre: file.name.replace(/\.[^.]+$/, "").slice(0, 120) || "Canción",
    fecha: new Date().toISOString(), duracion: seconds, temas: [topic], codigo_pro: state.auth.proCode
  };
  status("Solicitando autorización de subida privada…");
  progress(2);
  const prepared = await postFunction("sala-storage", {
    action: "prepare", ensayoId, files: [{ path, contentType: mime, size: file.size }],
    device_id: state.auth.deviceId, device_token: state.auth.deviceToken,
    codigo_pro: state.auth.proCode, metadata
  });
  if (prepared.plan !== "pro" || !Array.isArray(prepared.uploads) || prepared.uploads.length !== 1) {
    throw new Error("El servidor no confirmó la autorización Banda PRO.");
  }
  status("Subiendo canción a Storage privado…");
  progress(12);
  const { url } = apiConfig();
  await uploadSigned(url, path, prepared.uploads[0].token, file, mime);
  progress(35);
  status("Verificando audio y creando el ensayo privado…");
  await postFunction("sala-storage", { action: "finalize", sessionId: prepared.sessionId });
  const job = { ensayoId, sourcePath: path, idempotencyKey: uuid(), fileName: file.name };
  rememberJob(job);
  const created = await createOrResumeJob();
  progress(40);
  if (created.worker_dispatch !== "scheduled") {
    status("Audio guardado y trabajo creado en LAB. El worker está deshabilitado por seguridad: todavía no se llamó a LALAL.AI ni se consumieron minutos.");
    retryButton.hidden = false;
    return;
  }
  status("Trabajo enviado al worker. Consultando progreso…");
  await pollJob(job);
}

fileInput?.addEventListener("change", () => {
  const file = fileInput.files?.[0] || null;
  state.file = file;
  el("salaSeparationFileName").textContent = file ? file.name + " · " + (file.size / 1048576).toFixed(1) + " MB" : "Ningún archivo seleccionado";
  setBusy(state.recovering);
});
startButton?.addEventListener("click", async () => {
  if (state.busy) return;
  setBusy(true);
  try { await startSeparation(); }
  catch (error) { status("No se pudo iniciar la separación: " + (error?.message || "error desconocido")); retryButton.hidden = !state.job; }
  finally { setBusy(false); }
});
retryButton?.addEventListener("click", async () => {
  if (!state.job || state.busy || !state.auth) return;
  setBusy(true);
  try {
    if (state.job.jobId) {
      const current = await postFunction("sala-separation", {
        action: "status", ensayo_id: state.job.ensayoId, job_id: state.job.jobId,
        device_id: state.auth.deviceId, device_token: state.auth.deviceToken
      });
      if (current.job?.status === "completed") return await showResults(state.job);
      status("Estado del trabajo recuperado: " + statusLabel(current.job?.status));
      return;
    }
    const created = await createOrResumeJob();
    if (created.worker_dispatch !== "scheduled") {
      const current = await postFunction("sala-separation", {
        action: "status", ensayo_id: state.job.ensayoId, job_id: state.job.jobId,
        device_id: state.auth.deviceId, device_token: state.auth.deviceToken
      });
      if (current.job?.status === "completed") return await showResults(state.job);
      status("Estado del trabajo: " + String(current.job?.status || "no disponible") +
        ". El worker continúa deshabilitado en LAB; no se llamó a LALAL.AI.");
      return;
    }
    status("Reanudando consulta del trabajo…");
    await pollJob(state.job);
  } catch (error) { status("No se pudo consultar el trabajo: " + (error?.message || "error desconocido")); }
  finally { setBusy(false); }
});

window.addEventListener("message", event => {
  if (event.source !== window.parent || event.origin !== window.location.origin) return;
  const data = event.data;
  if (!data || data.type !== "I3DNUT_SALA_PRO_AUTH") return;
  if (typeof data.deviceId !== "string" || !/^cel-[A-Za-z0-9]{20}$/.test(data.deviceId) ||
      typeof data.deviceToken !== "string" || !/^[a-f0-9]{64}$/.test(data.deviceToken) ||
      typeof data.proCode !== "string" || !/^[A-Z0-9-]{4,40}$/i.test(data.proCode)) {
    status("No se pudo validar la sesión Banda PRO. Cerrá Studio y volvé a entrar desde SALA.");
    return;
  }
  state.auth = { deviceId: data.deviceId, deviceToken: data.deviceToken, proCode: data.proCode.toUpperCase() };
  status("Banda PRO validada. Buscando audios y trabajos anteriores…");
  void recoverExistingWork(state.auth);
});
if (window.parent === window) status("Para usar la separación PRO, abrí Studio desde SALA con Banda PRO activa.");
