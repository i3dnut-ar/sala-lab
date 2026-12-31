import { withSupabase } from "npm:@supabase/server@1";
import { createToneFixtureWav, isValidFixtureIdempotencyKey, validateFixtureCleanupPaths } from "./fixture_logic.ts";
import { guardFixtureRequest } from "./fixture_request_guard.ts";
import { classifyExistingFixture, cleanupFixtureResources, fixtureAuthorizationError, recoverConcurrentFixtureCreate } from "./fixture_service.ts";
// Browser-callable LAB fixture endpoint. Device credentials authorize the creator;
// service-role remains server-side and is never sent to the browser.

const BUCKET = "ensayos-privado";
const CHANNELS = ["voz", "bateria", "bajo", "resto"] as const;
const validId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9]{16}$/.test(value);
const validDevice = (value: unknown): value is string => typeof value === "string" && /^cel-[A-Za-z0-9]{20}$/.test(value);
const validToken = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const validJobId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const json = (status: number, body: Record<string, unknown>, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: {
    ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
    "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin",
  } });
async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
Deno.serve(withSupabase({ auth: "publishable", cors: "disabled" }, async (req, ctx) => {
  const origin = req.headers.get("origin");
  const earlyResponse = guardFixtureRequest(req, {
    SUPABASE_URL: Deno.env.get("SUPABASE_URL"),
    SALA_UI_FIXTURE_TEST_ENABLED: Deno.env.get("SALA_UI_FIXTURE_TEST_ENABLED"),
    SALA_WORKER_DISPATCH_ENABLED: Deno.env.get("SALA_WORKER_DISPATCH_ENABLED"),
    SALA_LALAL_LIVE_ENABLED: Deno.env.get("SALA_LALAL_LIVE_ENABLED"),
  });
  if (earlyResponse) return earlyResponse;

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
  if (credentialError || !registered) {
    const denied = fixtureAuthorizationError({
      deviceRegistered: false, credentialError: Boolean(credentialError), ensayo: null,
      pro: null, deviceId, today: new Date().toISOString().slice(0, 10), nowMs: Date.now(),
    })!;
    return json(denied.status, { error: denied.error }, origin);
  }
  const { data: ensayo, error: ensayoError } = await admin.from("ensayos")
    .select("id,owner_device_id,codigo_pro,expira").eq("id", ensayoId).maybeSingle();
  if (ensayoError || !ensayo) {
    const denied = fixtureAuthorizationError({
      deviceRegistered: true, ensayo: null, ensayoError: Boolean(ensayoError),
      pro: null, deviceId, today: new Date().toISOString().slice(0, 10), nowMs: Date.now(),
    })!;
    return json(denied.status, { error: denied.error }, origin);
  }
  if (ensayo.owner_device_id !== deviceId || !ensayo.codigo_pro) {
    const denied = fixtureAuthorizationError({
      deviceRegistered: true, ensayo, pro: null, deviceId,
      today: new Date().toISOString().slice(0, 10), nowMs: Date.now(),
    })!;
    return json(denied.status, { error: denied.error }, origin);
  }
  const { data: pro, error: proError } = await admin.from("codigos_pro")
    .select("activo,vencimiento,dispositivos").eq("codigo", ensayo.codigo_pro).maybeSingle();
  const denied = fixtureAuthorizationError({
    deviceRegistered: true, ensayo, ensayoError: false, pro, proError: Boolean(proError),
    deviceId, today: new Date().toISOString().slice(0, 10), nowMs: Date.now(),
  });
  if (denied) return json(denied.status, { error: denied.error }, origin);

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
      const decision = classifyExistingFixture(job, ensayoId, deviceId);
      if (decision.kind === "conflict") return json(409, { error: decision.error }, origin);
      return json(200, {
        ok: true, job: { id: decision.job.id, status: decision.job.status }, channels: ["Voz", "Batería", "Bajo", "Resto"],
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
      // A concurrent retry may have won the unique (owner_device_id,idempotency_key) insert.
      const recovery = await recoverConcurrentFixtureCreate(
        uploaded,
        paths => admin.storage.from(BUCKET).remove(paths),
        findExisting,
      );
      if (recovery.cleanupError) return json(500, { error: "fixture_race_cleanup_failed" }, origin);
      if (recovery.winner) return existingResponse(recovery.winner);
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
    const cleanup = await cleanupFixtureResources(
      paths as string[],
      values => admin.storage.from(BUCKET).remove(values),
      async () => await admin.from("sala_separation_jobs").delete()
        .eq("id", jobId).eq("owner_device_id", deviceId).eq("recovery_test_fixture", true),
    );
    if (cleanup === "storage_failed") return json(500, { error: "fixture_storage_cleanup_failed" }, origin);
    if (cleanup === "job_failed") return json(500, { error: "fixture_job_cleanup_failed" }, origin);
    return json(200, { ok: true, cleaned: true, job_id: jobId }, origin);
  }

  return json(400, { error: "unsupported_action" }, origin);
}));
