import { runSeparationPipeline, type ProviderPort, type PrivateStoragePort, type ProviderTaskState } from "./pipeline.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

class FakeProvider implements ProviderPort {
  calls: string[] = [];
  deleted = false;
  pollCount = 0;
  failDownloadAt = "";
  async upload(_source: Uint8Array, _filename: string) {
    this.calls.push("upload");
    return { sourceId: "source-test" };
  }
  async start(_sourceId: string, stems: string[], _key: string) {
    this.calls.push("start");
    assert(stems.join(",") === "vocals,drum,bass", "stem order should be stable");
    return { taskId: "task-test" };
  }
  async check(_taskId: string): Promise<ProviderTaskState> {
    this.calls.push("check");
    this.pollCount++;
    return this.pollCount === 1
      ? { status: "progress", progress: 45 }
      : { status: "success", durationSeconds: 12, tracks: [
          { type: "stem", label: "vocals", url: "https://media.test/vocals" },
          { type: "stem", label: "drum", url: "https://media.test/drum" },
          { type: "stem", label: "bass", url: "https://media.test/bass" },
          { type: "back", label: "no_multistem", url: "https://media.test/back" },
        ] };
  }
  async download(url: string) {
    this.calls.push("download");
    if (this.failDownloadAt && url.endsWith(this.failDownloadAt)) throw new Error("download_failed");
    return new Uint8Array([1, 2, 3, 4]);
  }
  async delete(_sourceId: string) {
    this.calls.push("delete");
    this.deleted = true;
  }
}
class FakeStorage implements PrivateStoragePort {
  objects = new Map<string, Uint8Array>();
  failPutAt = "";
  contentTypes = new Map<string, string>();
  async put(path: string, bytes: Uint8Array, contentType: string) {
    if (this.failPutAt && path.endsWith(this.failPutAt)) throw new Error("storage_write_failed");
    this.objects.set(path, bytes);
    this.contentTypes.set(path, contentType);
  }
  async exists(path: string) { return this.objects.has(path); }
}

const input = {
  jobId: "job-123",
  source: new Uint8Array([9, 8, 7]),
  filename: "ensayo.m4a",
  stems: ["vocals", "drum", "bass"] as ("vocals" | "drum" | "bass")[],
  idempotencyKey: "00000000-0000-4000-8000-000000000001",
  maxPollAttempts: 4,
};

Deno.test("circuito completo simulado: upload, split, polling, cuatro descargas, Storage y cleanup", async () => {
  const provider = new FakeProvider();
  const storage = new FakeStorage();
  const states: string[] = [];
  const result = await runSeparationPipeline({ ...input, onEvent: e => states.push(e.state) }, provider, storage);
  assert(result.status === "completed", "pipeline must complete");
  assert(Object.keys(result.channels).join(",") === "Voz,Batería,Bajo,Resto", "four channels expected");
  assert(storage.objects.size === 4, "four private objects expected");
  assert([...storage.contentTypes.values()].every(type => type === "audio/mp4"),
    "M4A source outputs must use an allowed audio MIME type");
  assert(provider.deleted, "provider data deleted after persistence verification");
  assert(states.includes("persisted") && states.includes("provider_deleted") && states.includes("completed"), "expected state transitions");
  assert(provider.calls.filter(x => x === "download").length === 4, "four tracks downloaded");
});

Deno.test("no elimina origen del proveedor si falla descarga o persistencia", async () => {
  const provider = new FakeProvider();
  provider.failDownloadAt = "back";
  const storage = new FakeStorage();
  let failed = false;
  try { await runSeparationPipeline(input, provider, storage); } catch { failed = true; }
  assert(failed, "pipeline should fail");
  assert(!provider.deleted, "provider source must be retained for recovery");
});

Deno.test("no acepta una respuesta sin residual único", async () => {
  const provider = new FakeProvider();
  const original = provider.check.bind(provider);
  provider.check = async id => {
    const result = await original(id);
    if (result.status === "success") return { ...result, tracks: result.tracks.filter(t => t.type !== "back") };
    return result;
  };
  const storage = new FakeStorage();
  let failed = false;
  try { await runSeparationPipeline(input, provider, storage); } catch { failed = true; }
  assert(failed, "missing residual must fail");
  assert(!provider.deleted, "provider data must be retained");
});

Deno.test("agotamiento del presupuesto de polling devuelve pending sin borrar el origen", async () => {
  const provider = new FakeProvider();
  provider.check = async () => ({ status: "progress", progress: 10 });
  const storage = new FakeStorage();
  const result = await runSeparationPipeline({ ...input, maxPollAttempts: 2 }, provider, storage);
  assert(result.status === "pending" && result.progress === 10, "poll slice should return pending");
  assert(!provider.deleted, "provider source must be retained");
});

Deno.test("reanuda desde source/task y conserva pistas ya persistidas", async () => {
  const provider = new FakeProvider();
  const storage = new FakeStorage();
  const saved = "separaciones/job-123/voz.audio";
  storage.objects.set(saved, new Uint8Array([7]));
  const result = await runSeparationPipeline({
    ...input, source: undefined,
    checkpoint: { providerSourceId: "existing-source", providerTaskId: "existing-task", resultPaths: { "Voz": saved } },
  }, provider, storage);
  assert(result.status === "completed", "resumed pipeline should complete");
  assert(!provider.calls.includes("upload") && !provider.calls.includes("start"), "resume must not duplicate upload or submit");
  assert(provider.calls.filter(call => call === "download").length === 3, "only missing channels should download");
  assert(result.channels["Voz"] === saved, "existing verified channel should be retained");
});


Deno.test("reanuda después de provider_deleted sin repetir el cleanup externo", async () => {
  const provider = new FakeProvider();
  const storage = new FakeStorage();
  for (const channel of ["voz", "bateria", "bajo", "resto"]) {
    storage.objects.set(`separaciones/job-123/${channel}.audio`, new Uint8Array([1]));
  }
  const result = await runSeparationPipeline({
    ...input,
    source: undefined,
    checkpoint: {
      providerSourceId: "already-cleaned-source",
      providerTaskId: "already-finished-task",
      providerDeleted: true,
      sourceDurationSeconds: 12,
      resultPaths: {
        "Voz": "separaciones/job-123/voz.audio",
        "Batería": "separaciones/job-123/bateria.audio",
        "Bajo": "separaciones/job-123/bajo.audio",
        "Resto": "separaciones/job-123/resto.audio",
      },
    },
  }, provider, storage);
  assert(result.status === "completed", "recovery should finish the job");
  assert(result.sourceDurationSeconds === 12, "saved source duration should be retained");
  assert(!provider.calls.includes("check") && !provider.calls.includes("download") && !provider.calls.includes("delete"),
    "confirmed provider cleanup must resume from verified storage without provider calls");
});
