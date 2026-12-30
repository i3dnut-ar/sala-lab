// Pure orchestration for the LAB-only fake-provider recovery round trip.
export type RecoveryTestFixture = {
  jobId: string;
  ensayoId: string;
  sourcePath: string;
  outputPaths: string[];
};
export type RecoveryTestDependencies = {
  getEnv(name: string): string | undefined;
  isTrustedService(): boolean;
  isLabProject(): boolean;
  createFixture(): Promise<RecoveryTestFixture>;
  claimFixture(jobId: string): Promise<string>;
  dispatch(jobId: string): Promise<number>;
  finish(jobId: string, token: string, accepted: boolean): Promise<boolean>;
  verify(fixture: RecoveryTestFixture): Promise<boolean>;
  cleanup(fixture: RecoveryTestFixture): Promise<void>;
};
const json = (status: number, body: Record<string, unknown>) => new Response(
  JSON.stringify(body),
  { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
);

export function createRecoveryTestHarness(deps: RecoveryTestDependencies) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
    if (req.headers.has("origin")) return json(403, { error: "browser_origin_not_allowed" });
    if (!deps.isTrustedService()) return json(403, { error: "service_role_required" });
    if (!deps.isLabProject()) return json(404, { error: "lab_project_only" });
    if (deps.getEnv("SALA_RECOVERY_TEST_ENABLED") !== "true") {
      return json(404, { error: "recovery_test_harness_disabled" });
    }
    // This test must never require or enable either live processing flag.
    if (deps.getEnv("SALA_WORKER_DISPATCH_ENABLED") === "true" ||
        deps.getEnv("SALA_LALAL_LIVE_ENABLED") === "true") {
      return json(423, { error: "live_processing_flags_must_remain_disabled" });
    }

    let fixture: RecoveryTestFixture | undefined;
    let token: string | undefined;
    let dispatchFinalized = false;
    let failure: string | undefined;
    let passed = false;

    try {
      fixture = await deps.createFixture();
      token = await deps.claimFixture(fixture.jobId);
      const status = await deps.dispatch(fixture.jobId);
      const accepted = status === 200;
      const finalized = await deps.finish(fixture.jobId, token, accepted);
      dispatchFinalized = true;
      if (!finalized) throw new Error("recovery_test_dispatch_reservation_lost");
      if (!accepted) throw new Error("recovery_test_worker_http_failed");
      if (!(await deps.verify(fixture))) throw new Error("recovery_test_output_verification_failed");
      passed = true;
    } catch (error) {
      failure = error instanceof Error ? error.message : "recovery_test_failed";
      if (fixture && token && !dispatchFinalized) {
        try {
          await deps.finish(fixture.jobId, token, false);
          dispatchFinalized = true;
        } catch {
          failure = "recovery_test_dispatch_finalize_failed";
        }
      }
    }

    let cleanupOk = true;
    if (fixture) {
      try { await deps.cleanup(fixture); }
      catch { cleanupOk = false; }
    }
    if (!cleanupOk) return json(500, { ok: false, state: "cleanup_failed", error: "recovery_test_cleanup_failed" });
    if (!passed) return json(502, { ok: false, state: "failed", error: failure ?? "recovery_test_failed" });
    return json(200, { ok: true, state: "passed", verified_channels: 4, fixture_cleaned: true });
  };
}
