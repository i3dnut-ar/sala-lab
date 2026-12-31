import { runSeparationJob } from "./worker_service.ts";
import { createRecoveryReaper, type RecoveryClaim } from "../sala-separation-reaper/recovery_reaper.ts";
import { createWorkerRequestHandler } from "./worker_handler.ts";
import type { SeparationLeasePort } from "../sala-separation/leased_worker.ts";
import type { ProviderPort, PrivateStoragePort } from "../sala-separation/pipeline.ts";

const JOB = "00000000-0000-4000-8000-000000000099";
const job = {
  id: JOB, status: "authorized", source_bucket: "ensayos-privado", source_path: "ensayos/source.m4a",
  source_duration_seconds: 20, requested_stems: ["vocals", "drum", "bass"], idempotency_key: "00000000-0000-4000-8000-000000000001",
  provider_source_id: null, provider_task_ids: [], result_paths: {}, upload_attempt_id: null, upload_started_at: null, source_sha256: null,
};
function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
class FakeDb {
  row: { id: string; status: string; source_bucket: string; source_path: string; source_duration_seconds: number; requested_stems: string[]; idempotency_key: string; provider_source_id: string | null; provider_task_ids: unknown; result_paths: Record<string, string>; error_code?: string; upload_attempt_id: string | null; upload_started_at: string | null; source_sha256: string | null } = structuredClone(job);
  updates: Record<string, unknown>[] = [];
  from() {
    return {
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: this.row, error: null }) }) }),
      update: (values: Record<string, unknown>) => ({ eq: async () => { this.updates.push(values); Object.assign(this.row, values); return { error: null }; } }),
    };
  }
}
class FakeLease implements SeparationLeasePort {
  busy = false;
  activeToken: string | null = null;
  onUpdate?: (patch: Record<string, unknown>) => void;
  async claim(_jobId: string, token: string) {
    if (this.busy) return null;
    this.activeToken = token;
    return { id: JOB, lease_token: token, lease_expires_at: new Date().toISOString(), lease_attempts: 1 };
  }
  async renew(_jobId: string, token: string) { return this.activeToken === token; }
  async release(_jobId: string, token: string) { if (this.activeToken !== token) return false; this.activeToken = null; return true; }
  async updateJob(_jobId: string, token: string, patch: Record<string, unknown>) {
    if (this.activeToken !== token) return false;
    this.onUpdate?.(patch);
    return true;
  }
}
class FakeProvider implements ProviderPort {
  calls: string[] = [];
  downloads = 0;
  onUpload?: () => void;
  pending = false;
  async upload() { this.calls.push("upload"); this.onUpload?.(); return { sourceId: "source-1" }; }
  async start() { this.calls.push("start"); return { taskId: "task-1" }; }
  async check() {
    this.calls.push("check");
    if (this.pending) return { status: "progress" as const, progress: 42 };
    return { status: "success" as const, durationSeconds: 20, tracks: [
    { type: "stem" as const, label: "vocals", url: "https://media.test/v" },
    { type: "stem" as const, label: "drum", url: "https://media.test/d" },
    { type: "stem" as const, label: "bass", url: "https://media.test/b" },
    { type: "back" as const, label: "back", url: "https://media.test/r" },
  ] }; }
  async download() { this.downloads++; return new Uint8Array([1,2,3]); }
  async delete() { this.calls.push("delete"); }
}
class FakeStorage implements PrivateStoragePort {
  objects = new Set<string>();
  downloads = 0;
  beforeDownload?: () => void;
  async downloadSource() { this.downloads++; this.beforeDownload?.(); return new Uint8Array([1,2,3]); }
  async put(path: string) { this.objects.add(path); }
  async exists(path: string) { return this.objects.has(path); }
}
Deno.test("internal job runner persists provider checkpoints and final result paths", async () => {
  const db = new FakeDb(), provider = new FakeProvider(), storage = new FakeStorage();
  const lease = new FakeLease();
  lease.onUpdate = patch => { db.updates.push(patch); Object.assign(db.row, patch); };
  storage.beforeDownload = () => assert(lease.activeToken !== null, "source must be read only after lease acquisition");
  const result = await runSeparationJob(db as never, JOB, { lease, provider, storage: storage as FakeStorage & { downloadSource(path: string): Promise<Uint8Array> }, now: () => "2026-12-29T00:00:00.000Z" });
  assert(result.status === "completed", "job should complete");
  assert(db.row.provider_source_id === "source-1", "source id checkpoint persisted");
  assert(typeof db.row.upload_attempt_id === "string" && typeof db.row.upload_started_at === "string", "upload intent evidence persists on successful upload");
  assert(typeof db.row.source_sha256 === "string" && /^[0-9a-f]{64}$/.test(db.row.source_sha256), "source fingerprint persists with upload checkpoint");
  assert(Array.isArray(db.row.provider_task_ids) && db.row.provider_task_ids[0] === "task-1", "task id checkpoint persisted");
  assert(Object.keys(db.row.result_paths).length === 4 && db.row.status === "completed", "result paths and final status persisted");
  const states = db.updates.map(update => update.status).filter(Boolean);
  assert(states.join(",") === "uploading,uploaded,submitted,processing,downloading,persisted,provider_deleted,completed", "state checkpoints must be awaited and ordered");
  assert(provider.calls.includes("delete"), "provider cleanup follows verified persistence");
});
Deno.test("internal job runner resumes from saved provider IDs instead of rejecting partial work", async () => {
  const db = new FakeDb();
  db.row.status = "processing";
  db.row.provider_source_id = "existing-source";
  db.row.provider_task_ids = ["existing-task"];
  const provider = new FakeProvider();
  const storage = new FakeStorage();
  const lease = new FakeLease();
  lease.onUpdate = patch => { db.updates.push(patch); Object.assign(db.row, patch); };
  const result = await runSeparationJob(db as never, JOB, { lease, provider, storage: storage as never });
  assert(result.status === "completed", "checkpointed job should resume");
  assert(!provider.calls.includes("upload") && !provider.calls.includes("start"), "resume must not duplicate upload/start");
  assert(storage.downloads === 0, "source audio is unnecessary after provider upload");
  assert(db.row.status === "completed", "resumed job should complete");
});
Deno.test("internal job runner validates job UUID before database access", async () => {
  let rejected = false;
  try { await runSeparationJob(new FakeDb() as never, "not-a-uuid", { lease: new FakeLease(), provider: new FakeProvider(), storage: new FakeStorage() as never }); } catch { rejected = true; }
  assert(rejected, "invalid job id rejected");
});

