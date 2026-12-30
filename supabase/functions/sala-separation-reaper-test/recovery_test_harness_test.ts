import { createRecoveryTestHarness, type RecoveryTestDependencies, type RecoveryTestFixture } from "./recovery_test_harness.ts";

const fixture: RecoveryTestFixture = {
  jobId: "00000000-0000-4000-8000-000000000011",
  ensayoId: "RECOVTEST00000011",
  sourcePath: "recovery-test/fixture/source.wav",
  outputPaths: [
    "separaciones/fixture/voz.audio",
    "separaciones/fixture/bateria.audio",
    "separaciones/fixture/bajo.audio",
    "separaciones/fixture/resto.audio",
  ],
};
const request = (method = "POST", headers = new Headers()) =>
  new Request("https://reaper-test.lab.invalid", { method, headers });
function deps(overrides: Partial<RecoveryTestDependencies> = {}) {
  const events: string[] = [];
  const base: RecoveryTestDependencies = {
    getEnv: name => name === "SALA_RECOVERY_TEST_ENABLED" ? "true" : "false",
    isTrustedService: () => true,
    isLabProject: () => true,
    createFixture: async () => { events.push("create"); return fixture; },
    claimFixture: async id => { if (id !== fixture.jobId) throw new Error("wrong_fixture_id"); events.push("claim"); return "dispatch-token"; },
    dispatch: async id => { if (id !== fixture.jobId) throw new Error("wrong_dispatch_id"); events.push("dispatch"); return 200; },
    finish: async (id, token, accepted) => { events.push(`finish:${id}:${token}:${accepted}`); return true; },
    verify: async value => { if (value.jobId !== fixture.jobId) throw new Error("wrong_verified_fixture"); events.push("verify"); return true; },
    cleanup: async value => { if (value.jobId !== fixture.jobId) throw new Error("wrong_cleaned_fixture"); events.push("cleanup"); },
  };
  return { dependencies: { ...base, ...overrides }, events };
}

Deno.test("test reaper completes one fixture and always cleans it", async () => {
  const { dependencies, events } = deps();
  const response = await createRecoveryTestHarness(dependencies)(request());
  const body = await response.json();
  if (response.status !== 200 || body.state !== "passed" || body.verified_channels !== 4) {
    throw new Error("isolated recovery test should pass");
  }
  if (events.join(",") !== "create,claim,dispatch,finish:00000000-0000-4000-8000-000000000011:dispatch-token:true,verify,cleanup") {
    throw new Error("fixture flow order or cleanup mismatch");
  }
});

Deno.test("test reaper refuses live flags without creating a fixture", async () => {
  let created = false;
  const { dependencies } = deps({
    getEnv: name => name === "SALA_RECOVERY_TEST_ENABLED" ? "true" :
      name === "SALA_LALAL_LIVE_ENABLED" ? "true" : "false",
    createFixture: async () => { created = true; return fixture; },
  });
  const response = await createRecoveryTestHarness(dependencies)(request());
  if (response.status !== 423 || created) throw new Error("live flags must block test fixture creation");
});

Deno.test("test reaper rejects untrusted, browser, and non-LAB calls before seeding", async () => {
  for (const override of [
    { isTrustedService: () => false },
    { isLabProject: () => false },
  ]) {
    let created = false;
    const { dependencies } = deps({
      ...override,
      createFixture: async () => { created = true; return fixture; },
    });
    const response = await createRecoveryTestHarness(dependencies)(request());
    if (response.status < 400 || ![403, 404].includes(response.status) || created) {
      throw new Error("unauthorized or non-LAB request was not blocked");
    }
  }
  let browserCreated = false;
  const { dependencies } = deps({ createFixture: async () => { browserCreated = true; return fixture; } });
  const browser = await createRecoveryTestHarness(dependencies)(request("POST", new Headers({ origin: "https://app.example" })));
  if (browser.status !== 403 || browserCreated) throw new Error("browser-origin request must be rejected");
});

Deno.test("test reaper records dispatch failure and still cleans fixture", async () => {
  const { dependencies, events } = deps({ dispatch: async () => 503 });
  const response = await createRecoveryTestHarness(dependencies)(request());
  const body = await response.json();
  if (response.status !== 502 || body.state !== "failed") throw new Error("failed worker response must fail harness");
  if (!events.some(event => event.endsWith(":false")) || events.at(-1) !== "cleanup") {
    throw new Error("failed dispatch must be finalized and fixture cleaned");
  }
});

Deno.test("test reaper reports cleanup failure instead of claiming success", async () => {
  const { dependencies } = deps({ cleanup: async () => { throw new Error("storage remove failed"); } });
  const response = await createRecoveryTestHarness(dependencies)(request());
  const body = await response.json();
  if (response.status !== 500 || body.state !== "cleanup_failed") {
    throw new Error("cleanup failure must be visible");
  }
});
