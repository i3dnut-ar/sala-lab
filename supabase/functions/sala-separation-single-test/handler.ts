// LAB-only, one-job gate for the explicitly authorized LALAL.AI integration test.
// It never dispatches or schedules the general worker.
export type SingleTestDependencies = {
  getEnv(name: string): string | undefined;
  isTrustedService(): boolean;
  run(jobId: string): Promise<{ status: "busy" } | { status: "pending"; progress?: number } | { status: "completed"; [key: string]: unknown }>;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LAB_HOST = "vajuymdinxiykycvmvmy.supabase.co";
const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
export function createSingleTestHandler(deps: SingleTestDependencies) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
    if (req.headers.has("origin")) return json(403, { error: "browser_origin_not_allowed" });
    if (!deps.isTrustedService()) return json(403, { error: "service_role_required" });
    if (deps.getEnv("SALA_LALAL_SINGLE_TEST_ENABLED") !== "true") return json(423, { error: "single_test_disabled" });
    let project: URL;
    try { project = new URL(deps.getEnv("SUPABASE_URL") ?? ""); }
    catch { return json(503, { error: "lab_project_not_configured" }); }
    if (project.protocol !== "https:" || project.hostname !== LAB_HOST) return json(403, { error: "lab_project_required" });
    const allowedJobId = deps.getEnv("SALA_LALAL_SINGLE_TEST_JOB_ID") ?? "";
    if (!UUID.test(allowedJobId)) return json(503, { error: "single_test_job_not_configured" });
    if (!deps.getEnv("LALAL_AI_LICENSE_KEY")) return json(503, { error: "provider_key_missing" });
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await req.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json(400, { error: "invalid_json" });
      body = parsed as Record<string, unknown>;
    } catch { return json(400, { error: "invalid_json" }); }
    if (typeof body.job_id !== "string" || !UUID.test(body.job_id)) return json(400, { error: "invalid_job_id" });
    if (body.job_id.toLowerCase() !== allowedJobId.toLowerCase()) return json(403, { error: "job_not_allowlisted" });
    try {
      const result = await deps.run(allowedJobId);
      if (result.status === "busy") return json(409, { ok: true, result });
      if (result.status === "pending") return json(202, { ok: true, result, continuation: "manual_resume_only" });
      return json(200, { ok: true, result });
    } catch (error) {
      const code = error instanceof Error ? error.message : "single_test_failed";
      const status = code === "invalid_job_id" ? 400 : code === "separation_job_not_found" ? 404 :
        code === "separation_job_not_resumable" || code === "separation_lease_lost" ? 409 : 500;
      return json(status, { error: code });
    }
  };
}