Deno.test("internal job runner does not download source when another worker owns the lease", async () => {
  const db = new FakeDb(), lease = new FakeLease(), provider = new FakeProvider(), storage = new FakeStorage();
  lease.busy = true;
  const result = await runSeparationJob(db as never, JOB, { lease, provider, storage: storage as never });
  assert(result.status === "busy", "competing worker returns busy");
  assert(storage.downloads === 0 && provider.calls.length === 0, "no source read or provider calls without lease");
});

Deno.test("stale worker cannot persist a checkpoint after lease ownership changes", async () => {
  const db = new FakeDb(), lease = new FakeLease(), provider = new FakeProvider(), storage = new FakeStorage();
  lease.onUpdate = patch => { db.updates.push(patch); Object.assign(db.row, patch); };
  provider.onUpload = () => { lease.activeToken = "33333333-3333-4333-8333-333333333333"; };
  let rejected = false;
  try { await runSeparationJob(db as never, JOB, { lease, provider, storage: storage as never }); }
  catch (error) { rejected = error instanceof Error && error.message === "separation_lease_lost"; }
  assert(rejected, "stale checkpoint must fail closed");
  assert(db.row.provider_source_id === null, "stale worker must not overwrite provider checkpoint");
  assert(!db.updates.some(update => update.status === "failed"), "stale worker must not mark replacement worker's job failed");
});

Deno.test("un trabajo pendiente libera lease y continúa desde checkpoints en la siguiente ejecución", async () => {
  const db = new FakeDb(), provider = new FakeProvider(), storage = new FakeStorage(), lease = new FakeLease();
  lease.onUpdate = patch => { db.updates.push(patch); Object.assign(db.row, patch); };
  provider.pending = true;
  const first = await runSeparationJob(db as never, JOB, { lease, provider, storage: storage as never });
  assert(first.status === "pending" && db.row.status === "processing", "pending slice must remain recoverable");
  assert(lease.activeToken === null, "lease must be released between slices");
  assert(db.row.provider_source_id === "source-1" && db.row.provider_task_ids instanceof Array, "provider checkpoints must persist");
  provider.pending = false;
  const second = await runSeparationJob(db as never, JOB, { lease, provider, storage: storage as never });
  assert(second.status === "completed", "second slice should finish");
  assert(provider.calls.filter(call => call === "upload").length === 1 && provider.calls.filter(call => call === "start").length === 1, "resume must not repeat upload or submit");
  assert(storage.downloads === 1, "source should only be read in the first slice");
});

