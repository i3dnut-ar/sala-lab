// SALA LAB — administrative resolution of ambiguous provider uploads.
// User JWT required; privileged database operations stay server-side.
import { withSupabase } from "npm:@supabase/server@1";
import { isConfiguredAdmin, validateResolutionInput } from "./review_admin_validation.ts";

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
Deno.serve(withSupabase({ auth: "user", cors: "disabled" }, async (req, ctx) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    if (origin && !allowedOrigins.has(origin)) return new Response(null, { status: 403 });
    return new Response("ok", { headers: cors(origin) });
  }
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" }, origin);
  if (origin && !allowedOrigins.has(origin)) return reply(403, { error: "origin_not_allowed" }, origin);

  const actorId = ctx.userClaims?.id;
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
    const validationError = validateResolutionInput(body);
    if (validationError) return reply(400, { error: validationError }, origin);
    const jobId = body.job_id as string;
    const resolution = body.resolution as "source_id_found" | "confirmed_not_uploaded";
    const note = (body.note as string).trim();
    const evidenceReference = (body.evidence_reference as string).trim();
    const providerSourceId = resolution === "source_id_found" ? (body.provider_source_id as string).trim() : null;
    const auditNote = resolution === "confirmed_not_uploaded"\n      ? `Evidence reference: ${evidenceReference}\\nProvider confirmation: LALAL.AI explicitly confirmed non-receipt.\\nOperator note: ${note}`\n      : `Evidence reference: ${evidenceReference}\\nOperator note: ${note}`;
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
