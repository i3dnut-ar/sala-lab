// SALA LAB — administrative resolution of ambiguous provider uploads.
// User JWT required; privileged database operations stay server-side.
import { withSupabase } from "npm:@supabase/server@1";

const allowedOrigins = new Set([
  "https://i3dnut-ar.github.io",
  "http://localhost",
  "http://127.0.0.1",
]);
const cors = (origin: string | null) => ({
  ...(origin && allowedOrigins.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const reply = (status: number, body: Record<string, unknown>, origin: string | null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
const uuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const clean = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;

function configuredAdmins(raw: string | undefined): Set<string> {
  return new Set((raw ?? "").split(",").map(value => value.trim().toLowerCase()).filter(uuid));
}
function isConfiguredAdmin(userId: unknown, raw: string | undefined): userId is string {
  return uuid(userId) && configuredAdmins(raw).has(userId.toLowerCase());
}

Deno.serve(withSupabase({ auth: "user", cors: "disabled" }, async (req, ctx) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    if (origin && !allowedOrigins.has(origin)) return new Response(null, { status: 403 });
    return new Response("ok", { headers: cors(origin) });
  }
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" }, origin);
  if (origin && !allowedOrigins.has(origin)) return reply(403, { error: "origin_not_allowed" }, origin);

  const actorId = ctx.userClaims?.sub;
  const adminIds = Deno.env.get("SALA_REVIEW_ADMIN_USER_IDS");
  if (!adminIds) return reply(503, { error: "admin_allowlist_not_configured" }, origin);
  if (!isConfiguredAdmin(actorId, adminIds)) return reply(403, { error: "admin_access_required" }, origin);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply(400, { error: "invalid_json" }, origin); }
  const db = ctx.supabaseAdmin;

  if (body.action === "list") {
    const { data, error } = await db.from("sala_separation_jobs")
      .select("id, ensayo_id, owner_device_id, source_path, source_duration_seconds, requested_stems, status, error_code, upload_attempt_id, upload_started_at, source_sha256, upload_review_required_at, lease_expires_at, provider_source_id, created_at, updated_at")
      .eq("status", "upload_review")
      .eq("error_code", "upload_outcome_unknown_manual_review")
      .order("upload_review_required_at", { ascending: true })
      .limit(100);
    if (error) {
      console.error("sala review admin list failed", { code: error.code });
      return reply(503, { error: "review_queue_unavailable", migration_required: true }, origin);
    }
    return reply(200, { ok: true, actor_id: actorId, jobs: data ?? [] }, origin);
  }

  if (body.action === "resolve") {
    const jobId = body.job_id;
    const resolution = body.resolution;
    const note = body.note;
    const evidenceReference = body.evidence_reference;
    if (!uuid(jobId) || !clean(note, 800) || !clean(evidenceReference, 160)) {
      return reply(400, { error: "invalid_resolution_input" }, origin);
    }
    if (resolution !== "source_id_found" && resolution !== "confirmed_not_uploaded") {
      return reply(400, { error: "invalid_resolution" }, origin);
    }
    let providerSourceId: string | null = null;
    if (resolution === "source_id_found") {
      if (!clean(body.provider_source_id, 240)) return reply(400, { error: "provider_source_id_required" }, origin);
      providerSourceId = body.provider_source_id.trim();
    } else {
      if (body.confirmation !== "CONFIRMAR QUE LALAL.AI NO RECIBIÓ EL ARCHIVO") {
        return reply(400, { error: "explicit_provider_confirmation_required" }, origin);
      }
    }

    const auditNote = `Evidence reference: ${evidenceReference.trim()}\nOperator note: ${note.trim()}`;
    const { data, error } = await db.rpc("sala_resolve_separation_upload_review", {
      p_job_id: jobId,
      p_resolution: resolution,
      p_operator_reference: actorId,
      p_note: auditNote,
      p_provider_source_id: providerSourceId,
    });
    if (error) {
      const code = error.message?.includes("upload_review_cooldown_not_elapsed")
        ? "cooldown_not_elapsed"
        : error.message?.includes("provider_evidence_reference_required")
          ? "provider_evidence_reference_required"
          : "resolution_rejected";
      return reply(409, { error: code }, origin);
    }
    if (data !== true) return reply(409, { error: "job_not_in_review_or_already_resolved" }, origin);
    return reply(200, { ok: true, job_id: jobId, resolution, actor_id: actorId }, origin);
  }

  return reply(400, { error: "unsupported_action" }, origin);
}));