// Reaper dispatch is routed into the worker handler in-process; no Supabase or provider network is reachable.
Deno.test("durable recovery full HTTP cycle runs only against fake provider", async () => {
  const db = new FakeDb(), lease = new FakeLease(), provider = new FakeProvider(), storage = new FakeStorage();
  db.row.status = "uploaded";
  lease.onUpdate = patch => { db.updates.push(patch); Object.assign(db.row, patch); };
  let dispatchCount = 0;
  let finalized: [string, string, boolean] | null = null;

  const worker = createWorkerRequestHandler({
    getEnv: name => ({
      SALA_LALAL_LIVE_ENABLED: "true",
      LALAL_AI_LICENSE_KEY: "test-only-not-a-provider-key",
    })[name],
    isTrustedService: () => true,
    run: jobId => runSeparationJob(db as never, jobId, {
      lease, provider, storage: storage as never,
      now: () => "2026-12-29T23:00:00.000Z",
    }),
  });
  const reaper = createRecoveryReaper({
    getEnv: name => ({
      SALA_WORKER_DISPATCH_ENABLED: "true",
      SALA_LALAL_LIVE_ENABLED: "true",
    })[name],
    isTrustedService: () => true,
    claimBatch: async (): Promise<RecoveryClaim[]> => [{
      job_id: JOB,
      dispatch_token: "00000000-0000-4000-8000-000000000098",
    }],
    finish: async (jobId, token, accepted) => {
      finalized = [jobId, token, accepted];
      return true;
    },
    dispatch: async jobId => {
      dispatchCount++;
      const response = await worker(new Request("https://worker.test/functions/v1/sala-separation-worker", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ job_id: jobId }),
      }));
      return response.status;
    },
  });
  const response = await reaper(new Request("https://reaper.test/functions/v1/sala-separation-reaper", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  }));
  const body = await response.json();

  assert(response.status === 200 && body.state === "processed", "reaper should process request");
  assert(body.claimed === 1 && body.dispatched === 1 && body.failed === 0, "one dispatch should be acknowledged");
  assert(dispatchCount === 1, "exactly one worker HTTP dispatch expected");
  assert(JSON.stringify(finalized) === JSON.stringify([
    JOB, "00000000-0000-4000-8000-000000000098", true,
  ]), "reservation must be finalized with its fencing token");
  assert(db.row.status === "completed", "worker should persist completed status");
  assert(Object.keys(db.row.result_paths).length === 4 && storage.objects.size === 4, "four result channels should persist");
  assert(db.row.provider_source_id === "source-1", "fake provider source checkpoint should persist");
  assert(JSON.stringify(db.row.provider_task_ids) === JSON.stringify(["task-1"]), "fake provider task checkpoint should persist");
  assert(provider.downloads === 4, "four fake outputs should download");
  assert(provider.calls.includes("delete"), "fake provider cleanup should run after persistence");
  assert(lease.activeToken === null, "worker lease should be released");
});


Deno.test("transient worker failures preserve the resumable checkpoint for the reaper", async () => {
  const db = new FakeDb(), lease = new FakeLease(), storage = new FakeStorage();
  lease.onUpdate = patch => { db.updates.push(patch); Object.assign(db.row, patch); };
  const provider = new class extends FakeProvider {
    override async start(): Promise<never> { this.calls.push("start"); throw new Error("lalal_http_503"); }
  }();
  let rejected = false;
  try { await runSeparationJob(db as never, JOB, { lease, provider, storage: storage as never }); }
  catch { rejected = true; }
  assert(rejected, "transient provider failure should propagate to HTTP handler");
  assert(db.row.status === "submitted", "transient failure must retain its last resumable status");
  assert(db.row.error_code === "worker_retryable_failure", "transient failure should be classified for retry");
  assert(lease.activeToken === null, "lease must be released after transient failure");
});

Deno.test("deterministic provider task errors become terminal and require review", async () => {
  const db = new FakeDb(), lease = new FakeLease(), storage = new FakeStorage();
  db.row.status = "processing";
  db.row.provider_source_id = "existing-source";
  db.row.provider_task_ids = ["existing-task"];
  lease.onUpdate = patch => { db.updates.push(patch); Object.assign(db.row, patch); };
  const provider = new class extends FakeProvider {
    override async check(): Promise<never> { this.calls.push("check"); throw new Error("provider_task_cancelled"); }
  }();
  let rejected = false;
  try { await runSeparationJob(db as never, JOB, { lease, provider, storage: storage as never }); }
  catch { rejected = true; }
  assert(rejected, "terminal provider task failure should propagate");
  assert(db.row.status === "failed", "deterministic provider task failure must be terminal");
  assert(db.row.error_code === "worker_terminal_failure", "terminal failure should be explicitly classified");
});


