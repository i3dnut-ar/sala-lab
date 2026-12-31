import { runLeasedSeparationWorker, type SeparationLeasePort } from "./leased_worker.ts";
import type { ProviderPort, PrivateStoragePort } from "./pipeline.ts";

const JOB = "00000000-0000-4000-8000-000000000099";
function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }

class FakeLease implements SeparationLeasePort {
  held = false;
  renewResult = true;
  onRenew: (() => void | Promise<void>) | null = null;
  claims = 0;
  releases = 0;
  async claim(jobId: string, token: string) {
    this.claims++;
    if (this.held) return null;
    this.held = true;
    return { id: jobId, lease_token: token, lease_expires_at: new Date(Date.now()+120000).toISOString(), lease_attempts: 1 };
  }
  async renew() { await this.onRenew?.(); return this.renewResult; }
  async release() { this.releases++; this.held = false; return true; }
}
class FakeProvider implements ProviderPort {
  calls: string[] = [];
  async upload(_source: Uint8Array, _filename: string) { this.calls.push("upload"); return { sourceId: "src" }; }
  async start() { this.calls.push("start"); return { taskId: "task" }; }
  async check() { this.calls.push("check"); return { status: "success" as const, durationSeconds: 10, tracks: [
    { type: "stem" as const, label: "vocals", url: "https://media.test/v" },
    { type: "stem" as const, label: "drum", url: "https://media.test/d" },
    { type: "stem" as const, label: "bass", url: "https://media.test/b" },
    { type: "back" as const, label: "back", url: "https://media.test/r" },
  ] }; }
  async download() { this.calls.push("download"); return new Uint8Array([1]); }
  async delete() { this.calls.push("delete"); }
}
class FakeStorage implements PrivateStoragePort {
  objects = new Set<string>();
  async put(path: string) { this.objects.add(path); }
  async exists(path: string) { return this.objects.has(path); }
}
const input = {
  jobId: JOB, source: new Uint8Array([1]), filename: "test.m4a",
  stems: ["vocals", "drum", "bass"] as ("vocals"|"drum"|"bass")[],
  idempotencyKey: "00000000-0000-4000-8000-000000000001",
};

Deno.test("worker reclama lease y libera al completar el pipeline", async () => {
  const lease = new FakeLease(), provider = new FakeProvider(), storage = new FakeStorage();
  const result = await runLeasedSeparationWorker(input, lease, provider, storage);
  assert(result.status === "completed", "worker should complete");
  assert(lease.claims === 1 && lease.releases === 1 && !lease.held, "lease must be released");
  assert(storage.objects.size === 4, "all private tracks should be persisted");
});

Deno.test("worker concurrente no llama al proveedor si el lease está ocupado", async () => {
  const lease = new FakeLease(); lease.held = true;
  const provider = new FakeProvider();
  const result = await runLeasedSeparationWorker(input, lease, provider, new FakeStorage());
  assert(result.status === "busy", "second worker should be rejected");
  assert(provider.calls.length === 0, "provider must not be called");
});

Deno.test("worker valida UUID antes de reclamar", async () => {
  const lease = new FakeLease();
  let rejected = false;
  try { await runLeasedSeparationWorker({ ...input, jobId: "bad" }, lease, new FakeProvider(), new FakeStorage()); } catch { rejected = true; }
  assert(rejected && lease.claims === 0, "invalid id must not reach RPC");
});

Deno.test("worker aborta pasos siguientes si pierde el lease", async () => {
  const lease = new FakeLease();
  const provider = new FakeProvider();
  lease.renewResult = false;
  let signalUploadStarted!: () => void;
  const uploadStarted = new Promise<void>(resolve => { signalUploadStarted = resolve; });
  lease.onRenew = async () => { await uploadStarted; };
  const originalUpload = provider.upload.bind(provider);
  provider.upload = async (...args: Parameters<ProviderPort["upload"]>) => {
    signalUploadStarted();
    await new Promise(resolve => setTimeout(resolve, 1));
    return originalUpload(...args);
  };
  // Let the upload begin, then lose the lease before the worker can submit the task.
  let rejected = false;
  try {
    await runLeasedSeparationWorker({ ...input, heartbeatMs: 1 }, lease, provider, new FakeStorage());
  } catch (error) { rejected = error instanceof Error && error.message === "separation_lease_lost"; }
  assert(rejected, "lost lease must abort worker");
  assert(provider.calls.join(",") === "upload", "worker must stop before starting the task");
  assert(lease.releases === 1, "worker still attempts token-protected release");
});
