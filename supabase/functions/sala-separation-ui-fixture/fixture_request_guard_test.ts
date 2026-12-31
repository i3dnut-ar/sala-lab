import { guardFixtureRequest } from "./fixture_request_guard.ts";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

const safeEnv = {
  SUPABASE_URL: "https://vajuymdinxiykycvmvmy.supabase.co",
  SALA_UI_FIXTURE_TEST_ENABLED: "true",
  SALA_WORKER_DISPATCH_ENABLED: "false",
  SALA_LALAL_LIVE_ENABLED: "false",
};

function request(method = "POST", origin: string | null = "https://i3dnut-ar.github.io"): Request {
  const headers = new Headers();
  if (origin) headers.set("origin", origin);
  return new Request("https://fixture.example.test", { method, headers });
}

async function expectError(response: Response | null, status: number, error: string) {
  assert(response, `expected ${status} ${error} response`);
  assert(response.status === status, `expected status ${status}, got ${response.status}`);
  const body = await response.json();
  assert(body.error === error, `expected ${error}, got ${body.error}`);
}

Deno.test("fixture handler allows POST only on LAB with harness enabled and live flags off", () => {
  assert(guardFixtureRequest(request(), safeEnv) === null, "safe LAB request should pass guards");
});

Deno.test("fixture handler rejects non-POST methods", async () => {
  await expectError(guardFixtureRequest(request("GET"), safeEnv), 405, "method_not_allowed");
});

Deno.test("fixture handler rejects browser origins outside the allowlist", async () => {
  await expectError(guardFixtureRequest(request("POST", "https://attacker.example"), safeEnv), 403, "origin_not_allowed");
  const preflight = guardFixtureRequest(request("OPTIONS", "https://attacker.example"), safeEnv);
  assert(preflight?.status === 403, "untrusted preflight should be rejected");
});

Deno.test("fixture handler rejects non-LAB or malformed Supabase URLs", async () => {
  await expectError(guardFixtureRequest(request(), { ...safeEnv, SUPABASE_URL: "https://production.supabase.co" }), 404, "lab_project_only");
  await expectError(guardFixtureRequest(request(), { ...safeEnv, SUPABASE_URL: "not a url" }), 404, "lab_project_only");
});

Deno.test("fixture handler rejects when the opt-in harness flag is disabled", async () => {
  await expectError(guardFixtureRequest(request(), { ...safeEnv, SALA_UI_FIXTURE_TEST_ENABLED: "false" }), 404, "fixture_harness_disabled");
  await expectError(guardFixtureRequest(request(), { ...safeEnv, SALA_UI_FIXTURE_TEST_ENABLED: undefined }), 404, "fixture_harness_disabled");
});

Deno.test("fixture handler blocks if either real-processing flag is enabled", async () => {
  await expectError(guardFixtureRequest(request(), { ...safeEnv, SALA_WORKER_DISPATCH_ENABLED: "true" }), 423, "live_processing_flags_must_remain_disabled");
  await expectError(guardFixtureRequest(request(), { ...safeEnv, SALA_LALAL_LIVE_ENABLED: "true" }), 423, "live_processing_flags_must_remain_disabled");
});

Deno.test("fixture handler answers allowed CORS preflight without entering the fixture flow", () => {
  const response = guardFixtureRequest(request("OPTIONS"), safeEnv);
  assert(response?.status === 200, "allowed preflight should return 200");
  assert(response.headers.get("Access-Control-Allow-Origin") === "https://i3dnut-ar.github.io", "allowed origin should be echoed");
});
