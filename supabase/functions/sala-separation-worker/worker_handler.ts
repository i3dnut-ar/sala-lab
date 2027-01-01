// Pure HTTP gate for the internal SALA worker; deterministic and testable.
export type WorkerHandlerDependencies = {
  getEnv(name: string): string | undefined;
  isTrustedService: () => boolean;
  run(jobId: string): Promise<{ status: "busy" } | { status: "pending"; progress?: number } | { status: "completed"; [key: string]: unknown }>;
};
const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
export function createWorkerRequestHandler(deps: WorkerHandlerDependencies) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
    if (req.headers.has("origin")) return json(403, { error: "browser_origin_not_allowed" });
    if (!deps.isTrustedService()) return json(403, { error: "service_role_required" });
    if (deps.getEnv("SALA_WORKER_DISPATCH_ENABLED") !== "true") return json(423, { error: "worker_dispatch_disabled" });
    if (deps.getEnv("SALA_LALAL_LIVE_ENABLED") !== "true") return json(423, { error: "live_provider_disabled" });
    if (!deps.getEnv("LALAL_AI_LICENSE_KEY")) return json(503, { error: "provider_key_missing" });
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await req.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json(400, { error: "invalid_json" });
      body = parsed as Record<string, unknown>;
    } catch { return json(400, { error: "invalid_json" }); }
    if (typeof body.job_id !== "string") return json(400, { error: "invalid_job_id" });
    try {
      const result = await deps.run(body.job_id);
      if (result.status === "busy") return json(409, { ok: true, result });
      if (result.status === "pending") return json(202, { ok: true, result, retry_scheduled: true });
      return json(200, { ok: true, result });
    } catch (error) {
      const code = error instanceof Error ? error.message : "worker_failed";
      const status = code === "invalid_job_id" ? 400 : code === "separation_job_not_found" ? 404 :
        code === "separation_job_not_resumable" || code === "separation_job_recovery_required" ? 409 : 500;
      return json(status, { error: code });
    }
  };
}
