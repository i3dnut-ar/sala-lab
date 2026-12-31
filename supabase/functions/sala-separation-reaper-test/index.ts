// SALA LAB — isolated end-to-end recovery test harness.
// Seeds exactly one fixture, claims only that fixture, dispatches to the fake-only
// worker, verifies all four private objects, then removes every temporary object/row.
import { withSupabase } from "npm:@supabase/server@1";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createRecoveryReaper } from "../sala-separation-reaper/recovery_reaper.ts";
import { createRecoveryTestHarness, type RecoveryTestFixture } from "./recovery_test_harness.ts";
import { cleanupRecoveryFixture } from "./fixture_cleanup.ts";

const LAB_PROJECT_HOST = "vajuymdinxiykycvmvmy.supabase.co";
const BUCKET = "ensayos-privado";
const CHANNEL_PATHS = ["voz", "bateria", "bajo", "resto"] as const;

function readDefaultSecret(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value.default === "string" && value.default.length > 0 ? value.default : null;
  } catch { return null; }
}

function isLabProject(): boolean {
  try {
    return new URL(Deno.env.get("SUPABASE_URL") ?? "").hostname === LAB_PROJECT_HOST;
  } catch { return false; }
}

function makeFixtureWav(): Uint8Array {
  // Valid one-second mono PCM WAV at 8 kHz, 8-bit unsigned silence.
  const samples = new Uint8Array(8_000).fill(128);
  const bytes = new Uint8Array(44 + samples.length);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i);
  };
  ascii(0, "RIFF"); view.setUint32(4, 36 + samples.length, true); ascii(8, "WAVE");
  ascii(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, 8_000, true);
  view.setUint32(28, 8_000, true); view.setUint16(32, 1, true);
  view.setUint16(34, 8, true); ascii(36, "data"); view.setUint32(40, samples.length, true);
  bytes.set(samples, 44);
  return bytes;
}

