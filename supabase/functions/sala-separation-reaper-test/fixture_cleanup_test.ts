import { cleanupRecoveryFixture } from "./fixture_cleanup.ts";
import type { RecoveryTestFixture } from "./recovery_test_harness.ts";

const fixture: RecoveryTestFixture = {
  jobId: "00000000-0000-4000-8000-000000000011",
  ensayoId: "RECOVTEST00000011",
  sourcePath: "recovery-test/fixture/source.wav",
  outputPaths: ["separaciones/fixture/voz.audio", "separaciones/fixture/bateria.audio"],
};

Deno.test("storage cleanup failure preserves database identifiers for retry", async () => {
  const calls: string[] = [];
  let rejected = false;
  try {
    await cleanupRecoveryFixture(fixture, {
      removeStorage: async paths => {
        calls.push("storage");
        if (paths.length !== 3) throw new Error("expected source and outputs");
        throw new Error("storage temporarily unavailable");
      },
      deleteJob: async () => { calls.push("job"); },
      deleteEnsayo: async () => { calls.push("ensayo"); },
    });
  } catch { rejected = true; }
  if (!rejected || calls.join(",") !== "storage") {
    throw new Error("DB rows must remain when object removal fails");
  }
});

Deno.test("fixture cleanup is ordered and repeatable after successful storage removal", async () => {
  const calls: string[] = [];
  await cleanupRecoveryFixture(fixture, {
    removeStorage: async () => { calls.push("storage"); },
    deleteJob: async id => { if (id !== fixture.jobId) throw new Error("wrong job"); calls.push("job"); },
    deleteEnsayo: async id => { if (id !== fixture.ensayoId) throw new Error("wrong ensayo"); calls.push("ensayo"); },
  });
  if (calls.join(",") !== "storage,job,ensayo") throw new Error("cleanup ordering mismatch");
});
