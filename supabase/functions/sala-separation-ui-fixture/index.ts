import { withSupabase } from "npm:@supabase/server@1";
import { createToneFixtureWav, validateFixtureCleanupPaths } from "./fixture_logic.ts";
// This harness writes four generated WAVs to private Storage. It never calls a provider.
import { withSupabase } from "npm:@supabase/server@1";

const LAB_HOST = "vajuymdinxiykycvmvmy.supabase.co";
const BUCKET = "ensayos-privado";
const CHANNELS = ["voz", "bateria", "bajo", "resto"] as const;
const LIVE_FLAGS = ["SALA_WORKER_DISPATCH_ENABLED", "SALA_LALAL_LIVE_ENABLED"] as const;
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

function isLab() {
  try { return new URL(Deno.env.get("SUPABASE_URL") ?? "").hostname === LAB_HOST; }
  catch { return false; }
}

function validId(value: unknown): value is string { return typeof value === "string" && /^[A-Za-z0-9]{16}$/.test(value); }
function validDevice(value: unknown): value is string { return typeof value === "string" && /^cel-[A-Za-z0-9]{20}$/.test(value); }

Deno.serve(withSupabase({ auth: "secret", cors: "disabled" }, async (req, ctx) => {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  if (req.headers.has("origin")) return json(403, { error: "browser_origin_not_allowed" });
  if (ctx.authMode !== "secret") return json(403, { error: "service_role_required" });
  if (!isLab()) return json(404, { error: "lab_project_only" });
  if (Deno.env.get("SALA_UI_FIXTURE_TEST_ENABLED") !== "true") return json(404, { error: "fixture_harness_disabled" });
  if (LIVE_FLAGS.some(name => Deno.env.get(name) === "true")) return json(423, { error: "live_processing_flags_must_remain_disabled" });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(400, { error: "invalid_json" }); }
  const admin = ctx.supabaseAdmin;
  const action = body.action;

  if (action === "create") {
    const ensayoId = body.ensayo_id, deviceId = body.device_id;
    if (!validId(ensayoId) || !validDevice(deviceId)) return json(400, { error: "invalid_fixture_owner" });
    const { data: ensayo, error: ensayoError } = await admin.from("ensayos")
      .select("id,owner_device_id,codigo_pro,expira").eq("id", ensayoId).maybeSingle();
    if (ensayoError || !ensayo) return json(404, { error: "ensayo_not_found" });
    if (ensayo.owner_device_id !== deviceId) return json(403, { error: "creator_device_required" });
    if (!ensayo.codigo_pro) return json(403, { error: "pro_required" });
    const { data: pro, error: proError } = await admin.from("codigos_pro")
      .select("activo,vencimiento,dispositivos").eq("codigo", ensayo.codigo_pro).maybeSingle();
    if (proError || !pro || pro.activo !== true ||
      (pro.vencimiento && pro.vencimiento < new Date().toISOString().slice(0, 10)) ||
      !Array.isArray(pro.dispositivos) || !pro.dispositivos.includes(deviceId)) return json(403, { error: "pro_inactive" });
    if (ensayo.expira && new Date(ensayo.expira).getTime() <= Date.now()) return json(410, { error: "ensayo_expired" });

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
        const { error } = await admin.storage.from(BUCKET).upload(path, makeToneWav(frequencies[i]), {
          contentType: "audio/wav", upsert: false,
        });
        if (error) throw new Error("fixture_storage_write_failed");
        uploaded.push(path);
      }
      const { error } = await admin.from("sala_separation_jobs").insert({
        id: jobId, ensayo_id: ensayoId, owner_device_id: deviceId,
        idempotency_key: crypto.randomUUID(), source_bucket: BUCKET,
        source_path: `ui-fixture/${jobId}/generated.wav`, source_duration_seconds: 2,
        requested_stems: ["vocals", "drum", "bass"], provider: "lalal_ai",
        status: "completed", estimated_api_minutes: 0, actual_api_minutes: 0,
        result_paths: paths, completed_at: new Date().toISOString(), recovery_test_fixture: true,
      });
      if (error) throw new Error("fixture_job_create_failed");
    } catch (error) {
      if (uploaded.length) await admin.storage.from(BUCKET).remove(uploaded);
      return json(500, { error: error instanceof Error ? error.message : "fixture_create_failed" });
    }
    return json(201, { ok: true, job_id: jobId, channels: ["Voz", "Batería", "Bajo", "Resto"], duration_seconds: 2, fixture: true });
  }

  if (action === "cleanup") {
    const jobId = body.job_id;
    if (typeof jobId !== "string" || !/^[0-9a-f-]{36}$/i.test(jobId)) return json(400, { error: "invalid_job_id" });
    const { data: job, error } = await admin.from("sala_separation_jobs")
      .select("id,recovery_test_fixture,result_paths").eq("id", jobId).maybeSingle();
    if (error || !job || job.recovery_test_fixture !== true) return json(404, { error: "fixture_job_not_found" });
    const paths = job.result_paths && typeof job.result_paths === "object" ? Object.values(job.result_paths) : [];
    if (paths.length !== 4 || paths.some(path => typeof path !== "string" || !path.startsWith(`separaciones/${jobId}/`))) {
      return json(409, { error: "fixture_paths_invalid" });
    }
    const { error: storageError } = await admin.storage.from(BUCKET).remove(paths as string[]);
    if (storageError) return json(500, { error: "fixture_storage_cleanup_failed" });
    const { error: deleteError } = await admin.from("sala_separation_jobs").delete().eq("id", jobId).eq("recovery_test_fixture", true);
    if (deleteError) return json(500, { error: "fixture_job_cleanup_failed" });
    return json(200, { ok: true, cleaned: true, job_id: jobId });
  }

  return json(400, { error: "unsupported_action" });
}));
