import { withSupabase } from "npm:@supabase/server@1";
import { createFixtureReaper } from "./fixture_reaper.ts";

const BUCKET = "ensayos-privado";
Deno.serve(withSupabase({ auth: "secret", cors: "disabled" }, async (_req, ctx) => {
  const handler = createFixtureReaper({
    getEnv: name => Deno.env.get(name),
    isTrustedService: () => ctx.authMode === "secret",
    claimBatch: async () => {
      const { data, error } = await ctx.supabaseAdmin.rpc("sala_claim_expired_ui_fixture_cleanup", {
        p_batch_size: 20,
        p_cleanup_lease_seconds: 300,
      });
      if (error || !Array.isArray(data)) throw new Error("fixture_reaper_claim_failed");
      return data as { job_id: string; result_paths: unknown; cleanup_token: string }[];
    },
    remove: async paths => {
      const { error } = await ctx.supabaseAdmin.storage.from(BUCKET).remove(paths);
      return { error };
    },
    finish: async (jobId, token, storageCleaned, errorCode) => {
      const { data, error } = await ctx.supabaseAdmin.rpc("sala_finish_ui_fixture_cleanup", {
        p_job_id: jobId,
        p_cleanup_token: token,
        p_storage_cleaned: storageCleaned,
        p_error_code: errorCode,
      });
      if (error) throw new Error("fixture_reaper_finish_failed");
      return data === true;
    },
  });
  return await handler(_req);
}));