Deno.test("ambiguous upload failure stops automatic retry to prevent duplicate provider uploads", async () => {
  const db = new FakeDb(), lease = new FakeLease(), storage = new FakeStorage();
  lease.onUpdate = patch => { db.updates.push(patch); Object.assign(db.row, patch); };
  const provider = new class extends FakeProvider {
    override async upload(): Promise<never> { this.calls.push("upload"); throw new Error("network_timeout"); }
  }();
  let rejected = false;
  try { await runSeparationJob(db as never, JOB, { lease, provider, storage: storage as never }); }
  catch { rejected = true; }
  assert(rejected, "ambiguous upload failure should propagate");
  assert(db.row.status === "upload_review", "ambiguous upload must be quarantined outside automatic recovery");
  assert(db.row.error_code === "upload_outcome_unknown_manual_review", "ambiguous upload must require manual reconciliation");
  assert(typeof db.row.upload_attempt_id === "string" && /^[0-9a-f-]{36}$/i.test(db.row.upload_attempt_id), "upload attempt id must be persisted before network upload");
  assert(typeof db.row.upload_started_at === "string", "upload start timestamp must be persisted before network upload");
  assert(typeof db.row.source_sha256 === "string" && /^[0-9a-f]{64}$/.test(db.row.source_sha256), "source SHA-256 must be persisted before network upload");
  assert(lease.activeToken === null, "lease must be released after ambiguous upload");
  let retryRejected = false;
  try { await runSeparationJob(db as never, JOB, { lease, provider, storage: storage as never }); }
  catch (error) { retryRejected = error instanceof Error && error.message === "separation_job_not_resumable"; }
  assert(retryRejected, "quarantined upload must not be retried automatically");
  assert(provider.calls.filter(call => call === "upload").length === 1, "ambiguous upload must never be duplicated by worker retry");
});


Deno.test("interrupción después de upload exitoso pero antes de guardar source_id queda en revisión y no duplica upload", async () => {
  const db = new FakeDb(), storage = new FakeStorage();
  const provider = new FakeProvider();
  let failSourceCheckpoint = true;
  const lease = new class extends FakeLease {
    override async updateJob(jobId: string, token: string, patch: Record<string, unknown>) {
      if (failSourceCheckpoint && patch.provider_source_id === "source-1" && !patch.provider_task_ids) {
        failSourceCheckpoint = false;
        throw new Error("simulated_checkpoint_write_interruption");
      }
      return await super.updateJob(jobId, token, patch);
    }
  }();
  lease.onUpdate = patch => { db.updates.push(patch); Object.assign(db.row, patch); };

  let interrupted = false;
  try { await runSeparationJob(db as never, JOB, { lease, provider, storage: storage as never }); }
  catch { interrupted = true; }
  assert(interrupted, "checkpoint interruption must surface");
  assert(provider.calls.filter(call => call === "upload").length === 1, "provider upload happened exactly once");
  assert(db.row.status === "upload_review", "unknown upload outcome must be quarantined");
  assert(db.row.error_code === "upload_outcome_unknown_manual_review", "manual review reason must be persisted");

  let retryRejected = false;
  try { await runSeparationJob(db as never, JOB, { lease, provider, storage: storage as never }); }
  catch (error) { retryRejected = error instanceof Error && error.message === "separation_job_not_resumable"; }
  assert(retryRejected, "worker must reject automatic retry after ambiguous upload");
  assert(provider.calls.filter(call => call === "upload").length === 1, "no duplicate upload after interruption");
});

Deno.test("interrupción al persistir un canal conserva checkpoints y reanuda sin repetir upload ni submit", async () => {
  const db = new FakeDb(), lease = new FakeLease(), provider = new FakeProvider();
  let failOnce = true;
  const storage = new class extends FakeStorage {
    override async put(path: string, bytes: Uint8Array, contentType: string) {
      if (failOnce && path.endsWith("/bateria.audio")) {
        failOnce = false;
        throw new Error("simulated_runtime_interruption_during_storage_write");
      }
      await super.put(path, bytes, contentType);
    }
  }();
  lease.onUpdate = patch => { db.updates.push(patch); Object.assign(db.row, patch); };

  let interrupted = false;
  try { await runSeparationJob(db as never, JOB, { lease, provider, storage: storage as never }); }
  catch { interrupted = true; }
  assert(interrupted, "storage interruption must surface");
  assert(db.row.status === "downloading", "job must retain a resumable checkpoint");
  assert(db.row.result_paths["Voz"] === `separaciones/${JOB}/voz.audio`, "first verified channel checkpoint must persist");
  assert(storage.objects.has(`separaciones/${JOB}/voz.audio`), "first channel must remain in private storage");

  const resumed = await runSeparationJob(db as never, JOB, { lease, provider, storage: storage as never });
  assert(resumed.status === "completed", "worker must finish from persisted channel checkpoint");
  assert(provider.calls.filter(call => call === "upload").length === 1, "resume must not repeat upload");
  assert(provider.calls.filter(call => call === "start").length === 1, "resume must not repeat task submission");
  assert(provider.downloads === 5, "only the interrupted channel and remaining channels should be downloaded");
  assert(Object.keys(db.row.result_paths).length === 4, "all four verified channels must be persisted");
});
