// SALA LAB — lease-protected worker entry point with bounded execution slices.
import { runSeparationPipeline, type PipelineInput, type PipelineOutput, type ProviderPort, type PrivateStoragePort } from "./pipeline.ts";
import type { SeparationLease } from "./lease.ts";
export type SeparationLeasePort = {
  claim(jobId: string, token: string, leaseSeconds?: number): Promise<SeparationLease | null>;
  renew(jobId: string, token: string, leaseSeconds?: number): Promise<boolean>;
  release(jobId: string, token: string): Promise<boolean>;
};
export type LeasedWorkerInput = Omit<PipelineInput, "assertLease" | "source"> & {
  source?: Uint8Array; loadSource?: () => Promise<Uint8Array>;
  onLeaseAcquired?: (token: string) => Promise<void>;
  onFailure?: (token: string, error: unknown) => Promise<void>;
  onSuccess?: (token: string, output: Extract<PipelineOutput, { status: "completed" }>) => Promise<void>;
  leaseSeconds?: number; heartbeatMs?: number;
};
export type LeasedWorkerResult =
  | { status: "busy"; jobId: string }
  | { status: "pending"; jobId: string; progress: number }
  | { status: "completed"; jobId: string; output: Extract<PipelineOutput, { status: "completed" }> };
export async function runLeasedSeparationWorker(input: LeasedWorkerInput, lease: SeparationLeasePort, provider: ProviderPort, storage: PrivateStoragePort): Promise<LeasedWorkerResult> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.jobId)) throw new Error("invalid_job_id");
  const leaseSeconds = input.leaseSeconds ?? 120;
  const heartbeatMs = input.heartbeatMs ?? Math.floor(leaseSeconds * 1000 / 3);
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 15 || leaseSeconds > 900 || !Number.isInteger(heartbeatMs) || heartbeatMs < 1 || heartbeatMs >= leaseSeconds * 1000) throw new Error("invalid_lease_timing");
  const token = crypto.randomUUID();
  const acquired = await lease.claim(input.jobId, token, leaseSeconds);
  if (!acquired) return { status: "busy", jobId: input.jobId };
  let leaseLost = false, heartbeatRunning = false;
  const assertLease = async () => { if (leaseLost) throw new Error("separation_lease_lost"); };
  const heartbeat = setInterval(async () => {
    if (heartbeatRunning || leaseLost) return;
    heartbeatRunning = true;
    try { if (!(await lease.renew(input.jobId, token, leaseSeconds))) leaseLost = true; }
    catch { leaseLost = true; }
    finally { heartbeatRunning = false; }
  }, heartbeatMs);
  try {
    await input.onLeaseAcquired?.(token); await assertLease();
    const source = input.checkpoint?.providerSourceId ? undefined : (input.loadSource ? await input.loadSource() : input.source);
    if (!input.checkpoint?.providerSourceId && !source?.length) throw new Error("invalid_source");
    await assertLease();
    const { loadSource: _loadSource, onLeaseAcquired: _onLeaseAcquired, onFailure: _onFailure, onSuccess: _onSuccess, ...pipelineInput } = input;
    const output = await runSeparationPipeline({ ...pipelineInput, source, assertLease }, provider, storage);
    await assertLease();
    if (output.status === "pending") return { status: "pending", jobId: input.jobId, progress: output.progress };
    await input.onSuccess?.(token, output);
    await assertLease();
    return { status: "completed", jobId: input.jobId, output };
  } catch (error) {
    try { await input.onFailure?.(token, error); } catch { /* preserve original error */ }
    throw error;
  } finally {
    clearInterval(heartbeat);
    await lease.release(input.jobId, token);
  }
}
