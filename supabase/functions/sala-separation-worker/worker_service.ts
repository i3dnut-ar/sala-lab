// SALA LAB — internal job runner. All dependencies are injected for deterministic tests.
import { runLeasedSeparationWorker, type SeparationLeasePort } from "../sala-separation/leased_worker.ts";
import type { ProviderPort, PrivateStoragePort, PipelineEvent } from "../sala-separation/pipeline.ts";

type SeparationJob = {
  id: string;
  status: string;
  source_bucket: string;
  source_path: string;
  source_duration_seconds: number;
  requested_stems: string[];
  idempotency_key: string;
  provider_source_id: string | null;
  provider_task_ids: unknown;
  result_paths: Record<string, string>;
};

type JobDatabase = {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: unknown): {
        maybeSingle(): Promise<{ data: SeparationJob | null; error: unknown }>;
      };
    };
    update(values: Record<string, unknown>): {
      eq(column: string, value: unknown): Promise<{ error: unknown }>;
    };
  };
};

type SourceStorage = PrivateStoragePort & {
  downloadSource(path: string): Promise<Uint8Array>;
};

export async function runSeparationJob(
  db: JobDatabase,
  jobId: string,
  deps: {
    lease: SeparationLeasePort & {
      updateJob(jobId: string, leaseToken: string, patch: Record<string, unknown>): Promise<boolean>;
    };
    provider: ProviderPort;
    storage: SourceStorage;
    now?: () => string;
  },
) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId)) {
    throw new Error("invalid_job_id");
  }
  const { data: job, error } = await db.from("sala_separation_jobs")
    .select("id,status,source_bucket,source_path,source_duration_seconds,requested_stems,idempotency_key,provider_source_id,provider_task_ids,result_paths")
    .eq("id", jobId).maybeSingle();
  if (error || !job) throw new Error("separation_job_not_found");
  if (job.status !== "authorized" || job.source_bucket !== "ensayos-privado" ||
      job.provider_source_id || (Array.isArray(job.provider_task_ids) && job.provider_task_ids.length > 0) ||
      (job.result_paths && Object.keys(job.result_paths).length > 0)) {
    throw new Error("separation_job_recovery_required");
  }
  if (!Array.isArray(job.requested_stems) ||
      job.requested_stems.length !== 3 ||
      !["vocals", "drum", "bass"].every(stem => job.requested_stems.includes(stem))) {
    throw new Error("separation_job_stems_invalid");
  }

  const filename = job.source_path.split("/").pop() || "source.audio";
  let leaseToken: string | undefined;
  const fencedUpdate = async (token: string, values: Record<string, unknown>) => {
    const updated = await deps.lease.updateJob(jobId, token, values);
    if (!updated) throw new Error("separation_lease_lost");
  };
  const statusByEvent: Partial<Record<PipelineEvent["state"], string>> = {
    uploaded: "uploaded",
    submitted: "submitted",
    processing: "processing",
    downloading: "downloading",
    persisted: "persisted",
    provider_deleted: "provider_deleted",
  };

  const result = await runLeasedSeparationWorker({
    jobId,
    filename,
    stems: job.requested_stems as ("vocals" | "drum" | "bass")[],
    idempotencyKey: job.idempotency_key,
    pollIntervalMs: 2_000,
    maxPollAttempts: 90,
    loadSource: () => deps.storage.downloadSource(job.source_path),
    onLeaseAcquired: async token => { leaseToken = token; },
    onEvent: async event => {
      const status = statusByEvent[event.state];
      if (status) {
        if (!leaseToken) throw new Error("separation_lease_not_acquired");
        await fencedUpdate(leaseToken, { status });
      }
    },
    onCheckpoint: async checkpoint => {
      if (!leaseToken) throw new Error("separation_lease_not_acquired");
      if (checkpoint.providerSourceId) await fencedUpdate(leaseToken, { provider_source_id: checkpoint.providerSourceId });
      if (checkpoint.providerTaskId) await fencedUpdate(leaseToken, { provider_task_ids: [checkpoint.providerTaskId] });
    },
    onFailure: async (token, _error) => {
      await fencedUpdate(token, { status: "failed", error_code: "worker_failed" });
    },
  }, deps.lease, deps.provider, deps.storage);

  if (result.status === "busy") return result;
  if (!leaseToken) throw new Error("separation_lease_not_acquired");
  await fencedUpdate(leaseToken, {
    status: "completed",
    result_paths: result.output.channels,
    completed_at: (deps.now ?? (() => new Date().toISOString()))(),
    error_code: null,
  });
  return { status: "completed" as const, jobId, channels: result.output.channels };}
