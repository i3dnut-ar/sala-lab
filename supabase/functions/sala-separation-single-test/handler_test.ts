import { createSingleTestHandler } from "./handler.ts";
const JOB = "00000000-0000-4000-8000-000000000099";
function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function deps(overrides: Record<string, unknown> = {}) {
  const env: Record<string, string> = {
    SALA_LALAL_SINGLE_TEST_ENABLED: "true", SALA_LALAL_SINGLE_TEST_JOB_ID: JOB,
    SUPABASE_URL: "https://vajuymdinxiykycvmvmy.supabase.co", LALAL_AI_LICENSE_KEY: "test-only",
  };
  return {
    getEnv: (name: string) => env[name], isTrustedService: () => true,
    run: async (jobId: string) => ({ status: "completed" as const, jobId }),
    ...overrides,
  };
}
function request(body = JSON.stringify({ job_id: JOB }), headers = new Headers(), method = "POST") {
  return new Request("https://single-test.test", { method, headers, body: method === "GET" ? undefined : body });
}
Deno.test("single-test gate accepts only the exact allowlisted job", async () => {
  let invoked = "";
  const handler = createSingleTestHandler({ ...deps(), run: async (id: string) => { invoked = id; return { status: "completed", jobId: id }; } });
  const ok = await handler(request());
  const denied = await handler(request(JSON.stringify({ job_id: "00000000-0000-4000-8000-000000000100" })));
  assert(ok.status === 200 && invoked === JOB, "allowlisted job should run");
  assert(denied.status === 403 && invoked === JOB, "other job must never run");
});
Deno.test("single-test gate is disabled by default and requires trusted server auth", async () => {
  let called = false;
  const base = deps({ run: async () => { called = true; return { status: "completed" }; } });
  const disabled = createSingleTestHandler({ ...base, getEnv: (name: string) => name === "SALA_LALAL_SINGLE_TEST_ENABLED" ? "false" : (base.getEnv as (n: string) => string | undefined)(name) });
  const untrusted = createSingleTestHandler({ ...base, isTrustedService: () => false });
  assert((await disabled(request())).status === 423, "disabled flag must block");
  assert((await untrusted(request())).status === 403 && !called, "untrusted request must block");
});
Deno.test("single-test gate rejects browser origin and non-POST", async () => {
  let called = false;
  const handler = createSingleTestHandler({ ...deps(), run: async () => { called = true; return { status: "completed" }; } });
  const origin = await handler(request(JSON.stringify({ job_id: JOB }), new Headers({ origin: "https://app.test" })));
  const method = await handler(request("{}", new Headers(), "GET"));
  assert(origin.status === 403 && method.status === 405 && !called, "browser and non-POST requests must block");
});
Deno.test("single-test gate rejects non-LAB project and missing provider license", async () => {
  const base = deps();
  const wrongProject = createSingleTestHandler({ ...base, getEnv: (name: string) => name === "SUPABASE_URL" ? "https://production.supabase.co" : (base.getEnv as (n: string) => string | undefined)(name) });
  const noKey = createSingleTestHandler({ ...base, getEnv: (name: string) => name === "LALAL_AI_LICENSE_KEY" ? undefined : (base.getEnv as (n: string) => string | undefined)(name) });
  assert((await wrongProject(request())).status === 403, "production project must block");
  assert((await noKey(request())).status === 503, "missing provider key must block");
});
Deno.test("single-test gate returns pending without scheduling automatic continuation", async () => {
  const handler = createSingleTestHandler({ ...deps(), run: async () => ({ status: "pending", progress: 20 }) });
  const response = await handler(request());
  const body = await response.json();
  assert(response.status === 202 && body.continuation === "manual_resume_only", "pending result requires manual resume");
});