Deno.serve(withSupabase({ auth: "secret", cors: "disabled" }, async (req, ctx) => {
  const handler = createRecoveryTestHarness({
    getEnv: name => Deno.env.get(name),
    isTrustedService: () => ctx.authMode === "secret",
    isLabProject,
    createFixture: async () => {
      // A no-op RPC proves the isolation migration exists before any fixture is created.
      const probe = await ctx.supabaseAdmin.rpc("sala_claim_separation_recovery_fixture", {
        p_job_id: "00000000-0000-4000-8000-000000000001",
        p_dispatch_lease_seconds: 90,
      });
      if (probe.error) throw new Error("recovery_fixture_migration_missing");

      const jobId = crypto.randomUUID();
      const ensayoId = `RECOVTEST${jobId.replaceAll("-", "").slice(0, 16)}`;
      const ownerDeviceId = `cel-${jobId.replaceAll("-", "").slice(0, 20)}`;
      const sourcePath = `recovery-test/${jobId}/source.wav`;
      const outputPaths = CHANNEL_PATHS.map(name => `separaciones/${jobId}/${name}.audio`);
      const fixture: RecoveryTestFixture = { jobId, ensayoId, sourcePath, outputPaths };
      let ensayoCreated = false;

      try {
        const ensayo = await ctx.supabaseAdmin.from("ensayos").insert({
          id: ensayoId, nombre: "SALA recovery test fixture", fecha: new Date().toISOString(),
          duracion: 1, temas: [], owner_device_id: ownerDeviceId,
        });
        if (ensayo.error) throw new Error("recovery_fixture_ensayo_create_failed");
        ensayoCreated = true;

        const source = await ctx.supabaseAdmin.storage.from(BUCKET).upload(
          sourcePath, makeFixtureWav(), { contentType: "audio/wav", upsert: false },
        );
        if (source.error) throw new Error("recovery_fixture_source_upload_failed");

        const job = await ctx.supabaseAdmin.from("sala_separation_jobs").insert({
          id: jobId, ensayo_id: ensayoId, owner_device_id: ownerDeviceId,
          idempotency_key: crypto.randomUUID(), source_bucket: BUCKET, source_path: sourcePath,
          source_duration_seconds: 1, requested_stems: ["vocals", "drum", "bass"],
          provider: "lalal_ai", status: "authorized", estimated_api_minutes: 0.05,
          recovery_test_fixture: true,
        });
        if (job.error) throw new Error("recovery_fixture_job_create_failed");
        return fixture;
      } catch (error) {
        await cleanupFixture(ctx.supabaseAdmin, fixture, ensayoCreated);
        throw error;
      }
    },
    runReaper: async jobId => {
      let workerStatus: number | null = null;
      let workerError: string | null = null;
      // Reuse the production reaper orchestration with a fixture-only DB claim.
      // The live project flags are checked as false by the outer harness; these
      // in-memory values only open the shared pure handler for this isolated test.
      const reaper = createRecoveryReaper({
        getEnv: name => ({
          SALA_WORKER_DISPATCH_ENABLED: "true",
          SALA_LALAL_LIVE_ENABLED: "true",
        })[name],
        isTrustedService: () => true,
        claimBatch: async () => {
          const { data, error } = await ctx.supabaseAdmin.rpc("sala_claim_separation_recovery_fixture", {
            p_job_id: jobId, p_dispatch_lease_seconds: 90,
          });
          if (error || !Array.isArray(data) || data.length !== 1) {
            throw new Error("recovery_fixture_claim_failed");
          }
          const token = data[0]?.dispatch_token;
          if (typeof token !== "string" || !token) throw new Error("recovery_fixture_claim_invalid");
          return [{ job_id: jobId, dispatch_token: token }];
        },
        dispatch: async claimedJobId => {
          const base = Deno.env.get("SUPABASE_URL");
          const secret = readDefaultSecret(Deno.env.get("SUPABASE_SECRET_KEYS"));
          if (!base || !secret || !isLabProject()) throw new Error("recovery_test_dispatch_misconfigured");
          const endpoint = new URL("/functions/v1/sala-separation-worker-test", base);
          if (endpoint.protocol !== "https:" || endpoint.hostname !== LAB_PROJECT_HOST) {
            throw new Error("recovery_test_dispatch_misconfigured");
          }
          const response = await fetch(endpoint, {
            method: "POST", redirect: "error", signal: AbortSignal.timeout(45_000),
            headers: { apikey: secret, "content-type": "application/json" },
            body: JSON.stringify({ job_id: claimedJobId }),
          });
          workerStatus = response.status;
          const payload: unknown = await response.json().catch(() => null);
          if (payload && typeof payload === "object" && typeof (payload as Record<string, unknown>).error === "string") {
            workerError = (payload as Record<string, unknown>).error as string;
          }
          return response.status;
        },
        finish: async (claimedJobId, token, accepted) => {
          const { data, error } = await ctx.supabaseAdmin.rpc("sala_finish_separation_recovery_dispatch", {
            p_job_id: claimedJobId, p_dispatch_token: token, p_accepted: accepted,
          });
          if (error) throw new Error("recovery_test_finish_failed");
          return data === true;
        },
      });
      const response = await reaper(new Request(
        "https://sala-recovery-test.internal/functions/v1/sala-separation-reaper",
        { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
      ));
      const body = await response.json() as Record<string, unknown>;
      return {
        status: response.status,
        body: { ...body, worker_status: workerStatus, worker_error: workerError },
      };
    },
    verify: async fixture => {
      const { data, error } = await ctx.supabaseAdmin.from("sala_separation_jobs")
        .select("status,result_paths,recovery_test_fixture").eq("id", fixture.jobId).maybeSingle();
      if (error || data?.status !== "completed" || data?.recovery_test_fixture !== true) return false;
      const expected = {
        "Voz": `separaciones/${fixture.jobId}/voz.audio`,
        "Batería": `separaciones/${fixture.jobId}/bateria.audio`,
        "Bajo": `separaciones/${fixture.jobId}/bajo.audio`,
        "Resto": `separaciones/${fixture.jobId}/resto.audio`,
      };
      for (const [channel, path] of Object.entries(expected)) {
        if (data.result_paths?.[channel] !== path) return false;
        const object = await ctx.supabaseAdmin.storage.from(BUCKET).download(path);
        if (object.error || !object.data || object.data.size === 0) return false;
      }
      return true;
    },
    cleanup: async fixture => await cleanupFixture(ctx.supabaseAdmin, fixture, true),
  });
  return await handler(req);
}));

type CleanupAdmin = {
  storage: { from(bucket: string): { remove(paths: string[]): Promise<{ error: { message?: string } | null }> } };
  from(table: string): { delete(): { eq(column: string, value: unknown): PromiseLike<{ error: { message?: string } | null }> } };
};

async function cleanupFixture(
  admin: CleanupAdmin,
  fixture: RecoveryTestFixture,
  deleteEnsayo: boolean,
): Promise<void> {
  await cleanupRecoveryFixture(fixture, {
    removeStorage: async paths => {
      const { error } = await admin.storage.from(BUCKET).remove(paths);
      if (error) throw new Error("recovery_fixture_storage_cleanup_failed");
    },
    deleteJob: async jobId => {
      const { error } = await admin.from("sala_separation_jobs").delete().eq("id", jobId);
      if (error) throw new Error("recovery_fixture_job_cleanup_failed");
    },
    deleteEnsayo: async ensayoId => {
      if (!deleteEnsayo) return;
      const { error } = await admin.from("ensayos").delete().eq("id", ensayoId);
      if (error) throw new Error("recovery_fixture_ensayo_cleanup_failed");
    },
  });
}
