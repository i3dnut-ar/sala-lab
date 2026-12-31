// SALA LAB — isolated single-job LALAL.AI test endpoint.
// No automatic continuation: pending jobs require an explicit manual resume call.
import { withSupabase } from "npm:@supabase/server@1";
import { LalalApiAdapter } from "../sala-separation/lalal_adapter.ts";
import { SupabasePrivateStorageAdapter } from "../sala-separation/supabase_storage_adapter.ts";
import { SupabaseSeparationLeaseAdapter } from "../sala-separation/lease.ts";
import { runSeparationJob } from "../sala-separation-worker/worker_service.ts";
import { createSingleTestHandler } from "./handler.ts";
Deno.serve(withSupabase({ auth: "secret", cors: "disabled" }, async (req, ctx) => {
  const handle = createSingleTestHandler({
    getEnv: name => Deno.env.get(name),
    isTrustedService: () => ctx.authMode === "secret",
    run: async jobId => {
      const licenseKey = Deno.env.get("LALAL_AI_LICENSE_KEY") ?? "";
      const storage = new SupabasePrivateStorageAdapter(ctx.supabaseAdmin, "ensayos-privado");
      const provider = new LalalApiAdapter({ licenseKey, enabled: true });
      const lease = new SupabaseSeparationLeaseAdapter(ctx.supabaseAdmin as never);
      return await runSeparationJob(ctx.supabaseAdmin as never, jobId, { storage, provider, lease });
    },
  });
  return await handle(req);
}));
