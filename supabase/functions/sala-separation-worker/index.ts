// SALA LAB — private worker Edge Function. Never expose service credentials to clients.
import { withSupabase } from "npm:@supabase/server@1";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { LalalApiAdapter } from "../sala-separation/lalal_adapter.ts";
import { SupabasePrivateStorageAdapter } from "../sala-separation/supabase_storage_adapter.ts";
import { SupabaseSeparationLeaseAdapter } from "../sala-separation/lease.ts";
import { runSeparationJob } from "./worker_service.ts";
import { createWorkerRequestHandler } from "./worker_handler.ts";
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };
function readDefaultSecret(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value.default === "string" && value.default.length > 0 ? value.default : null;
  } catch { return null; }
}
function scheduleContinuation(jobId: string) {
  if (Deno.env.get("SALA_WORKER_DISPATCH_ENABLED") !== "true" || Deno.env.get("SALA_LALAL_LIVE_ENABLED") !== "true") return;
  const base = Deno.env.get("SUPABASE_URL");
  const secret = readDefaultSecret(Deno.env.get("SUPABASE_SECRET_KEYS"));
  if (!base || !secret) return;
  let endpoint: URL;
  try { endpoint = new URL("/functions/v1/sala-separation-worker", base); } catch { return; }
  if (endpoint.protocol !== "https:") return;
  EdgeRuntime.waitUntil((async () => {
    await new Promise(resolve => setTimeout(resolve, 1_500));
    const response = await fetch(endpoint, {
      method: "POST", redirect: "error",
      headers: { apikey: secret, "content-type": "application/json" },
      body: JSON.stringify({ job_id: jobId }),
    });
    if (!response.ok) console.warn("sala worker continuation was not accepted", { job_id: jobId, http_status: response.status });
  })().catch(() => console.warn("sala worker continuation failed", { job_id: jobId })));
}
Deno.serve(withSupabase({ auth: "secret", cors: "disabled" }, async (req, ctx) => {
  const handle = createWorkerRequestHandler({
    getEnv: name => Deno.env.get(name),
    isTrustedService: () => ctx.authMode === "secret",
    run: async jobId => {
      const licenseKey = Deno.env.get("LALAL_AI_LICENSE_KEY") ?? "";
      const storage = new SupabasePrivateStorageAdapter(ctx.supabaseAdmin, "ensayos-privado");
      const provider = new LalalApiAdapter({ licenseKey, enabled: true });
      const lease = new SupabaseSeparationLeaseAdapter(ctx.supabaseAdmin as never);
      const result = await runSeparationJob(ctx.supabaseAdmin as never, jobId, { storage, provider, lease });
      if (result.status === "pending") scheduleContinuation(jobId);
      return result;
    },
  });
  return await handle(req);
}));
