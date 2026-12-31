export type FixtureCleanupClaim = {
  job_id: string;
  result_paths: unknown;
  cleanup_token: string;
};
export type FixtureReaperDependencies = {
  getEnv(name: string): string | undefined;
  isTrustedService(): boolean;
  claimBatch(): Promise<FixtureCleanupClaim[]>;
  remove(paths: string[]): Promise<{ error?: unknown }>;
  finish(jobId: string, token: string, storageCleaned: boolean, errorCode: string | null): Promise<boolean>;
};
const BUCKET_PREFIX = "separaciones/";
const CHANNEL_FILES = ["voz.audio", "bateria.audio", "bajo.audio", "resto.audio"] as const;
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export function validateFixtureReaperPaths(jobId: string, value: unknown): string[] | null {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId)) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  if (JSON.stringify(keys) !== JSON.stringify(["Bajo", "Batería", "Resto", "Voz"].sort())) return null;
  const expected = CHANNEL_FILES.map(file => `${BUCKET_PREFIX}${jobId}/${file}`);
  const actual = [record["Voz"], record["Batería"], record["Bajo"], record["Resto"]];
  if (actual.some(path => typeof path !== "string") ||
      new Set(actual).size !== 4 ||
      actual.some(path => !expected.includes(path as string)) ||
      expected.some(path => !actual.includes(path))) return null;
  return expected;
}

export function createFixtureReaper(deps: FixtureReaperDependencies) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
    if (req.headers.has("origin")) return json(403, { error: "browser_origin_not_allowed" });
    if (!deps.isTrustedService()) return json(403, { error: "service_role_required" });
    const projectUrl = deps.getEnv("SUPABASE_URL");
    let host = "";
    try { host = projectUrl ? new URL(projectUrl).hostname : ""; } catch { /* invalid URL */ }
    if (host !== "vajuymdinxiykycvmvmy.supabase.co") return json(403, { error: "lab_project_required" });
    if (deps.getEnv("SALA_UI_FIXTURE_REAPER_ENABLED") !== "true") {
      return json(200, { ok: true, state: "disabled", claimed: 0, cleaned: 0, failed: 0 });
    }

    const claims = await deps.claimBatch();
    let cleaned = 0;
    let failed = 0;
    for (const claim of claims) {
      const paths = validateFixtureReaperPaths(claim.job_id, claim.result_paths);
      if (!paths) {
        await deps.finish(claim.job_id, claim.cleanup_token, false, "fixture_paths_invalid");
        failed++;
        continue;
      }
      let storageCleaned = false;
      try {
        const result = await deps.remove(paths);
        storageCleaned = !result.error;
      } catch {
        storageCleaned = false;
      }
      const finalized = await deps.finish(
        claim.job_id,
        claim.cleanup_token,
        storageCleaned,
        storageCleaned ? null : "fixture_storage_cleanup_failed",
      );
      if (storageCleaned && finalized) cleaned++;
      else failed++;
    }
    return json(200, { ok: true, state: "processed", claimed: claims.length, cleaned, failed });
  };
}
