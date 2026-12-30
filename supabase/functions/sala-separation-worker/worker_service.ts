// SALA LAB — resumable internal job runner. Checkpoints are fenced by the active lease.
import { runLeasedSeparationWorker, type SeparationLeasePort } from "../sala-separation/leased_worker.ts";
import type { ProviderPort, PrivateStoragePort, PipelineEvent, ChannelName } from "../sala-separation/pipeline.ts";
type SeparationJob = {
  id: string; status: string; source_bucket: string; source_path: string; source_duration_seconds: number;
  requested_stems: string[]; idempotency_key: string; provider_source_id: string | null;
  provider_task_ids: unknown; result_paths: Record<string, string>;
  upload_attempt_id: string | null; upload_started_at: string | null; source_sha256: string | null;
};
type JobDatabase = {
  from(table: string): {
    select(columns: string): { eq(column: string, value: unknown): { maybeSingle(): Promise<{ data: SeparationJob | null; error: unknown }> } };
    update(values: Record<string, unknown>): { eq(column: string, value: unknown): Promise<{ error: unknown }> };
  };
};
type SourceStorage = PrivateStoragePort & { downloadSource(path: string): Promise<Uint8Array> };
const CHANNELS: ChannelName[] = ["Voz", "Batería", "Bajo", "Resto"];

// These failures are deterministic for the same persisted input and need manual
// review. Unknown/network/provider HTTP failures remain in their last checkpoint
// state so the durable reaper can retry them (with its bounded dispatch backoff).
const TERMINAL_FAILURE_PREFIXES = [
  "invalid_", "missing_", "provider_task_error:", "provider_task_cancelled",
  "provider_deleted_checkpoint_incomplete", "provider_deleted_result_missing:",
  "empty_download:", "invalid_residual_track_count", "separation_job_not_found",
  "separation_job_not_resumable", "separation_job_stems_invalid",
];
function isTerminalFailure(error: unknown): boolean {
  const code = error instanceof Error ? error.message : "";
  return TERMINAL_FAILURE_PREFIXES.some(prefix => code.startsWith(prefix));
}

export async function runSeparationJob(db: JobDatabase, jobId: string, deps: {
  lease: SeparationLeasePort & { updateJob(jobId: string, leaseToken: string, patch: Record<string, unknown>): Promise<boolean> };
  provider: ProviderPort; storage: SourceStorage; now?: () => string;
}) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId)) throw new Error("invalid_job_id");
  const { data: job, error } = await db.from("sala_separation_jobs").select("id,status,source_bucket,source_path,source_duration_seconds,requested_stems,idempotency_key,provider_source_id,provider_task_ids,result_paths,upload_attempt_id,upload_started_at,source_sha256").eq("id", jobId).maybeSingle();
  if (error || !job) throw new Error("separation_job_not_found");
  const resumable = new Set(["authorized", "uploaded", "submitted", "processing", "downloading", "persisted", "provider_deleted"]);
  if (!resumable.has(job.status) || job.source_bucket !== "ensayos-privado") throw new Error("separation_job_not_resumable");
  if (!Array.isArray(job.requested_stems) || job.requested_stems.length !== 3 || !["vocals", "drum", "bass"].every(stem => job.requested_stems.includes(stem))) throw new Error("separation_job_stems_invalid");
  const providerTaskId = Array.isArray(job.provider_task_ids) && typeof job.provider_task_ids[0] === "string" ? job.provider_task_ids[0] : undefined;
  const savedPaths: Partial<Record<ChannelName, string>> = {};
  for (const channel of CHANNELS) {
    const value = job.result_paths?.[channel];
    if (typeof value === "string" && value.length > 0) savedPaths[channel] = value;
  }
  const filename = job.source_path.split("/").pop() || "source.audio";
  let leaseToken: string | undefined;
  const fencedUpdate = async (token: string, values: Record<string, unknown>) => {
    if (!(await deps.lease.updateJob(jobId, token, values))) throw new Error("separation_lease_lost");
  };
  let lastPersistedStatus = job.status;
  const statusByEvent: Partial<Record<PipelineEvent["state"], string>> = {
    uploading: "uploading", uploaded: "uploaded", submitted: "submitted", processing: "processing", downloading: "downloading",
    persisted: "persisted", provider_deleted: "provider_deleted",
  };
  const result = await runLeasedSeparationWorker({
    jobId, filename, stems: job.requested_stems as ("vocals" | "drum" | "bass")[],
    idempotencyKey: job.idempotency_key, pollIntervalMs: 1_500, maxPollAttempts: 12,
    checkpoint: { providerSourceId: job.provider_source_id, providerTaskId, providerDeleted: job.status === "provider_deleted", sourceDurationSeconds: job.source_duration_seconds, resultPaths: savedPaths, ...(job.upload_attempt_id ? { uploadAttemptId: job.upload_attempt_id } : {}), ...(job.upload_started_at ? { uploadStartedAt: job.upload_started_at } : {}), ...(job.source_sha256 ? { sourceSha256: job.source_sha256 } : {}) },
    onCheckpoint: async checkpoint => {
      if (!leaseToken) throw new Error("separation_lease_not_acquired");
      const patch: Record<string, unknown> = {};
      if (checkpoint.providerSourceId) patch.provider_source_id = checkpoint.providerSourceId;
      if (checkpoint.providerTaskId) patch.provider_task_ids = [checkpoint.providerTaskId];
      if (checkpoint.resultPaths) patch.result_paths = { ...savedPaths, ...checkpoint.resultPaths };
      if (checkpoint.uploadAttemptId) patch.upload_attempt_id = checkpoint.uploadAttemptId;
      if (checkpoint.uploadStartedAt) patch.upload_started_at = checkpoint.uploadStartedAt;
      if (checkpoint.sourceSha256) patch.source_sha256 = checkpoint.sourceSha256;
      await fencedUpdate(leaseToken, patch);
    },
    loadSource: () => deps.storage.downloadSource(job.source_path),
    onLeaseAcquired: async token => { leaseToken = token; },
    onEvent: async event => {
      const status = statusByEvent[event.state];
      if (status) {
        if (!leaseToken) throw new Error("separation_lease_not_acquired");
        await fencedUpdate(leaseToken, { status });
        lastPersistedStatus = status;
      }
    },
    onFailure: async (token, failure) => {
      // LALAL upload has no documented idempotency key. If execution fails while
      // upload outcome is unknown, stop automatic retries to avoid duplicate uploads.
      const uploadOutcomeUnknown = lastPersistedStatus === "uploading";
      const terminal = uploadOutcomeUnknown || isTerminalFailure(failure);
      const patch: Record<string, unknown> = {
        error_code: uploadOutcomeUnknown ? "upload_outcome_unknown_manual_review" :
          terminal ? "worker_terminal_failure" : "worker_retryable_failure",
      };
      if (uploadOutcomeUnknown) {
        patch.status = "upload_review";
        patch.upload_review_required_at = (deps.now ?? (() => new Date().toISOString()))();
      }
      else if (terminal) patch.status = "failed";
      await fencedUpdate(token, patch);
    },
    onSuccess: async (token, output) => {
      await fencedUpdate(token, { status: "completed", result_paths: output.channels, completed_at: (deps.now ?? (() => new Date().toISOString()))(), error_code: null });
    },
  }, deps.lease, deps.provider, deps.storage);
  if (result.status === "busy") return result;
  if (result.status === "pending") return result;
  return { status: "completed" as const, jobId, channels: result.output.channels };
}
