import { validateFixtureCleanupPaths } from "./fixture_logic.ts";

export type FixtureAuthorizationInput = {
  deviceRegistered: boolean;
  credentialError?: boolean;
  ensayo: null | { owner_device_id: string; codigo_pro: string | null; expira: string | null };
  ensayoError?: boolean;
  pro: null | { activo: boolean; vencimiento: string | null; dispositivos: unknown };
  proError?: boolean;
  deviceId: string;
  today: string;
  nowMs: number;
};

export function fixtureAuthorizationError(input: FixtureAuthorizationInput): { status: number; error: string } | null {
  if (input.credentialError || !input.deviceRegistered) return { status: 403, error: "device_unauthorized" };
  if (input.ensayoError || !input.ensayo) return { status: 404, error: "ensayo_not_found" };
  if (input.ensayo.owner_device_id !== input.deviceId) return { status: 403, error: "creator_device_required" };
  if (!input.ensayo.codigo_pro) return { status: 403, error: "pro_required" };
  if (input.proError || !input.pro || input.pro.activo !== true ||
      (input.pro.vencimiento && input.pro.vencimiento < input.today) ||
      !Array.isArray(input.pro.dispositivos) || !input.pro.dispositivos.includes(input.deviceId)) {
    return { status: 403, error: "pro_inactive" };
  }
  if (input.ensayo.expira && new Date(input.ensayo.expira).getTime() <= input.nowMs) {
    return { status: 410, error: "ensayo_expired" };
  }
  return null;
}

export type ExistingFixture = {
  id: string;
  ensayo_id: string;
  owner_device_id: string;
  status: string;
  recovery_test_fixture: boolean;
  result_paths: unknown;
  created_at?: string | null;
};

export type ExistingFixtureDecision =
  | { kind: "reuse"; job: ExistingFixture }
  | { kind: "in_progress" }
  | { kind: "stale" }
  | { kind: "conflict"; error: string };

export function classifyExistingFixture(
  job: ExistingFixture,
  ensayoId: string,
  deviceId: string,
  nowMs: number,
  staleAfterMs: number,
): ExistingFixtureDecision {
  if (job.ensayo_id !== ensayoId || job.recovery_test_fixture !== true ||
      job.owner_device_id !== deviceId) {
    return { kind: "conflict", error: "fixture_idempotency_key_conflict" };
  }
  if (job.status === "uploading") {
    const createdAt = job.created_at ? Date.parse(job.created_at) : Number.NaN;
    return Number.isFinite(createdAt) && nowMs - createdAt >= staleAfterMs
      ? { kind: "stale" }
      : { kind: "in_progress" };
  }
  if (job.status !== "completed") {
    return { kind: "conflict", error: "fixture_idempotency_key_conflict" };
  }
  const paths = job.result_paths && typeof job.result_paths === "object"
    ? Object.values(job.result_paths as Record<string, unknown>) : [];
  if (!validateFixtureCleanupPaths(job.id, paths)) {
    return { kind: "conflict", error: "fixture_existing_paths_invalid" };
  }
  return { kind: "reuse", job };
}

export async function recoverConcurrentFixtureCreate<T>(
  uploadedPaths: string[],
  removeUploaded: (paths: string[]) => Promise<{ error?: unknown }>,
  findWinner: () => Promise<T | null>,
): Promise<{ winner: T | null; cleanupError: boolean }> {
  let cleanupError = false;
  if (uploadedPaths.length) {
    try {
      const result = await removeUploaded(uploadedPaths);
      cleanupError = Boolean(result.error);
    } catch {
      cleanupError = true;
    }
  }
  try {
    return { winner: await findWinner(), cleanupError };
  } catch {
    return { winner: null, cleanupError };
  }
}

export async function cleanupFixtureResources(
  paths: string[],
  remove: (paths: string[]) => Promise<{ error?: unknown }>,
  deleteJob: () => Promise<{ error?: unknown }>,
): Promise<"storage_failed" | "job_failed" | "cleaned"> {
  try {
    const storage = await remove(paths);
    if (storage.error) return "storage_failed";
  } catch {
    return "storage_failed";
  }
  try {
    const deletion = await deleteJob();
    if (deletion.error) return "job_failed";
  } catch {
    return "job_failed";
  }
  return "cleaned";
}
