import { createToneFixtureWav, isValidFixtureIdempotencyKey, validateFixtureCleanupPaths } from "./fixture_logic.ts";
import { guardFixtureRequest, type FixtureEnv } from "./fixture_request_guard.ts";
import { classifyExistingFixture, cleanupFixtureResources, fixtureAuthorizationError } from "./fixture_service.ts";

const BUCKET = "ensayos-privado";
const CHANNELS = ["voz", "bateria", "bajo", "resto"] as const;
const validId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9]{16}$/.test(v);
const validDevice = (v: unknown): v is string => typeof v === "string" && /^cel-[A-Za-z0-9]{20}$/.test(v);
const validToken = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const validJobId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
type Admin = any;
type HandlerOptions = { admin: Admin; env: FixtureEnv; now?: () => Date; randomUUID?: () => string };
function json(status: number, body: Record<string, unknown>, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: {
    ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
    "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin",
  } });
}
async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
export function createFixtureHttpHandler({ admin, env, now = () => new Date(), randomUUID = () => crypto.randomUUID() }: HandlerOptions) {
  return async (req: Request): Promise<Response> => {
    const origin = req.headers.get("origin");
    const early = guardFixtureRequest(req, env);
    if (early) return early;
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return json(400, { error: "invalid_json" }, origin); }
    const ensayoId = body.ensayo_id, deviceId = body.device_id, deviceToken = body.device_token;
    if (!validId(ensayoId) || !validDevice(deviceId) || !validToken(deviceToken)) return json(400, { error: "invalid_device_credentials" }, origin);
    const today = now().toISOString().slice(0, 10), nowMs = now().getTime();
    const tokenHash = await sha256Hex(deviceToken);
    const { data: registered, error: credentialError } = await admin.from("sala_push_devices")
      .select("device_id").eq("device_id", deviceId).eq("token_hash", tokenHash).maybeSingle();
    if (credentialError || !registered) {
      const denied = fixtureAuthorizationError({ deviceRegistered: false, credentialError: Boolean(credentialError), ensayo: null, pro: null, deviceId, today, nowMs })!;
      return json(denied.status, { error: denied.error }, origin);
    }
    const { data: ensayo, error: ensayoError } = await admin.from("ensayos")
      .select("id,owner_device_id,codigo_pro,expira").eq("id", ensayoId).maybeSingle();
    if (ensayoError || !ensayo) {
      const denied = fixtureAuthorizationError({ deviceRegistered: true, ensayo: null, ensayoError: Boolean(ensayoError), pro: null, deviceId, today, nowMs })!;
      return json(denied.status, { error: denied.error }, origin);
    }
    if (ensayo.owner_device_id !== deviceId || !ensayo.codigo_pro) {
      const denied = fixtureAuthorizationError({ deviceRegistered: true, ensayo, pro: null, deviceId, today, nowMs })!;
      return json(denied.status, { error: denied.error }, origin);
    }
    const { data: pro, error: proError } = await admin.from("codigos_pro")
      .select("activo,vencimiento,dispositivos").eq("codigo", ensayo.codigo_pro).maybeSingle();
    const denied = fixtureAuthorizationError({ deviceRegistered: true, ensayo, ensayoError: false, pro, proError: Boolean(proError), deviceId, today, nowMs });
    if (denied) return json(denied.status, { error: denied.error }, origin);

    if (body.action === "create") {
      const key = body.idempotency_key;
      if (!isValidFixtureIdempotencyKey(key)) return json(400, { error: "invalid_idempotency_key" }, origin);
      const findExisting = async () => {
        const { data, error } = await admin.from("sala_separation_jobs")
          .select("id,ensayo_id,owner_device_id,status,recovery_test_fixture,result_paths,created_at")
          .eq("owner_device_id", deviceId).eq("idempotency_key", key).maybeSingle();
        if (error) throw new Error("fixture_idempotency_lookup_failed");
        return data;
      };
      const existingResponse = (job: any) => {
        const decision = classifyExistingFixture(job, ensayoId, deviceId, nowMs, 15 * 60 * 1000);
        if (decision.kind === "conflict") return json(409, { error: decision.error }, origin);
        if (decision.kind === "in_progress") return json(409, { error: "fixture_creation_in_progress" }, origin);
        if (decision.kind === "stale") return null;
        return json(200, { ok: true, job: { id: decision.job.id, status: decision.job.status }, channels: ["Voz", "Batería", "Bajo", "Resto"], duration_seconds: 2, fixture: true, reused: true, provider_called: false, minutes_charged: 0 }, origin);
      };
      try {
        const existing = await findExisting();
        if (existing) {
          const response = existingResponse(existing);
          if (response) return response;
          const stalePaths = Object.values(existing.result_paths && typeof existing.result_paths === "object"
            ? existing.result_paths as Record<string, unknown> : {});
          const expectedPaths = ["voz.audio", "bateria.audio", "bajo.audio", "resto.audio"]
            .map(name => `separaciones/${existing.id}/${name}`);
          if (!validateFixtureCleanupPaths(existing.id, stalePaths)) {
            return json(409, { error: "fixture_stale_paths_invalid" }, origin);
          }
          const staleCleanup = await cleanupFixtureResources(expectedPaths,
            values => admin.storage.from(BUCKET).remove(values),
            async () => await admin.from("sala_separation_jobs").delete()
              .eq("id", existing.id).eq("owner_device_id", deviceId)
              .eq("recovery_test_fixture", true).eq("status", "uploading"));
          if (staleCleanup === "storage_failed") return json(500, { error: "fixture_stale_storage_cleanup_failed" }, origin);
          if (staleCleanup === "job_failed") return json(500, { error: "fixture_stale_job_cleanup_failed" }, origin);
        }
      } catch (error) {
        return json(500, { error: error instanceof Error ? error.message : "fixture_idempotency_lookup_failed" }, origin);
      }

      const jobId = randomUUID();
      const paths = { "Voz": `separaciones/${jobId}/voz.audio`, "Batería": `separaciones/${jobId}/bateria.audio`, "Bajo": `separaciones/${jobId}/bajo.audio`, "Resto": `separaciones/${jobId}/resto.audio` };
      const allPaths = Object.values(paths);
      const { error: reservationError } = await admin.from("sala_separation_jobs").insert({
        id: jobId, ensayo_id: ensayoId, owner_device_id: deviceId, idempotency_key: key, source_bucket: BUCKET,
        source_path: `ui-fixture/${jobId}/generated.wav`, source_duration_seconds: 2, requested_stems: ["vocals", "drum", "bass"],
        provider: "lalal_ai", status: "uploading", estimated_api_minutes: 0.001, actual_api_minutes: 0,
        result_paths: paths, recovery_test_fixture: true,
      });
      if (reservationError) {
        try {
          const winner = await findExisting();
          if (winner) {
            const response = existingResponse(winner);
            if (response) return response;
            return json(409, { error: "fixture_creation_in_progress" }, origin);
          }
        } catch {
          // Return a stable conflict below; never upload without owning the reservation.
        }
        return json(409, { error: "fixture_idempotency_reservation_conflict" }, origin);
      }

      try {
        const frequencies = [220, 330, 440, 550];
        for (let i = 0; i < CHANNELS.length; i++) {
          const path = allPaths[i];
          const { error } = await admin.storage.from(BUCKET).upload(path, createToneFixtureWav(frequencies[i]), { contentType: "audio/wav", upsert: false });
          if (error) throw new Error("fixture_storage_write_failed");
        }
        let finalizeFailed = false;
        try {
          const { error } = await admin.from("sala_separation_jobs").update({
            status: "completed", completed_at: now().toISOString(),
          }).eq("id", jobId).eq("owner_device_id", deviceId)
            .eq("recovery_test_fixture", true).eq("status", "uploading");
          finalizeFailed = Boolean(error);
        } catch {
          finalizeFailed = true;
        }
        if (finalizeFailed) throw new Error("fixture_job_finalize_failed");
      } catch (error) {
        // A failed finalize response may be ambiguous: the DB could have committed
        // completed before the connection was lost. Preserve both row and objects;
        // the next idempotent request will inspect the durable status safely.
        if (error instanceof Error && error.message === "fixture_job_finalize_failed") {
          return json(500, { error: "fixture_job_finalize_failed" }, origin);
        }
        const cleanup = await cleanupFixtureResources(allPaths,
          values => admin.storage.from(BUCKET).remove(values),
          async () => await admin.from("sala_separation_jobs").delete()
            .eq("id", jobId).eq("owner_device_id", deviceId)
            .eq("recovery_test_fixture", true).eq("status", "uploading"));
        if (cleanup === "storage_failed") return json(500, { error: "fixture_partial_storage_cleanup_failed" }, origin);
        if (cleanup === "job_failed") return json(500, { error: "fixture_partial_job_cleanup_failed" }, origin);
        return json(500, { error: error instanceof Error ? error.message : "fixture_create_failed" }, origin);
      }
      return json(201, { ok: true, job: { id: jobId, status: "completed" }, channels: ["Voz", "Batería", "Bajo", "Resto"], duration_seconds: 2, fixture: true, reused: false, provider_called: false, minutes_charged: 0 }, origin);
    }
    if (body.action === "cleanup") {
      const jobId = body.job_id;
      if (!validJobId(jobId)) return json(400, { error: "invalid_job_id" }, origin);
      const { data: job, error } = await admin.from("sala_separation_jobs").select("id,owner_device_id,recovery_test_fixture,result_paths").eq("id", jobId).maybeSingle();
      if (error || !job || job.recovery_test_fixture !== true || job.owner_device_id !== deviceId) return json(404, { error: "fixture_job_not_found" }, origin);
      const paths = job.result_paths && typeof job.result_paths === "object" ? Object.values(job.result_paths) : [];
      if (!validateFixtureCleanupPaths(jobId, paths)) return json(409, { error: "fixture_paths_invalid" }, origin);
      const cleanup = await cleanupFixtureResources(paths as string[], values => admin.storage.from(BUCKET).remove(values),
        async () => await admin.from("sala_separation_jobs").delete().eq("id", jobId).eq("owner_device_id", deviceId).eq("recovery_test_fixture", true));
      if (cleanup === "storage_failed") return json(500, { error: "fixture_storage_cleanup_failed" }, origin);
      if (cleanup === "job_failed") return json(500, { error: "fixture_job_cleanup_failed" }, origin);
      return json(200, { ok: true, cleaned: true, job_id: jobId }, origin);
    }
    return json(400, { error: "unsupported_action" }, origin);
  };
}
