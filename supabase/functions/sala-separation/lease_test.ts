import { SupabaseSeparationLeaseAdapter } from "./lease.ts";
function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
const jobId = "11111111-1111-4111-8111-111111111111";
const token = "22222222-2222-4222-8222-222222222222";
Deno.test("lease adapter: claim maps acquired lease", async () => {
  const adapter = new SupabaseSeparationLeaseAdapter({ async rpc(name,args) {
    assert(name === "sala_claim_separation_job", "claim RPC expected");
    assert(args.p_job_id === jobId && args.p_lease_token === token, "identity forwarded");
    return { data: [{ id: jobId, lease_token: token, lease_expires_at: "2026-12-29T12:02:00Z", lease_attempts: 1 }], error: null };
  }});
  const lease = await adapter.claim(jobId, token);
  assert(lease?.lease_attempts === 1, "attempt count returned");
});
Deno.test("lease adapter: held lease returns null to competing worker", async () => {
  const adapter = new SupabaseSeparationLeaseAdapter({ async rpc() { return { data: [], error: null }; } });
  assert(await adapter.claim(jobId, token) === null, "no lease acquired");
});
Deno.test("lease adapter: renew and release use ownership RPCs", async () => {
  const names: string[] = [];
  const adapter = new SupabaseSeparationLeaseAdapter({ async rpc(name) { names.push(name); return { data: true, error: null }; } });
  assert(await adapter.renew(jobId, token), "renewed");
  assert(await adapter.release(jobId, token), "released");
  assert(names.join(",") === "sala_renew_separation_job_lease,sala_release_separation_job_lease", "RPC sequence");
});
Deno.test("lease adapter: rejects invalid identity and duration before RPC", async () => {
  let called = false;
  const adapter = new SupabaseSeparationLeaseAdapter({ async rpc() { called = true; return { data: null, error: null }; } });
  let rejected = false; try { await adapter.claim("../job", token); } catch { rejected = true; }
  assert(rejected && !called, "invalid ID rejected locally");
  rejected = false; try { await adapter.claim(jobId, token, 10); } catch { rejected = true; }
  assert(rejected && !called, "invalid duration rejected locally");
});

Deno.test("lease adapter: fenced job update forwards token and patch", async () => {
  const patch = { status: "processing", provider_task_ids: ["task-1"] };
  const adapter = new SupabaseSeparationLeaseAdapter({ async rpc(name, args) {
    assert(name === "sala_update_separation_job_with_lease", "fenced update RPC expected");
    assert(args.p_job_id === jobId && args.p_lease_token === token, "lease identity forwarded");
    assert(JSON.stringify(args.p_patch) === JSON.stringify(patch), "patch forwarded unchanged");
    return { data: true, error: null };
  }});
  assert(await adapter.updateJob(jobId, token, patch), "owned job update succeeds");
});

Deno.test("lease adapter: stale ownership returns false and invalid patch is rejected", async () => {
  let called = false;
  const adapter = new SupabaseSeparationLeaseAdapter({ async rpc() { called = true; return { data: false, error: null }; } });
  assert(!(await adapter.updateJob(jobId, token, { status: "processing" })), "stale lease is rejected");
  let rejected = false;
  try { await adapter.updateJob(jobId, token, { lease_token: "attacker" }); } catch { rejected = true; }
  assert(rejected && called, "unapproved patch field rejected before RPC");
});

Deno.test("lease adapter: fenced upload evidence checkpoints are allowlisted", async () => {
  const patch = {
    upload_attempt_id: "33333333-3333-4333-8333-333333333333",
    upload_started_at: "2026-12-30T23:00:00.000Z",
    source_sha256: "a".repeat(64),
    upload_review_required_at: "2026-12-30T23:15:00.000Z",
  };
  const adapter = new SupabaseSeparationLeaseAdapter({ async rpc(name, args) {
    assert(name === "sala_update_separation_job_with_lease", "fenced update RPC expected");
    assert(JSON.stringify(args.p_patch) === JSON.stringify(patch), "upload evidence patch forwarded unchanged");
    return { data: true, error: null };
  }});
  assert(await adapter.updateJob(jobId, token, patch), "upload evidence checkpoint succeeds");
});
