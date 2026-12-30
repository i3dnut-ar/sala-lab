// Server-side RPC adapter for atomic separation-job leases.
export type SeparationLease = { id: string; lease_token: string; lease_expires_at: string; lease_attempts: number };
type RpcResult = { data: unknown; error: { message?: string } | null };
export type LeaseRpcClient = { rpc(name: string, args: Record<string, unknown>): Promise<RpcResult> };

export class SupabaseSeparationLeaseAdapter {
  constructor(private readonly client: LeaseRpcClient) {}
  async claim(jobId: string, leaseToken: string, leaseSeconds = 120): Promise<SeparationLease | null> {
    this.validate(jobId, leaseToken, leaseSeconds);
    const { data, error } = await this.client.rpc("sala_claim_separation_job", {
      p_job_id: jobId, p_lease_token: leaseToken, p_lease_seconds: leaseSeconds,
    });
    if (error) throw new Error("separation_lease_claim_failed");
    if (!Array.isArray(data) || data.length === 0) return null;
    const row = data[0] as Record<string, unknown>;
    if (row.id !== jobId || row.lease_token !== leaseToken ||
        typeof row.lease_expires_at !== "string" || typeof row.lease_attempts !== "number") {
      throw new Error("separation_lease_invalid_response");
    }
    return row as unknown as SeparationLease;
  }
  async renew(jobId: string, leaseToken: string, leaseSeconds = 120): Promise<boolean> {
    this.validate(jobId, leaseToken, leaseSeconds);
    const { data, error } = await this.client.rpc("sala_renew_separation_job_lease", {
      p_job_id: jobId, p_lease_token: leaseToken, p_lease_seconds: leaseSeconds,
    });
    if (error) throw new Error("separation_lease_renew_failed");
    return data === true;
  }
  async updateJob(jobId: string, leaseToken: string, patch: Record<string, unknown>): Promise<boolean> {
    this.validate(jobId, leaseToken, 120);
    const allowed = new Set(["status", "provider_source_id", "provider_task_ids", "result_paths", "completed_at", "error_code", "upload_attempt_id", "upload_started_at", "source_sha256", "upload_review_required_at"]);
    if (!patch || typeof patch !== "object" || Object.keys(patch).some(key => !allowed.has(key))) {
      throw new Error("invalid_fenced_update_patch");
    }
    const { data, error } = await this.client.rpc("sala_update_separation_job_with_lease", {
      p_job_id: jobId, p_lease_token: leaseToken, p_patch: patch,
    });
    if (error) throw new Error("separation_job_fenced_update_failed");
    return data === true;
  }
  async release(jobId: string, leaseToken: string): Promise<boolean> {
    this.validate(jobId, leaseToken, 120);
    const { data, error } = await this.client.rpc("sala_release_separation_job_lease", {
      p_job_id: jobId, p_lease_token: leaseToken,
    });
    if (error) throw new Error("separation_lease_release_failed");
    return data === true;
  }
  private validate(jobId: string, token: string, seconds: number) {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuid.test(jobId) || !uuid.test(token)) throw new Error("invalid_lease_identity");
    if (!Number.isInteger(seconds) || seconds < 15 || seconds > 900) throw new Error("invalid_lease_duration");
  }
}
