// SALA LAB — provider-neutral, checkpoint-resumable separation pipeline.
export type StemName = "vocals" | "drum" | "bass";
export type ChannelName = "Voz" | "Batería" | "Bajo" | "Resto";
export type ProviderTrack = { type: "stem" | "back"; label: string; url: string; size?: number | null };
export type ProviderTaskState =
  | { status: "progress"; progress: number }
  | { status: "success"; tracks: ProviderTrack[]; durationSeconds: number }
  | { status: "error"; code?: string; detail: string }
  | { status: "cancelled" }
  | { status: "server_error"; detail: string };
export type PipelineState = "authorized" | "uploading" | "uploaded" | "submitted" | "processing" | "downloading" | "persisted" | "provider_deleted" | "completed" | "failed" | "cleanup_pending";
export type PipelineEvent = { state: PipelineState; detail?: string; progress?: number };
export type ProviderPort = {
  upload(source: Uint8Array, filename: string): Promise<{ sourceId: string }>;
  start(sourceId: string, stems: StemName[], idempotencyKey: string): Promise<{ taskId: string }>;
  check(taskId: string): Promise<ProviderTaskState>;
  download(url: string): Promise<Uint8Array>;
  delete(sourceId: string): Promise<void>;
};
export type PrivateStoragePort = { put(path: string, bytes: Uint8Array, contentType: string): Promise<void>; exists(path: string): Promise<boolean> };
export type PipelineCheckpoint = { providerSourceId?: string | null; providerTaskId?: string | null; providerDeleted?: boolean; sourceDurationSeconds?: number; resultPaths?: Partial<Record<ChannelName, string>>; uploadAttemptId?: string; uploadStartedAt?: string; sourceSha256?: string };
export type PipelineInput = {
  jobId: string; source?: Uint8Array; filename: string; stems: StemName[]; idempotencyKey: string;
  pollIntervalMs?: number; maxPollAttempts?: number; onEvent?: (event: PipelineEvent) => void;
  assertLease?: () => Promise<void>; checkpoint?: PipelineCheckpoint;
  onCheckpoint?: (checkpoint: PipelineCheckpoint) => Promise<void>;
};
export type PipelineOutput =
  | { status: "pending"; sourceId: string; taskId: string; progress: number }
  | { status: "completed"; sourceId: string; taskId: string; channels: Record<ChannelName, string>; sourceDurationSeconds: number };
