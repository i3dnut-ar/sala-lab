// Pure HTTP gate for the internal SALA worker; kept separate for deterministic tests.
export type WorkerHandlerDependencies = {
  getEnv(name: string): string | undefined;
  run(jobId: string): Promise<{ status: "busy" } | { status: "completed"; [key: string]: unknown }>;
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

function equalSecret(a: string, b: string) {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

export function createWorkerRequestHandler(deps: WorkerHandlerDependencies) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
    if (req.headers.has("origin")) return json(403, { error: "browser_origin_not_allowed" });

    const serviceKey = deps.getEnv("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const authorization = req.headers.get("authorization") ?? "";
    if (!serviceKey || !equalSecret(authorization, `Bearer ${serviceKey}`)) {
      return json(403, { error: "service_role_required" });
    }

    if (deps.getEnv("SALA_LALAL_LIVE_ENABLED") !== "true") {
      return json(423, { error: "live_provider_disabled" });
    }
    if (!deps.getEnv("LALAL_AI_LICENSE_KEY")) {
      return json(503, { error: "provider_key_missing" });
    }

    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await req.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return json(400, { error: "invalid_json" });
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return json(400, { error: "invalid_json" });
    }
    if (typeof body.job_id !== "string") return json(400, { error: "invalid_job_id" });

    try {
      const result = await deps.run(body.job_id);
      return json(result.status === "busy" ? 409 : 200, { ok: true, result });
    } catch (error) {
      const code = error instanceof Error ? error.message : "worker_failed";
      const status = code === "invalid_job_id" ? 400 :
        code === "separation_job_not_found" ? 404 :
        code === "separation_job_recovery_required" ? 409 : 500;
      return json(status, { error: code });
    }
  };
}
