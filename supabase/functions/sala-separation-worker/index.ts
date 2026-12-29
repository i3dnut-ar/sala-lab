// SALA LAB — private worker Edge Function.
// Invoke only from trusted server-side infrastructure using the service-role bearer.
// Live processing is separately disabled unless an explicit LAB-only flag is enabled.
import { withSupabase } from "npm:@supabase/server@1";
import { LalalApiAdapter } from "../sala-separation/lalal_adapter.ts";
import { SupabasePrivateStorageAdapter } from "../sala-separation/supabase_storage_adapter.ts";
import { SupabaseSeparationLeaseAdapter } from "../sala-separation/lease.ts";
import { runSeparationJob } from "./worker_service.ts";

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

function equalSecret(a: string, b: string) {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

Deno.serve(withSupabase({ auth: "publishable", cors: "disabled" }, async (req, ctx) => {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  if (req.headers.has("origin")) return json(403, { error: "browser_origin_not_allowed" });

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const authorization = req.headers.get("authorization") ?? "";
  if (!serviceKey || !equalSecret(authorization, `Bearer ${serviceKey}`)) {
    return json(403, { error: "service_role_required" });
  }

  // Hard stop by default. Do not set this flag or add a provider key during LAB integration.
  if (Deno.env.get("SALA_LALAL_LIVE_ENABLED") !== "true") {
    return json(423, { error: "live_provider_disabled" });
  }
  const licenseKey = Deno.env.get("LALAL_AI_LICENSE_KEY") ?? "";
  if (!licenseKey) return json(503, { error: "provider_key_missing" });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(400, { error: "invalid_json" }); }
  const jobId = body.job_id;
  if (typeof jobId !== "string") return json(400, { error: "invalid_job_id" });

  try {
    const storage = new SupabasePrivateStorageAdapter(ctx.supabaseAdmin, "ensayos-privado");
    const provider = new LalalApiAdapter({ licenseKey, enabled: true });
    const lease = new SupabaseSeparationLeaseAdapter(ctx.supabaseAdmin as never);
    const result = await runSeparationJob(ctx.supabaseAdmin as never, jobId, { storage, provider, lease });
    return json(result.status === "busy" ? 409 : 200, { ok: true, result });
  } catch (error) {
    const code = error instanceof Error ? error.message : "worker_failed";
    const status = code === "invalid_job_id" ? 400 :
      code === "separation_job_not_found" ? 404 :
      code === "separation_job_recovery_required" ? 409 : 500;
    return json(status, { error: code });
  }
}));
