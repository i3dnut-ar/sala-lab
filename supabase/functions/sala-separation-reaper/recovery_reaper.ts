// SALA LAB — durable recovery dispatcher. No provider calls are made here.
export type RecoveryClaim = { job_id: string; dispatch_token: string };
export type RecoveryDependencies = {
  getEnv(name: string): string | undefined;
  isTrustedService(): boolean;
  claimBatch(): Promise<RecoveryClaim[]>;
  finish(jobId: string, token: string, accepted: boolean): Promise<boolean>;
  dispatch(jobId: string): Promise<number>;
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export function createRecoveryReaper(deps: RecoveryDependencies) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
    if (req.headers.has("origin")) return json(403, { error: "browser_origin_not_allowed" });
    if (!deps.isTrustedService()) return json(403, { error: "service_role_required" });
    if (deps.getEnv("SALA_WORKER_DISPATCH_ENABLED") !== "true" ||
        deps.getEnv("SALA_LALAL_LIVE_ENABLED") !== "true") {
      return json(200, { ok: true, state: "disabled", claimed: 0, dispatched: 0, failed: 0 });
    }

    const claims = await deps.claimBatch();
    let dispatched = 0;
    let failed = 0;
    for (const claim of claims) {
      let accepted = false;
      try {
        const status = await deps.dispatch(claim.job_id);
        // 409 means another worker already owns the lease; that is not a dispatch failure.
        accepted = (status >= 200 && status < 300) || status === 409;
      } catch {
        accepted = false;
      }
      const finalized = await deps.finish(claim.job_id, claim.dispatch_token, accepted);
      if (!finalized) {
        failed++;
        continue;
      }
      if (accepted) dispatched++;
      else failed++;
    }
    return json(200, { ok: true, state: "processed", claimed: claims.length, dispatched, failed });
  };
}
