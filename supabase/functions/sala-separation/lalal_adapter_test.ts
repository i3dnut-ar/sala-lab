import { LalalApiAdapter } from "./lalal_adapter.ts";
import type { ProviderTaskState } from "./pipeline.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("LALAL adapter: upload/start/check y descarga usan contrato v1.1", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fakeFetch: typeof fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/upload/")) return Response.json({ id: "source-1" });
    if (url.endsWith("/split/multistem/")) return Response.json({ task_id: "task-1" });
    if (url.endsWith("/check/")) return Response.json({ result: {
      "task-1": { status: "success", result: { duration: 15, tracks: [
        { type: "stem", label: "vocals", url: "https://d.lalal.ai/v" },
        { type: "stem", label: "drum", url: "https://d.lalal.ai/d" },
        { type: "stem", label: "bass", url: "https://media.lalal.ai/b" },
        { type: "back", label: "no_multistem", url: "https://d.lalal.ai/back" },
      ] } },
    } });
    if (url === "https://d.lalal.ai/v") return new Response(new Uint8Array([1, 2, 3]));
    throw new Error("unexpected_test_url");
  };
  const adapter = new LalalApiAdapter({ licenseKey: "test-license", enabled: true, fetchImpl: fakeFetch });
  const uploaded = await adapter.upload(new Uint8Array([7, 8]), "ensayo.m4a");
  const started = await adapter.start(uploaded.sourceId, ["vocals", "drum", "bass"], "00000000-0000-4000-8000-000000000001");
  const state: ProviderTaskState = await adapter.check(started.taskId);
  assert(uploaded.sourceId === "source-1" && started.taskId === "task-1", "IDs should be parsed");
  assert(state.status === "success" && state.tracks.length === 4, "all four tracks should be parsed");
  const bytes = await adapter.download("https://d.lalal.ai/v");
  assert(bytes.length === 3, "download bytes should be returned");
  assert(calls.every(call => new Headers(call.init.headers).get("X-License-Key") === "test-license"), "license key header must be sent to API and approved download host");
  const split = calls.find(call => call.url.endsWith("/split/multistem/"))!;
  const body = JSON.parse(String(split.init.body));
  assert(body.presets.splitter === "auto" && body.presets.stem_list.join(",") === "vocals,drum,bass", "multistem request must use explicit auto and three requested stems");
  assert(body.idempotency_key === "00000000-0000-4000-8000-000000000001", "idempotency key must be forwarded");
});

Deno.test("LALAL adapter: bloquea hosts ajenos antes de enviar credenciales", async () => {
  let called = false;
  const fakeFetch: typeof fetch = async () => { called = true; return new Response("no"); };
  const adapter = new LalalApiAdapter({ licenseKey: "test-license", enabled: true, fetchImpl: fakeFetch });
  let rejected = false;
  try { await adapter.download("https://lalal.ai.attacker.example/file"); } catch {
    rejected = true;
  }
  assert(rejected && !called, "untrusted host must be rejected without a request");
});

Deno.test("LALAL adapter: no reenvía la clave a redirección fuera de lalal.ai", async () => {
  const requested: string[] = [];
  const fakeFetch: typeof fetch = async input => {
    requested.push(String(input));
    return new Response(null, { status: 302, headers: { location: "https://attacker.example/steal" } });
  };
  const adapter = new LalalApiAdapter({ licenseKey: "test-license", enabled: true, fetchImpl: fakeFetch });
  let rejected = false;
  try { await adapter.download("https://d.lalal.ai/file"); } catch { rejected = true; }
  assert(rejected && requested.length === 1, "external redirect must not be followed");
});

Deno.test("LALAL adapter: interpreta progreso, cancelación y error", async () => {
  let payload: unknown = { result: { "task-2": { status: "progress", progress: 37 } } };
  const fakeFetch: typeof fetch = async () => Response.json(payload);
  const adapter = new LalalApiAdapter({ licenseKey: "test-license", enabled: true, fetchImpl: fakeFetch });
  let result = await adapter.check("task-2");
  assert(result.status === "progress" && result.progress === 37, "progress should be mapped");
  payload = { result: { "task-2": { status: "cancelled" } } };
  result = await adapter.check("task-2");
  assert(result.status === "cancelled", "cancelled should be mapped");
  payload = { result: { "task-2": { status: "error", error: { code: "inference_error", detail: "private detail" } } } };
  result = await adapter.check("task-2");
  assert(result.status === "error" && result.code === "inference_error", "error code should be normalized");
});

Deno.test("LALAL adapter: delete sólo se invoca explícitamente", async () => {
  const calls: string[] = [];
  const fakeFetch: typeof fetch = async (input, init = {}) => {
    calls.push(String(input));
    assert(init.method === "POST", "delete should use POST");
    return Response.json({});
  };
  const adapter = new LalalApiAdapter({ licenseKey: "test-license", enabled: true, fetchImpl: fakeFetch });
  await adapter.delete("source-1");
  assert(calls.length === 1 && calls[0].endsWith("/delete/"), "delete endpoint should be called once");
});

Deno.test("LALAL adapter: bloqueado por defecto sin autorización explícita", () => {
  let rejected = false;
  try { new LalalApiAdapter({ licenseKey: "test-license", enabled: false, fetchImpl: async () => new Response() }); }
  catch (error) { rejected = error instanceof Error && error.message === "lalal_live_disabled"; }
  assert(rejected, "live adapter must require explicit opt-in");
});
