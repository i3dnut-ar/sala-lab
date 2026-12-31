import { withSupabase } from "npm:@supabase/server@1";
import { createToneFixtureWav, isValidFixtureIdempotencyKey, validateFixtureCleanupPaths } from "./fixture_logic.ts";
// Browser-callable LAB fixture endpoint. Device credentials authorize the creator;
// service-role remains server-side and is never sent to the browser.

const LAB_HOST = "vajuymdinxiykycvmvmy.supabase.co";
const BUCKET = "ensayos-privado";
const CHANNELS = ["voz", "bateria", "bajo", "resto"] as const;
const LIVE_FLAGS = ["SALA_WORKER_DISPATCH_ENABLED", "SALA_LALAL_LIVE_ENABLED"] as const;
const isAllowedOrigin = (origin: string | null) =>
  !origin || origin === "https://i3dnut-ar.github.io" ||
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
const cors = (origin: string | null) => ({
  ...(origin && isAllowedOrigin(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
});
const json = (status: number, body: Record<string, unknown>, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" } });
const validId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9]{16}$/.test(value);
const validDevice = (value: unknown): value is string => typeof value === "string" && /^cel-[A-Za-z0-9]{20}$/.test(value);
const validToken = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const validJobId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
function isLab() {
  try { return new URL(Deno.env.get("SUPABASE_URL") ?? "").hostname === LAB_HOST; }
  catch { return false; }
}

Deno.serve(withSupabase({ auth: "publishable", cors: "disabled" }, async (req, ctx) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    if (origin && !isAllowedOrigin(origin)) return new Response(null, { status: 403 });
    return new Response("ok", { headers: cors(origin) });
  }
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, origin);
  if (origin && !isAllowedOrigin(origin)) return json(403, { error: "origin_not_allowed" }, origin);
  if (!isLab()) return json(404, { error: "lab_project_only" }, origin);
  if (Deno.env.get("SALA_UI_FIXTURE_TEST_ENABLED") !== "true") return json(404, { error: "fixture_harness_disabled" }, origin);
  if (LIVE_FLAGS.some(name => Deno.env.get(name) === "true")) return json(423, { error: "live_processing_flags_must_remain_disabled" }, origin);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(400, { error: "invalid_json" }, origin); }
  const ensayoId = body.ensayo_id, deviceId = body.device_id, deviceToken = body.device_token;
  if (!validId(ensayoId) || !validDevice(deviceId) || !validToken(deviceToken)) {
    return json(400, { error: "invalid_device_credentials" }, origin);
  }

  const admin = ctx.supabaseAdmin;
  const tokenHash = await sha256Hex(deviceToken);
  const { data: registered, error: credentialError } = await admin.from("sala_push_devices")
    .select("device_id").eq("device_id", deviceId).eq("token_hash", tokenHash).maybeSingle();
  if (credentialError || !registered) return json(403, { error: "device_unauthorized" }, origin);
  const { data: ensayo, error: ensayoError } = await admin.from("ensayos")
    .select("id,owner_device_id,codigo_pro,expira").eq("id", ensayoId).maybeSingle();
  if (ensayoError || !ensayo) return json(404, { error: "ensayo_not_found" }, origin);
  if (ensayo.owner_device_id !== deviceId) return json(403, { error: "creator_device_required" }, origin);
  if (!ensayo.codigo_pro) return json(403, { error: "pro_required" }, origin);
  const { data: pro, error: proError } = await admin.from("codigos_pro")
    .select("activo,vencimiento,dispositivos").eq("codigo", ensayo.codigo_pro).maybeSingle();
  if (proError || !pro || pro.activo !== true ||
    (pro.vencimiento && pro.vencimiento < new Date().toISOString().slice(0, 10)) ||
    !Array.isArray(pro.dispositivos) || !pro.dispositivos.includes(deviceId)) {
    return json(403, { error: "pro_inactive" }, origin);
  }
  if (ensayo.expira && new Date(ensayo.expira).getTime() <= Date.now()) return json(410, { error: "ensayo_expired" }, origin);

  if (body.action === "create") {
    const idempotencyKey = body.idempotency_key;
    if (!isValidFixtureIdempotencyKey(idempotencyKey)) return json(400, { error: "invalid_idempotency_key" }, origin);

    const findExisting = async () => {
      const { data, error } = await admin.from("sala_separation_jobs")
        .select("id,ensayo_id,owner_device_id,status,recovery_test_fixture,result_paths")
        .eq("owner_device_id", deviceId).eq("idempotency_key", idempotencyKey).maybeSingle();
      if (error) throw new Error("fixture_idempotency_lookup_failed");
      return data;
    };
    const existingResponse = (job: any) => {
      if (!job || job.ensayo_id !== ensayoId || job.recovery_test_fixture !== true ||
          job.owner_device_id !== deviceId || job.status !== "completed") {
        return json(409, { error: "fixture_idempotency_key_conflict" }, origin);
      }
      const existingPaths = job.result_paths && typeof job.result_paths === "object"
        ? Object.values(job.result_paths) : [];
      if (!validateFixtureCleanupPaths(job.id, existingPaths)) {
        return json(409, { error: "fixture_existing_paths_invalid" }, origin);
      }
      return json(200, {
        ok: true, job: { id: job.id, status: job.status }, channels: ["Voz", "Batería", "Bajo", "Resto"],
        duration_seconds: 2, fixture: true, reused: true, provider_called: false, minutes_charged: 0,
      }, origin);
    };

    try {
      const existing = await findExisting();
      if (existing) return existingResponse(existing);
    } catch (error) {
      return json(500, { error: error instanceof Error ? error.message : "fixture_idempotency_lookup_failed" }, origin);
    }

    const jobId = crypto.randomUUID();
    const paths = {
      "Voz": `separaciones/${jobId}/voz.audio`,
      "Batería": `separaciones/${jobId}/bateria.audio`,
      "Bajo": `separaciones/${jobId}/bajo.audio`,
      "Resto": `separaciones/${jobId}/resto.audio`,
    };
    const frequencies = [220, 330, 440, 550];
    const uploaded: string[] = [];
    try {
      for (let i = 0; i < CHANNELS.length; i++) {
        const path = paths[Object.keys(paths)[i] as keyof typeof paths];
        const { error } = await admin.storage.from(BUCKET).upload(path, createToneFixtureWav(frequencies[i]), {
          contentType: "audio/wav", upsert: false,
        });
        if (error) throw new Error("fixture_storage_write_failed");
        uploaded.push(path);
      }
      const { error } = await admin.from("sala_separation_jobs").insert({
        id: jobId, ensayo_id: ensayoId, owner_device_id: deviceId,
        idempotency_key: idempotencyKey, source_bucket: BUCKET,
        source_path: `ui-fixture/${jobId}/generated.wav`, source_duration_seconds: 2,
        requested_stems: ["vocals", "drum", "bass"], provider: "lalal_ai",
        status: "completed", estimated_api_minutes: 0, actual_api_minutes: 0,
        result_paths: paths, completed_at: new Date().toISOString(), recovery_test_fixture: true,
      });
      if (error) throw new Error("fixture_job_create_failed");
    } catch (error) {
      if (uploaded.length) await admin.storage.from(BUCKET).remove(uploaded);
      // A concurrent retry may have won the unique (owner_device_id,idempotency_key) insert.
      try {
        const existing = await findExisting();
        if (existing) return existingResponse(existing);
      } catch { /* preserve the original create failure */ }
      return json(500, { error: error instanceof Error ? error.message : "fixture_create_failed" }, origin);
    }
    return json(201, { ok: true, job: { id: jobId, status: "completed" }, channels: ["Voz", "Batería", "Bajo", "Resto"], duration_seconds: 2, fixture: true, reused: false, provider_called: false, minutes_charged: 0 }, origin);
  }

  if (body.action === "cleanup") {
    const jobId = body.job_id;
    if (!validJobId(jobId)) return json(400, { error: "invalid_job_id" }, origin);
    const { data: job, error } = await admin.from("sala_separation_jobs")
      .select("id,owner_device_id,recovery_test_fixture,result_paths").eq("id", jobId).maybeSingle();
    if (error || !job || job.recovery_test_fixture !== true || job.owner_device_id !== deviceId) {
      return json(404, { error: "fixture_job_not_found" }, origin);
    }
    const paths = job.result_paths && typeof job.result_paths === "object" ? Object.values(job.result_paths) : [];
    if (!validateFixtureCleanupPaths(jobId, paths)) return json(409, { error: "fixture_paths_invalid" }, origin);
    const { error: storageError } = await admin.storage.from(BUCKET).remove(paths as string[]);
    if (storageError) return json(500, { error: "fixture_storage_cleanup_failed" }, origin);
    const { error: deleteError } = await admin.from("sala_separation_jobs").delete()
      .eq("id", jobId).eq("owner_device_id", deviceId).eq("recovery_test_fixture", true);
    if (deleteError) return json(500, { error: "fixture_job_cleanup_failed" }, origin);
    return json(200, { ok: true, cleaned: true, job_id: jobId }, origin);
  }

  return json(400, { error: "unsupported_action" }, origin);
}));
