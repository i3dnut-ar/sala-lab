// SALA LAB only — isolated recovery-test worker.
// This function intentionally has no LALAL adapter and performs no outbound provider requests.\n// Fixture URLs are opaque identifiers; this adapter must never fetch or resolve them.
import { withSupabase } from "npm:@supabase/server@1";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { SupabasePrivateStorageAdapter } from "../sala-separation/supabase_storage_adapter.ts";
import { SupabaseSeparationLeaseAdapter } from "../sala-separation/lease.ts";
import type { ProviderPort } from "../sala-separation/pipeline.ts";
import { runSeparationJob } from "../sala-separation-worker/worker_service.ts";
import { createWorkerRequestHandler } from "../sala-separation-worker/worker_handler.ts";

const LAB_PROJECT_HOST = "vajuymdinxiykycvmvmy.supabase.co";
const FIXTURE_SOURCE_ID = "sala-recovery-fixture-source";
const FIXTURE_TASK_ID = "sala-recovery-fixture-task";
const FIXTURE_TRACKS = new Map([
  ["fixture://voz", "Voz"],
  ["fixture://bateria", "Batería"],
  ["fixture://bajo", "Bajo"],
  ["fixture://resto", "Resto"],
]);

class FixtureOnlyProvider implements ProviderPort {
  async upload(_source: Uint8Array, _filename: string) {
    return { sourceId: FIXTURE_SOURCE_ID };
  }
  async start(sourceId: string) {
    if (sourceId !== FIXTURE_SOURCE_ID) throw new Error("fixture_provider_source_rejected");
    return { taskId: FIXTURE_TASK_ID };
  }
  async check(taskId: string) {
    if (taskId !== FIXTURE_TASK_ID) throw new Error("fixture_provider_task_rejected");
    return {
      status: "success" as const,
      durationSeconds: 1,
      tracks: [
        { type: "stem" as const, label: "vocals", url: "fixture://voz" },
        { type: "stem" as const, label: "drum", url: "fixture://bateria" },
        { type: "stem" as const, label: "bass", url: "fixture://bajo" },
        { type: "back" as const, label: "back", url: "fixture://resto" },
      ],
    };
  }
  async download(url: string) {
    if (!FIXTURE_TRACKS.has(url)) throw new Error("fixture_provider_url_rejected");
    return new Uint8Array([83, 65, 76, 65, 45, 70, 73, 88, 84, 85, 82, 69]);
  }
  async delete(sourceId: string) {
    if (sourceId !== FIXTURE_SOURCE_ID) throw new Error("fixture_provider_source_rejected");
  }
}

function isLabProject(): boolean {
  try {
    return new URL(Deno.env.get("SUPABASE_URL") ?? "").hostname === LAB_PROJECT_HOST;
  } catch {
    return false;
  }
}

Deno.serve(withSupabase({ auth: "secret", cors: "disabled" }, async (req, ctx) => {
  if (Deno.env.get("SALA_RECOVERY_TEST_ENABLED") !== "true" || !isLabProject()) {
    return new Response(JSON.stringify({ error: "recovery_test_worker_disabled" }), {
      status: 404, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const handler = createWorkerRequestHandler({
    // These values satisfy the shared HTTP gate only. No real provider key is read or used.
    getEnv: name => ({
      SALA_LALAL_LIVE_ENABLED: "true",
      LALAL_AI_LICENSE_KEY: "fixture-provider-only",
    })[name],
    isTrustedService: () => ctx.authMode === "secret",
    run: async jobId => {
      const { data: fixture, error } = await ctx.supabaseAdmin
        .from("sala_separation_jobs")
        .select("recovery_test_fixture")
        .eq("id", jobId)
        .maybeSingle();
      if (error || fixture?.recovery_test_fixture !== true) {
        throw new Error("separation_job_not_found");
      }

      const storage = new SupabasePrivateStorageAdapter(ctx.supabaseAdmin, "ensayos-privado");
      const provider = new FixtureOnlyProvider();
      const lease = new SupabaseSeparationLeaseAdapter(ctx.supabaseAdmin as never);
      return await runSeparationJob(ctx.supabaseAdmin as never, jobId, { storage, provider, lease });
    },
  });

  return await handler(req);
}));