const CHANNEL_BY_STEM: Record<StemName, ChannelName> = { vocals: "Voz", drum: "Batería", bass: "Bajo" };
const PATH_BY_CHANNEL: Record<ChannelName, string> = { "Voz": "voz", "Batería": "bateria", "Bajo": "bajo", "Resto": "resto" };
function audioContentType(filename: string): string {
  const extension = filename.toLowerCase().split(".").pop() ?? "";
  const types: Record<string, string> = {
    aac: "audio/aac",
    m4a: "audio/mp4",
    mp3: "audio/mpeg",
    mp4: "audio/mp4",
    ogg: "audio/ogg",
    wav: "audio/wav",
    webm: "audio/webm",
  };
  return types[extension] ?? "audio/mpeg";
}
async function emit(input: PipelineInput, state: PipelineState, detail?: string, progress?: number) {
  await input.onEvent?.({ state, ...(detail ? { detail } : {}), ...(progress !== undefined ? { progress } : {}) });
}
function validateInput(input: PipelineInput) {
  if (!input.jobId.trim() || !input.filename.trim()) throw new Error("invalid_source");
  if (!input.checkpoint?.providerSourceId && !input.source?.length) throw new Error("invalid_source");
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
export async function runSeparationPipeline(input: PipelineInput, provider: ProviderPort, storage: PrivateStoragePort): Promise<PipelineOutput> {
  validateInput(input);
  let sourceId = input.checkpoint?.providerSourceId || undefined;
  let taskId = input.checkpoint?.providerTaskId || undefined;
  try {
    if (input.checkpoint?.providerDeleted) {
      if (!sourceId || !taskId) throw new Error("provider_deleted_checkpoint_incomplete");
      const paths = {} as Record<ChannelName, string>;
      for (const channel of ["Voz", "Batería", "Bajo", "Resto"] as ChannelName[]) {
        const path = input.checkpoint.resultPaths?.[channel];
        if (!path || !(await storage.exists(path))) throw new Error(`provider_deleted_result_missing:${channel}`);
        paths[channel] = path;
      }
      await emit(input, "provider_deleted");
      await emit(input, "completed");
      return {
        status: "completed",
        sourceId,
        taskId,
        channels: paths,
        sourceDurationSeconds: input.checkpoint.sourceDurationSeconds ?? 0,
      };
    }
    if (!sourceId) {
      await emit(input, "uploading"); await input.assertLease?.();
      const sourceBytes = input.source!;
      const digestInput = new ArrayBuffer(sourceBytes.byteLength);
      new Uint8Array(digestInput).set(sourceBytes);
      const digest = await crypto.subtle.digest("SHA-256", digestInput);
      const sourceSha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      const uploadAttemptId = crypto.randomUUID();
      const uploadStartedAt = new Date().toISOString();
      await input.onCheckpoint?.({ uploadAttemptId, uploadStartedAt, sourceSha256 });
      await input.assertLease?.();
      const uploaded = await provider.upload(sourceBytes, input.filename);
      sourceId = uploaded.sourceId;
      if (!sourceId) throw new Error("provider_upload_missing_source_id");
      await input.onCheckpoint?.({ providerSourceId: sourceId });
    }
    await emit(input, "uploaded");
    if (!taskId) {
      await emit(input, "submitted"); await input.assertLease?.();
      const started = await provider.start(sourceId, input.stems, input.idempotencyKey);
      taskId = started.taskId;
      if (!taskId) throw new Error("provider_start_missing_task_id");
      await input.onCheckpoint?.({ providerSourceId: sourceId, providerTaskId: taskId });
    }
    await emit(input, "processing");
    const maxAttempts = input.maxPollAttempts ?? 12;
    let result: Extract<ProviderTaskState, { status: "success" }> | undefined;
    let progress = 0;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await input.assertLease?.();
      const state = await provider.check(taskId);
      if (state.status === "success") { result = state; break; }
      if (state.status === "error") throw new Error(`provider_task_error:${state.code ?? "unknown"}`);
      if (state.status === "cancelled") throw new Error("provider_task_cancelled");
      if (state.status === "server_error") throw new Error("provider_server_error");
      progress = state.progress;
      await emit(input, "processing", undefined, progress);
      if (attempt + 1 < maxAttempts && (input.pollIntervalMs ?? 0) > 0) await new Promise(resolve => setTimeout(resolve, input.pollIntervalMs));
    }
    if (!result) return { status: "pending", sourceId, taskId, progress };
    const mapped = mapTracks(result.tracks, input.stems);
    await emit(input, "downloading");
    const paths = {} as Record<ChannelName, string>;
    const checkpoints = input.checkpoint?.resultPaths ?? {};
    for (const channel of ["Voz", "Batería", "Bajo", "Resto"] as ChannelName[]) {
      const savedPath = checkpoints[channel];
      if (savedPath && await storage.exists(savedPath)) { paths[channel] = savedPath; continue; }
      const track = mapped[channel];
      await input.assertLease?.();
      const bytes = await provider.download(track.url);
      if (!bytes.length) throw new Error(`empty_download:${channel}`);
      const path = `separaciones/${input.jobId}/${PATH_BY_CHANNEL[channel]}.audio`;
      await input.assertLease?.();
      await storage.put(path, bytes, audioContentType(input.filename));
      await input.assertLease?.();
      if (!(await storage.exists(path))) throw new Error(`storage_verification_failed:${channel}`);
      paths[channel] = path;
      await input.onCheckpoint?.({ providerSourceId: sourceId, providerTaskId: taskId, resultPaths: { ...paths } });
    }
    await emit(input, "persisted");
    if (!input.checkpoint?.providerDeleted) {
      await input.assertLease?.();
      await provider.delete(sourceId);
    }
    await emit(input, "provider_deleted");
    await emit(input, "completed");
    return { status: "completed", sourceId, taskId, channels: paths, sourceDurationSeconds: result.durationSeconds };
  } catch (error) {
    await emit(input, "failed", error instanceof Error ? error.message : "unknown_error");
    throw error;
  }
}
