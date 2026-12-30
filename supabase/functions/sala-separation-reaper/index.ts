// SALA LAB — scheduled recovery entry point. Server-to-server only.
import { withSupabase } from "npm:@supabase/server@1";
import { createRecoveryReaper } from "./recovery_reaper.ts";

function readDefaultSecret(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value.default === "string" && value.default.length > 0 ? value.default : null;
  } catch { return null; }
}

Deno.serve(withSupabase({ auth: "secret", cors: "disabled" }, async (_req, ctx) => {
  const handler = createRecoveryReaper({
    getEnv: name => Deno.env.get(name),
    isTrustedService: () => ctx.authMode === "secret",
    claimBatch: async () => {
      const { error: quarantineError } = await ctx.supabaseAdmin.rpc("sala_quarantine_expired_separation_uploads");
      if (quarantineError) throw new Error("recovery_upload_quarantine_failed");
      const { data, error } = await ctx.supabaseAdmin.rpc("sala_claim_separation_recovery_batch", {
        p_batch_size: 10, p_dispatch_lease_seconds: 90,
      });
      if (error || !Array.isArray(data)) throw new Error("recovery_claim_failed");
      return data as { job_id: string; dispatch_token: string }[];
    },
    finish: async (jobId, token, accepted) => {
      const { data, error } = await ctx.supabaseAdmin.rpc("sala_finish_separation_recovery_dispatch", {
        p_job_id: jobId, p_dispatch_token: token, p_accepted: accepted,
      });
      if (error) throw new Error("recovery_finish_failed");
      return data === true;
    },
    dispatch: async jobId => {
      const base = Deno.env.get("SUPABASE_URL");
      const secret = readDefaultSecret(Deno.env.get("SUPABASE_SECRET_KEYS"));
      if (!base || !secret) throw new Error("recovery_dispatch_misconfigured");
      const endpoint = new URL("/functions/v1/sala-separation-worker", base);
      if (endpoint.protocol !== "https:") throw new Error("recovery_dispatch_misconfigured");
      const response = await fetch(endpoint, {
        method: "POST", redirect: "error",
        headers: { apikey: secret, "content-type": "application/json" },
        body: JSON.stringify({ job_id: jobId }),
      });
      return response.status;
    },
  });
  return await handler(_req);
}));
