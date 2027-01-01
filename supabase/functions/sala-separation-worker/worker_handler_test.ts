import { createWorkerRequestHandler } from "./worker_handler.ts";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
const enabled = () => ({
  getEnv: (name: string) => ({
    SALA_WORKER_DISPATCH_ENABLED: "true",
    SALA_LALAL_LIVE_ENABLED: "true",
    LALAL_AI_LICENSE_KEY: "test-license",
  } as Record<string, string>)[name],
  isTrustedService: () => true,
  run: async (jobId: string) => ({ status: "completed" as const, jobId }),
});
const request = (method = "POST", body = '{"job_id":"00000000-0000-4000-8000-000000000099"}', headers = new Headers()) =>
  new Request("https://worker.test", { method, headers, body: method === "GET" ? undefined : body });

Deno.test("worker HTTP gate rejects non-POST methods", async () => {
  let called = false;
  const handler = createWorkerRequestHandler({ ...enabled(), run: async () => { called = true; return { status: "completed" }; } });
  const response = await handler(request("GET"));
  assert(response.status === 405 && !called, "GET must be rejected before execution");
});

Deno.test("worker HTTP gate rejects browser Origin", async () => {
  let called = false;
  const headers = new Headers({ origin: "https://app.example" });
  const handler = createWorkerRequestHandler({ ...enabled(), run: async () => { called = true; return { status: "completed" }; } });
  const response = await handler(request("POST", undefined, headers));
  assert(response.status === 403 && !called, "browser origin must be rejected");
});

Deno.test("worker HTTP gate rejects requests without verified secret auth context", async () => {
  let called = false;
  const handler = createWorkerRequestHandler({ ...enabled(), isTrustedService: () => false, run: async () => { called = true; return { status: "completed" }; } });
  const response = await handler(request());
  assert(response.status === 403 && !called, "untrusted auth context must be rejected");
});

Deno.test("worker HTTP gate remains disabled unless explicit live flag is true", async () => {
  let called = false;
  const deps = { ...enabled(), getEnv: (name: string) => name === "LALAL_AI_LICENSE_KEY" ? "test-license" : undefined, run: async () => { called = true; return { status: "completed" as const }; } };
  const response = await createWorkerRequestHandler(deps)(request());
  assert(response.status === 423 && !called, "live provider must remain disabled by default");
});


Deno.test("worker HTTP gate requires the independent dispatch flag", async () => {
  let called = false;
  const deps = {
    ...enabled(),
    getEnv: (name: string) => name === "SALA_LALAL_LIVE_ENABLED" ? "true" :
      name === "LALAL_AI_LICENSE_KEY" ? "test-license" : undefined,
    run: async () => { called = true; return { status: "completed" as const }; },
  };
  const response = await createWorkerRequestHandler(deps)(request());
  assert(response.status === 423 && !called, "worker dispatch flag must independently block execution");
});

Deno.test("worker HTTP gate rejects missing provider key", async () => {
  let called = false;
  const deps = { ...enabled(), getEnv: (name: string) => name === "SALA_WORKER_DISPATCH_ENABLED" || name === "SALA_LALAL_LIVE_ENABLED" ? "true" : undefined, run: async () => { called = true; return { status: "completed" as const }; } };
  const response = await createWorkerRequestHandler(deps)(request());
  assert(response.status === 503 && !called, "missing key must stop execution");
});

Deno.test("worker HTTP gate rejects malformed JSON and invalid job id shape", async () => {
  const handler = createWorkerRequestHandler(enabled());
  const malformed = await handler(request("POST", "{"));
  const missing = await handler(request("POST", "{}"));
  assert(malformed.status === 400 && missing.status === 400, "invalid bodies must return 400");
});

Deno.test("worker HTTP gate invokes worker only after all gates pass", async () => {
  let received = "";
  const deps = { ...enabled(), run: async (jobId: string) => { received = jobId; return { status: "completed" as const, jobId }; } };
  const response = await createWorkerRequestHandler(deps)(request());
  const body = await response.json();
  assert(response.status === 200 && received === "00000000-0000-4000-8000-000000000099" && body.ok === true, "valid request reaches worker");
});

Deno.test("worker HTTP gate maps busy and known worker errors", async () => {
  const busy = createWorkerRequestHandler({ ...enabled(), run: async () => ({ status: "busy" as const }) });
  const notFound = createWorkerRequestHandler({ ...enabled(), run: async () => { throw new Error("separation_job_not_found"); } });
  const conflict = createWorkerRequestHandler({ ...enabled(), run: async () => { throw new Error("separation_job_recovery_required"); } });
  assert((await busy(request())).status === 409, "busy worker maps to conflict");
  assert((await notFound(request())).status === 404, "missing job maps to 404");
  assert((await conflict(request())).status === 409, "recovery required maps to conflict");
});

Deno.test("worker HTTP gate returns 202 for a pending checkpoint slice", async () => {
  const handler = createWorkerRequestHandler({ ...enabled(), run: async () => ({ status: "pending" as const, progress: 35 }) });
  const response = await handler(request());
  const body = await response.json();
  assert(response.status === 202 && body.retry_scheduled === true, "pending work should be accepted for continuation");
});
