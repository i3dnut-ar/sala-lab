// SALA LAB — provider-neutral separation pipeline.
// Pure orchestration only: no network, Supabase, billing, or provider calls here.
// A real adapter is injected only after a separately authorized integration test.

export type StemName = "vocals" | "drum" | "bass";
export type ChannelName = "Voz" | "Batería" | "Bajo" | "Resto";
export type ProviderTrack = {
  type: "stem" | "back";
  label: string;
  url: string;
  size?: number | null;
};
export type ProviderTaskState =
  | { status: "progress"; progress: number }
  | { status: "success"; tracks: ProviderTrack[]; durationSeconds: number }
  | { status: "error"; code?: string; detail: string }
  | { status: "cancelled" }
  | { status: "server_error"; detail: string };

export type PipelineState =
  | "authorized" | "uploading" | "uploaded" | "submitted" | "processing"
  | "downloading" | "persisted" | "provider_deleted" | "completed"
  | "failed" | "cleanup_pending";

export type PipelineEvent = {
  state: PipelineState;
  detail?: string;
  progress?: number;
};

export type ProviderPort = {
  upload(source: Uint8Array, filename: string): Promise<{ sourceId: string }>;
  start(sourceId: string, stems: StemName[], idempotencyKey: string): Promise<{ taskId: string }>;
  check(taskId: string): Promise<ProviderTaskState>;
  download(url: string): Promise<Uint8Array>;
  delete(sourceId: string): Promise<void>;
};

export type PrivateStoragePort = {
  put(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  exists(path: string): Promise<boolean>;
};

export type PipelineInput = {
  jobId: string;
  source: Uint8Array;
  filename: string;
  stems: StemName[];
  idempotencyKey: string;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
  onEvent?: (event: PipelineEvent) => void;
  assertLease?: () => Promise<void>;
  onCheckpoint?: (checkpoint: { providerSourceId?: string; providerTaskId?: string }) => Promise<void>;
};

export type PipelineOutput = {
  status: "completed";
  sourceId: string;
  taskId: string;
  channels: Record<ChannelName, string>;
  sourceDurationSeconds: number;
};

const CHANNEL_BY_STEM: Record<StemName, ChannelName> = {
  vocals: "Voz",
  drum: "Batería",
  bass: "Bajo",
};

async function emit(input: PipelineInput, state: PipelineState, detail?: string, progress?: number) {
  await input.onEvent?.({ state, ...(detail ? { detail } : {}), ...(progress !== undefined ? { progress } : {}) });
}

function validateInput(input: PipelineInput) {
  if (!input.jobId.trim() || !input.filename.trim() || !input.source.length) throw new Error("invalid_source");
  if (input.stems.length !== 3 || ["vocals", "drum", "bass"].some(stem => !input.stems.includes(stem as StemName)) || new Set(input.stems).size !== 3) throw new Error("invalid_stems");
  if (!input.idempotencyKey.trim()) throw new Error("missing_idempotency_key");
}

function mapTracks(tracks: ProviderTrack[], stems: StemName[]) {
  const mapped = {} as Record<ChannelName, ProviderTrack>;
  for (const stem of stems) {
    const track = tracks.find(item => item.type === "stem" && item.label === stem);
    if (!track) throw new Error(`missing_stem:${stem}`);
    mapped[CHANNEL_BY_STEM[stem]] = track;
  }
  const residuals = tracks.filter(item => item.type === "back");
  if (residuals.length !== 1) throw new Error("invalid_residual_track_count");
  mapped.Resto = residuals[0];
  return mapped;
}

export async function runSeparationPipeline(
  input: PipelineInput,
  provider: ProviderPort,
  storage: PrivateStoragePort,
): Promise<PipelineOutput> {
  validateInput(input);
  let sourceId: string | undefined;
  let persistedPaths: string[] = [];
  try {
    await emit(input, "uploading");
    await input.assertLease?.();
    const uploaded = await provider.upload(input.source, input.filename);
    sourceId = uploaded.sourceId;
    if (!sourceId) throw new Error("provider_upload_missing_source_id");
    await input.onCheckpoint?.({ providerSourceId: sourceId });
    await emit(input, "uploaded");

    await emit(input, "submitted");
    await input.assertLease?.();
    const started = await provider.start(sourceId, input.stems, input.idempotencyKey);
    if (!started.taskId) throw new Error("provider_start_missing_task_id");
    await input.onCheckpoint?.({ providerTaskId: started.taskId });

    await emit(input, "processing", "task_submitted");
    const maxAttempts = input.maxPollAttempts ?? 60;
    let result: Extract<ProviderTaskState, { status: "success" }> | undefined;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await input.assertLease?.();
      const state = await provider.check(started.taskId);
      if (state.status === "success") { result = state; break; }
      if (state.status === "error") throw new Error(`provider_task_error:${state.code ?? "unknown"}`);
      if (state.status === "cancelled") throw new Error("provider_task_cancelled");
      if (state.status === "server_error") throw new Error("provider_server_error");
      await emit(input, "processing", undefined, state.progress);
      if (attempt + 1 < maxAttempts && (input.pollIntervalMs ?? 0) > 0) {
        await new Promise(resolve => setTimeout(resolve, input.pollIntervalMs));
      }
    }
    if (!result) throw new Error("provider_poll_timeout");

    const mapped = mapTracks(result.tracks, input.stems);
    await emit(input, "downloading");
    const paths: Record<ChannelName, string> = {} as Record<ChannelName, string>;
    for (const channel of ["Voz", "Batería", "Bajo", "Resto"] as ChannelName[]) {
      const track = mapped[channel];
      await input.assertLease?.();
      const bytes = await provider.download(track.url);
      if (!bytes.length) throw new Error(`empty_download:${channel}`);
      const safeChannel = ({ "Voz": "voz", "Batería": "bateria", "Bajo": "bajo", "Resto": "resto" } as const)[channel];
      const path = `separaciones/${input.jobId}/${safeChannel}.audio`;
      await input.assertLease?.();
      await storage.put(path, bytes, "application/octet-stream");
      await input.assertLease?.();
      if (!(await storage.exists(path))) throw new Error(`storage_verification_failed:${channel}`);
      paths[channel] = path;
      persistedPaths.push(path);
    }

    await emit(input, "persisted");
    // Provider files are deleted only after all four private objects are verified.
    await input.assertLease?.();
    await provider.delete(sourceId);
    await emit(input, "provider_deleted");
    await emit(input, "completed");
    return {
      status: "completed",
      sourceId,
      taskId: started.taskId,
      channels: paths,
      sourceDurationSeconds: result.durationSeconds,
    };
  } catch (error) {
    // Deliberately do not delete provider data on failure: it may be needed to retry
    // an incomplete download or storage write. Cleanup is a separate safe operation.
    await emit(input, "failed", error instanceof Error ? error.message : "unknown_error");
    throw error;
  }
}
