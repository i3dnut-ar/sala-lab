// End-to-end in-process integration: durable reaper -> private worker HTTP gate -> job service -> fake provider.
// This test intentionally does not import LalalApiAdapter and performs no network/provider calls.
import { createRecoveryReaper, type RecoveryClaim } from "../sala-separation-reaper/recovery_reaper.ts";
import { createWorkerRequestHandler } from "./worker_handler.ts";
import { runSeparationJob } from "./worker_service.ts";
import type { SeparationLeasePort } from "../sala-separation/leased_worker.ts";
import type { ProviderPort, PrivateStoragePort } from "../sala-separation/pipeline.ts";

const JOB = "00000000-0000-4000-8000-000000000099";
const DISPATCH_TOKEN = "00000000-0000-4000-8000-000000000098";
const row = () => ({
  id: JOB, status: "uploaded", source_bucket: "ensayos-privado", source_path: "ensayos/source.m4a",
  source_duration_seconds: 20, requested_stems: ["vocals", "drum", "bass"],
  idempotency_key: "00000000-0000-4000-8000-000000000001",
  provider_source_id: null as string | null, provider_task_ids: [] as unknown,
  result_paths: {} as Record<string, string>,
});
function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }

class FakeDb {
  data = row();
  from() {
    return {
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: this.data, error: null }) }) }),
      update: (patch: Record<string, unknown>) => ({ eq: async () => {
        Object.assign(this.data, patch);
        return { error: null };
      } }),
    };
  }
}
class FakeLease implements SeparationLeasePort {
  token: string | null = null;
  async claim(_jobId: string, token: string) {
    if (this.token) return null;
    this.token = token;
    return { id: JOB, lease_token: token, lease_expires_at: new Date(Date.now() + 120_000).toISOString(), lease_attempts: 1 };
  }
  async renew(_jobId: string, token: string) { return this.token === token; }
  async release(_jobId: string, token: string) {
    if (this.token !== token) return false;
    this.token = null;
    return true;
  }
  async updateJob(_jobId: string, token: string, patch: Record<string, unknown>) {
    if (this.token !== token) return false;
    Object.assign(db.data, patch);
    return true;
  }
}
class FakeProvider implements ProviderPort {
  readonly calls: string[] = [];
  async upload() { this.calls.push("upload"); return { sourceId: "fake-source" }; }
  async start() { this.calls.push("start"); return { taskId: "fake-task" }; }
  async check() {
    this.calls.push("check");
    return { status: "success" as const, durationSeconds: 20, tracks: [
      { type: "stem" as const, label: "vocals", url: "https://fake.invalid/vocals" },
      { type: "stem" as const, label: "drum", url: "https://fake.invalid/drum" },
      { type: "stem" as const, label: "bass", url: "https://fake.invalid/bass" },
      { type: "back" as const, label: "back", url: "https://fake.invalid/back" },
    ] };
  }
  async download(url: string) {
    this.calls.push("download");
    assert(url.startsWith("https://fake.invalid/"), "only fake media URLs may be downloaded");
    return new Uint8Array([1, 2, 3, 4]);
  }
  async delete(sourceId: string) {
    this.calls.push("delete");
    assert(sourceId === "fake-source", "only fake provider object may be deleted");
  }
}
class FakeStorage implements PrivateStoragePort {
  readonly objects = new Map<string, Uint8Array>();
  async downloadSource(path: string) {
    assert(path === "ensayos/source.m4a", "unexpected source path");
    return new Uint8Array([9, 8, 7]);
  }
  async put(path: string, bytes: Uint8Array) { this.objects.set(path, bytes); }
  async exists(path: string) { return this.objects.has(path); }
}

const db = new FakeDb();
const lease = new FakeLease();
const provider = new FakeProvider();
const storage = new FakeStorage();

Deno.test("durable recovery full HTTP cycle runs only against fake provider", async () => {
  let dispatchCount = 0;
  let finalized: [string, string, boolean] | null = null;
  const worker = createWorkerRequestHandler({
    getEnv: name => ({
      SALA_LALAL_LIVE_ENABLED: "true",
      LALAL_AI_LICENSE_KEY: "test-only-not-a-provider-key",
    })[name],
    isTrustedService: () => true,
    run: jobId => runSeparationJob(db as never, jobId, {
      lease, provider, storage: storage as FakeStorage & { downloadSource(path: string): Promise<Uint8Array> },
      now: () => "2026-12-29T23:00:00.000Z",
    }),
  });

  const reaper = createRecoveryReaper({
    getEnv: name => ({
      SALA_WORKER_DISPATCH_ENABLED: "true",
      SALA_LALAL_LIVE_ENABLED: "true",
    })[name],
    isTrustedService: () => true,
    claimBatch: async (): Promise<RecoveryClaim[]> => [{ job_id: JOB, dispatch_token: DISPATCH_TOKEN }],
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
    method: "POST", headers: { "content-type": "application/json" }, body: "{}",
  }));
  const body = await response.json();

  assert(response.status === 200 && body.state === "processed", "reaper should process request");
  assert(body.claimed === 1 && body.dispatched === 1 && body.failed === 0, "reaper should acknowledge one successful dispatch");
  assert(dispatchCount === 1, "exactly one worker HTTP dispatch expected");
  assert(JSON.stringify(finalized) === JSON.stringify([JOB, DISPATCH_TOKEN, true]), "dispatch reservation must be finalized with its fencing token");
  assert(db.data.status === "completed", "worker should persist completed status");
  assert(Object.keys(db.data.result_paths).length === 4 && storage.objects.size === 4, "four result channels must be persisted in private storage");
  assert(db.data.provider_source_id === "fake-source", "provider source checkpoint must persist");
  assert(JSON.stringify(db.data.provider_task_ids) === JSON.stringify(["fake-task"]), "provider task checkpoint must persist");
  assert(provider.calls.filter(call => call === "download").length === 4, "four fake output channels expected");
  assert(provider.calls.includes("delete"), "fake provider cleanup should run after verified persistence");
  assert(lease.token === null, "worker lease must be released");
});
