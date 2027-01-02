// i3dNut SALA PRO — autorización y registro de trabajos de separación.
// LAB only. Este primer corte NO llama a LALAL.AI ni consume minutos.
import { withSupabase } from "npm:@supabase/server@1";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { dispatchSeparationWorker } from "./worker_dispatch.ts";
import { expectedResultPath, ownsJob, validateResultPaths } from "./results_guard.ts";
import { buildRecoveryItems, verifyRecoveryItems, type RecoveryEssay, type RecoveryJob } from "./recovery.ts";
import { canRebindRecoveryCredential } from "./recovery_auth.ts";
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };
const BUCKET = "ensayos-privado";
const DEFAULT_STEMS = ["vocals", "drum", "bass"];
const MAX_TOPIC_SECONDS = 9 * 60;
const isAllowedOrigin = (origin: string | null) =>
  !origin || origin === "https://i3dnut-ar.github.io" ||
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
const cors = (origin: string | null) => ({
  ...(origin && isAllowedOrigin(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
});
const reply = (status: number, body: Record<string, unknown>, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" } });
const fail = (status: number, error: string, origin: string | null) => reply(status, { error }, origin);
const validDevice = (v: unknown): v is string => typeof v === "string" && /^cel-[A-Za-z0-9]{20}$/.test(v);
const validToken = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const validEnsayoId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9]{16}$/.test(v);
const validUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
async function authenticateCreator(db: any, ensayoId: string, deviceId: string, deviceToken: string) {
  const tokenHash = await sha256Hex(deviceToken);
  const { data: registered, error: credentialError } = await db.from("sala_push_devices")
    .select("device_id").eq("device_id", deviceId).eq("token_hash", tokenHash).maybeSingle();
  if (credentialError || !registered) return { ok: false as const, reason: "device_unauthorized" };
  const { data: ensayo, error: ensayoError } = await db.from("ensayos")
    .select("id, owner_device_id, codigo_pro, expira, temas").eq("id", ensayoId).maybeSingle();
  if (ensayoError || !ensayo) return { ok: false as const, reason: "ensayo_not_found" };
  if (ensayo.owner_device_id !== deviceId) return { ok: false as const, reason: "creator_device_required" };
  if (!ensayo.codigo_pro) return { ok: false as const, reason: "pro_required" };
  const { data: proCode, error: proError } = await db.from("codigos_pro")
    .select("codigo, activo, vencimiento, dispositivos").eq("codigo", ensayo.codigo_pro).maybeSingle();
  if (proError || !proCode || proCode.activo !== true ||
      (proCode.vencimiento && proCode.vencimiento < new Date().toISOString().slice(0, 10)) ||
      !Array.isArray(proCode.dispositivos) || !proCode.dispositivos.includes(deviceId)) {
    return { ok: false as const, reason: "pro_inactive" };
  }
  if (ensayo.expira && new Date(ensayo.expira).getTime() <= Date.now()) return { ok: false as const, reason: "ensayo_expired" };
  return { ok: true as const, ensayo };
}
function findTopic(temas: unknown, path: string) {
  if (!Array.isArray(temas)) return null;
  return temas.find((topic: any) => topic && topic.storage_bucket === BUCKET && topic.storage_path === path) || null;
}

async function privateObjectExists(db: any, path: string): Promise<boolean> {
  if (typeof path !== "string" || path.length > 300 || path.includes("..")) return false;
  const separator = path.lastIndexOf("/");
  if (separator <= 0 || separator === path.length - 1) return false;
  const folder = path.slice(0, separator);
  const filename = path.slice(separator + 1);
  const { data, error } = await db.storage.from(BUCKET).list(folder, {
    limit: 100,
    search: filename,
  });
  if (error) throw new Error("recovery_storage_lookup_failed");
  return Array.isArray(data) && data.some((entry: any) => entry?.name === filename);
}

function scheduleWorkerDispatch(jobId: string): boolean {
  if (
    Deno.env.get("SALA_WORKER_DISPATCH_ENABLED") !== "true" ||
    Deno.env.get("SALA_LALAL_LIVE_ENABLED") !== "true"
  ) return false;

  EdgeRuntime.waitUntil(
    dispatchSeparationWorker(jobId, { getEnv: name => Deno.env.get(name) ?? undefined })
      .then(result => {
        if (result.state !== "dispatched") {
          // Never log request headers, keys, provider payloads, or response bodies.
          console.warn("sala worker dispatch did not complete", { job_id: jobId, state: result.state });
        }
      })
      .catch(() => console.warn("sala worker dispatch failed", { job_id: jobId }))
  );
  return true;
}
Deno.serve(withSupabase({ auth: "publishable", cors: "disabled" }, async (req, ctx) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    if (origin && !isAllowedOrigin(origin)) return new Response(null, { status: 403 });
    return new Response("ok", { headers: cors(origin) });
  }
  if (req.method !== "POST") return fail(405, "method_not_allowed", origin);
  if (origin && !isAllowedOrigin(origin)) return fail(403, "origin_not_allowed", origin);
  const db = ctx.supabaseAdmin;
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail(400, "invalid_json", origin); }
  try {
    const action = body.action, ensayoId = body.ensayo_id, deviceId = body.device_id, deviceToken = body.device_token;
    if (action === "recover") {
      const proCodeValue = typeof body.pro_code === "string" ? body.pro_code.trim().toUpperCase() : "";
      if (!validDevice(deviceId) || !validToken(deviceToken) ||
          !/^[A-Z0-9-]{4,40}$/.test(proCodeValue)) {
        return fail(400, "invalid_device_credentials", origin);
      }

      // The installed PWA can retain DEVICE_ID while its local push token is
      // regenerated (e.g. after storage reset). Re-bind only when the supplied
      // active PRO code already lists this exact device. Never add a device here.
      const { data: proCode, error: proError } = await db.from("codigos_pro")
        .select("activo,vencimiento,dispositivos").eq("codigo", proCodeValue).maybeSingle();
      if (proError || !proCode || !canRebindRecoveryCredential(proCode, deviceId)) {
        return fail(403, "device_unauthorized", origin);
      }
      const tokenHash = await sha256Hex(deviceToken);
      const { error: credentialError } = await db.from("sala_push_devices").upsert({
        device_id: deviceId, token_hash: tokenHash, updated_at: new Date().toISOString(),
      }, { onConflict: "device_id" });
      if (credentialError) return fail(503, "device_credential_refresh_failed", origin);

      const essays: any[] = [];
      const pageSize = 250;
      for (let offset = 0; ; offset += pageSize) {
        const { data: page, error: essaysError } = await db.from("ensayos")
          .select("id,nombre,fecha,duracion,temas,codigo_pro,expira,owner_device_id")
          .eq("owner_device_id", deviceId).not("codigo_pro", "is", null)
          .order("fecha", { ascending: false }).range(offset, offset + pageSize - 1);
        if (essaysError) return fail(500, "recovery_lookup_failed", origin);
        essays.push(...(page || []));
        if (!page || page.length < pageSize) break;
      }

      const authorizedEssays: RecoveryEssay[] = [];
      const jobsByEssay = new Map<string, RecoveryJob[]>();
      for (const essay of (essays || []) as any[]) {
        const owner = await authenticateCreator(db, essay.id, deviceId, deviceToken);
        if (!owner.ok) continue;
        authorizedEssays.push({
          id: essay.id, nombre: essay.nombre, fecha: essay.fecha,
          duracion: essay.duracion, temas: essay.temas,
        });
        const { data: jobs, error: jobsError } = await db.from("sala_separation_jobs")
          .select("id,ensayo_id,source_path,status,error_code,created_at,updated_at,completed_at")
          .eq("owner_device_id", deviceId).eq("ensayo_id", essay.id)
          .order("created_at", { ascending: false }).limit(5);
        if (jobsError) return fail(500, "recovery_jobs_lookup_failed", origin);
        jobsByEssay.set(essay.id, (jobs || []) as RecoveryJob[]);
      }
      const candidates = buildRecoveryItems(authorizedEssays, jobsByEssay);
      const items = await verifyRecoveryItems(candidates, path => privateObjectExists(db, path));
      return reply(200, { ok: true, items }, origin);
    }
    if (!validEnsayoId(ensayoId) || !validDevice(deviceId) || !validToken(deviceToken)) return fail(400, "invalid_device_credentials", origin);
    const auth = await authenticateCreator(db, ensayoId, deviceId, deviceToken);
    if (!auth.ok) {
      const status = auth.reason === "ensayo_not_found" ? 404 :
        auth.reason === "creator_device_required" || auth.reason === "device_unauthorized" ? 403 :
        auth.reason === "ensayo_expired" ? 410 : 403;
      return fail(status, auth.reason, origin);
    }
    if (action === "create") {
      const sourcePath = body.source_path, idempotencyKey = body.idempotency_key;
      if (typeof sourcePath !== "string" || sourcePath.length > 300 || sourcePath.includes("..") || !validUuid(idempotencyKey)) return fail(400, "invalid_job_request", origin);
      const topic = findTopic(auth.ensayo.temas, sourcePath);
      if (!topic) return fail(404, "source_not_in_ensayo", origin);
      const start = Number(topic.inicio), end = Number(topic.fin), duration = end - start;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || duration <= 0 || duration > MAX_TOPIC_SECONDS + 3) return fail(422, "source_duration_invalid", origin);
      const selectFields = "id, ensayo_id, source_path, source_duration_seconds, requested_stems, status, estimated_api_minutes, created_at";
      // Reconciliar por ensayo + archivo antes de usar la clave del cliente:
      // si el iframe se cerró después de crear el job pero antes de recibir la
      // respuesta, un reintento no debe crear un segundo trabajo.
      const { data: sameSource, error: sameSourceError } = await db.from("sala_separation_jobs").select(selectFields)
        .eq("owner_device_id", deviceId).eq("ensayo_id", ensayoId).eq("source_path", sourcePath)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (sameSourceError) return fail(500, "job_lookup_failed", origin);
      if (sameSource) {
        const workerDispatch = scheduleWorkerDispatch(sameSource.id);
        return reply(200, {
          ok: true, job: sameSource, reused: true, provider_called: false, minutes_charged: 0,
          worker_dispatch: workerDispatch ? "scheduled" : "disabled",
        }, origin);
      }
      const { data: existing, error: existingError } = await db.from("sala_separation_jobs").select(selectFields)
        .eq("owner_device_id", deviceId).eq("idempotency_key", idempotencyKey).maybeSingle();
      if (existingError) return fail(500, "job_lookup_failed", origin);
      if (existing) {
        if (existing.ensayo_id !== ensayoId || existing.source_path !== sourcePath) return fail(409, "idempotency_key_conflict", origin);
        const workerDispatch = scheduleWorkerDispatch(existing.id);
        return reply(200, {
          ok: true, job: existing, reused: true, provider_called: false, minutes_charged: 0,
          worker_dispatch: workerDispatch ? "scheduled" : "disabled",
        }, origin);
      }
      const estimatedMinutes = Math.round((duration / 60) * DEFAULT_STEMS.length * 1000) / 1000;
      const { data: job, error: insertError } = await db.from("sala_separation_jobs").insert({
        ensayo_id: ensayoId, owner_device_id: deviceId, idempotency_key: idempotencyKey,
        source_bucket: BUCKET, source_path: sourcePath, source_duration_seconds: duration,
        requested_stems: DEFAULT_STEMS, provider: "lalal_ai", status: "authorized",
        estimated_api_minutes: estimatedMinutes,
      }).select(selectFields).single();
      if (insertError) {
        if (insertError.code === "23505") {
          const { data: raced } = await db.from("sala_separation_jobs").select(selectFields)
            .eq("owner_device_id", deviceId).eq("idempotency_key", idempotencyKey).maybeSingle();
          if (raced && raced.ensayo_id === ensayoId && raced.source_path === sourcePath) {
            const workerDispatch = scheduleWorkerDispatch(raced.id);
            return reply(200, {
              ok: true, job: raced, reused: true, provider_called: false, minutes_charged: 0,
              worker_dispatch: workerDispatch ? "scheduled" : "disabled",
            }, origin);
          }
          return fail(409, "idempotency_key_conflict", origin);
        }
        return fail(500, "job_create_failed", origin);
      }
      const workerDispatch = scheduleWorkerDispatch(job.id);
      return reply(201, {
        ok: true, job, reused: false, provider_called: false, minutes_charged: 0,
        worker_dispatch: workerDispatch ? "scheduled" : "disabled",
      }, origin);
    }
    if (action === "results") {
      const jobId = body.job_id;
      if (!validUuid(jobId)) return fail(400, "invalid_job_id", origin);
      const { data: job, error } = await db.from("sala_separation_jobs")
        .select("id, owner_device_id, ensayo_id, status, result_paths, error_code, completed_at")
        .eq("id", jobId).eq("owner_device_id", deviceId).eq("ensayo_id", ensayoId).maybeSingle();
      if (error) return fail(500, "job_results_unavailable", origin);
      if (!job) return fail(404, "job_not_found", origin);
      if (!ownsJob(job, deviceId, ensayoId)) return fail(404, "job_not_found", origin);
      if (job.status !== "completed") return reply(200, { ok: true, ready: false, status: job.status, error_code: job.error_code ?? null }, origin);
      const paths = job.result_paths && typeof job.result_paths === "object" ? job.result_paths as Record<string, unknown> : {};
      if (!validateResultPaths(jobId, paths)) return fail(409, "result_paths_invalid", origin);
      const files: Array<{ channel: string; signedUrl: string }> = [];
      for (const channel of ["Voz", "Batería", "Bajo", "Resto"] as const) {
        const exactPath = expectedResultPath(jobId, channel);
        const { data, error: signError } = await db.storage.from(BUCKET).createSignedUrl(exactPath, 600);
        if (signError || !data?.signedUrl) return fail(503, "result_signing_failed", origin);
        files.push({ channel, signedUrl: data.signedUrl });
      }
      return reply(200, { ok: true, ready: true, status: "completed", files, expires_in: 600 }, origin);
    }
    if (action === "status") {
      const jobId = body.job_id;
      if (!validUuid(jobId)) return fail(400, "invalid_job_id", origin);
      const { data: job, error } = await db.from("sala_separation_jobs")
        .select("id, owner_device_id, ensayo_id, source_path, source_duration_seconds, requested_stems, status, estimated_api_minutes, actual_api_minutes, error_code, created_at, updated_at, completed_at")
        .eq("id", jobId).eq("owner_device_id", deviceId).eq("ensayo_id", ensayoId).maybeSingle();
      if (error) return fail(500, "job_status_unavailable", origin);
      if (!ownsJob(job, deviceId, ensayoId)) return fail(404, "job_not_found", origin);
      return reply(200, { ok: true, job, provider_called: false, minutes_charged: 0 }, origin);
    }
    return fail(400, "unsupported_action", origin);
  } catch (error) {
    console.error("sala-separation failure", error instanceof Error ? error.message : "unknown");
    return fail(500, "internal_error", origin);
  }
}));
