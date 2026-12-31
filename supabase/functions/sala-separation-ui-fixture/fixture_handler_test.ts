import { createFixtureHttpHandler } from "./fixture_handler.ts";

const DEVICE = "cel-12345678901234567890";
const ENSAYO = "ABCDEFGHIJKLMNOP";
const TOKEN = "a".repeat(64);
const KEY = "123e4567-e89b-42d3-a456-426614174000";
const JOB = "123e4567-e89b-42d3-a456-426614174001";
const ENV = { SUPABASE_URL: "https://vajuymdinxiykycvmvmy.supabase.co", SALA_UI_FIXTURE_TEST_ENABLED: "true", SALA_WORKER_DISPATCH_ENABLED: "false", SALA_LALAL_LIVE_ENABLED: "false" };
const paths = { Voz: `separaciones/${JOB}/voz.audio`, "Batería": `separaciones/${JOB}/bateria.audio`, Bajo: `separaciones/${JOB}/bajo.audio`, Resto: `separaciones/${JOB}/resto.audio` };
const NOW = new Date("2026-12-31T12:00:00Z");
function assert(v: unknown, m: string): asserts v { if (!v) throw new Error(m); }
async function tokenHash(token: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2,"0")).join("");
}
function mockAdmin(opts: { existing?: any; failUploadAt?: number; failRemove?: boolean; failDelete?: boolean; failUpdate?: boolean; concurrentWinner?: boolean } = {}) {
  const state: any = { jobs: opts.existing ? [opts.existing] : [], uploads: [] as string[], removed: [] as string[], inserted: [] as any[], updateCalls: 0 };
  const registered = { device_id: DEVICE, token_hash: "" };
  let hashPromise: Promise<string> | null = null;
  const admin: any = {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      let mode = "select";
      const q: any = {
        select() { mode = "select"; return q; },
        eq(k: string, v: unknown) { filters[k] = v; return q; },
        maybeSingle: async () => {
          if (table === "sala_push_devices") { hashPromise ??= tokenHash(TOKEN); registered.token_hash = await hashPromise; return { data: filters.token_hash === registered.token_hash ? registered : null, error: null }; }
          if (table === "ensayos") return { data: { id: ENSAYO, owner_device_id: DEVICE, codigo_pro: "PRO-1", expira: null }, error: null };
          if (table === "codigos_pro") return { data: { activo: true, vencimiento: "2027-12-31", dispositivos: [DEVICE] }, error: null };
          if (table === "sala_separation_jobs") return { data: state.jobs.find((j: any) => Object.entries(filters).every(([k,v]) => j[k] === v)) ?? null, error: null };
          return { data: null, error: null };
        },
        insert: async (row: any) => {
          state.inserted.push(row);
          if (opts.concurrentWinner) {
            const winner = { ...row, id: "123e4567-e89b-42d3-a456-426614174099", created_at: NOW.toISOString() };
            state.jobs.push(winner);
            return { error: new Error("unique conflict") };
          }
          if (state.jobs.some((j: any) => j.owner_device_id === row.owner_device_id && j.idempotency_key === row.idempotency_key)) return { error: new Error("unique conflict") };
          state.jobs.push({ ...row, created_at: NOW.toISOString() });
          return { error: null };
        },
        update: (patch: any) => {
          mode = "update";
          return Object.assign(q, { patch });
        },
        delete() { mode = "delete"; return q; },
        then(resolve: any, reject: any) {
          if (mode === "update") {
            state.updateCalls++;
            if (opts.failUpdate) return Promise.resolve({ error: new Error("db update failed") }).then(resolve,reject);
            const job = state.jobs.find((j: any) => Object.entries(filters).every(([k,v]) => j[k] === v));
            if (job) Object.assign(job, q.patch);
            return Promise.resolve({ error: null }).then(resolve,reject);
          }
          if (mode === "delete") {
            if (opts.failDelete) return Promise.resolve({ error: new Error("db delete failed") }).then(resolve,reject);
            state.jobs = state.jobs.filter((j: any) => !Object.entries(filters).every(([k,v]) => j[k] === v));
            return Promise.resolve({ error: null }).then(resolve,reject);
          }
          return Promise.resolve({ data: null, error: null }).then(resolve,reject);
        },
      };
      return q;
    },
    storage: { from: () => ({ 
      upload: async (path: string) => {
        if (opts.failUploadAt === state.uploads.length + 1) return { error: new Error("upload failed") };
        state.uploads.push(path); return { error: null };
      },
      remove: async (values: string[]) => { state.removed.push(...values); return { error: opts.failRemove ? new Error("remove failed") : null }; },
    }) },
  };
  return { admin, state };
}
function request(body: any, origin: string | null = "https://i3dnut-ar.github.io") {
  const headers = new Headers({ "content-type": "application/json" });
  if (origin) headers.set("origin", origin);
  return new Request("https://fixture.test", { method: "POST", headers, body: JSON.stringify({ ensayo_id: ENSAYO, device_id: DEVICE, device_token: TOKEN, ...body }) });
}
function handler(admin: any, env = ENV, now = NOW) {
  return createFixtureHttpHandler({ admin, env, now: () => now, randomUUID: () => JOB });
}
function existingFixture(overrides: Record<string, unknown> = {}) {
  return { id: JOB, ensayo_id: ENSAYO, owner_device_id: DEVICE, status: "completed", recovery_test_fixture: true, result_paths: paths, idempotency_key: KEY, created_at: NOW.toISOString(), ...overrides };
}
Deno.test("HTTP create reserves the idempotency key before uploading and finalizes four synthetic channels", async () => {
  const { admin, state } = mockAdmin();
  const response = await handler(admin)(request({ action: "create", idempotency_key: KEY }));
  const body = await response.json();
  assert(response.status === 201 && body.job.id === JOB, "create response");
  assert(body.channels.length === 4 && body.provider_called === false && body.minutes_charged === 0, "fixture safety contract");
  assert(state.uploads.length === 4 && state.jobs.length === 1, "four uploads and one reserved job");
  assert(state.jobs[0].status === "completed" && state.updateCalls === 1, "reservation finalized after uploads");
  assert(state.inserted[0].status === "uploading", "reservation precedes Storage writes");
});
Deno.test("HTTP create replay returns the same completed fixture without uploading again", async () => {
  const { admin, state } = mockAdmin({ existing: existingFixture() });
  const response = await handler(admin)(request({ action: "create", idempotency_key: KEY }));
  const body = await response.json();
  assert(response.status === 200 && body.reused === true && body.job.id === JOB, "replay response");
  assert(state.uploads.length === 0, "replay must not upload");
});
Deno.test("HTTP rejects invalid credentials, origin, disabled harness and live flags", async () => {
  const { admin } = mockAdmin();
  const badToken = await handler(admin)(request({ action: "create", idempotency_key: KEY, device_token: "b".repeat(64) }));
  assert(badToken.status === 403, "invalid token denied");
  const badOrigin = await handler(admin)(request({ action: "create", idempotency_key: KEY }, "https://evil.test"));
  assert(badOrigin.status === 403, "origin denied");
  const disabled = await handler(admin, { ...ENV, SALA_UI_FIXTURE_TEST_ENABLED: "false" })(request({ action: "create", idempotency_key: KEY }));
  assert(disabled.status === 404, "disabled harness denied");
  const live = await handler(admin, { ...ENV, SALA_LALAL_LIVE_ENABLED: "true" })(request({ action: "create", idempotency_key: KEY }));
  assert(live.status === 423, "live processing blocked");
});
Deno.test("HTTP cleanup removes four objects before deleting the fixture job", async () => {
  const { admin, state } = mockAdmin({ existing: existingFixture() });
  const response = await handler(admin)(request({ action: "cleanup", job_id: JOB }));
  const body = await response.json();
  assert(response.status === 200 && body.cleaned === true, "cleanup response");
  assert(state.removed.length === 4 && state.jobs.length === 0, "storage then database cleanup");
});
Deno.test("HTTP cleanup preserves job row when Storage removal fails", async () => {
  const { admin, state } = mockAdmin({ existing: existingFixture(), failRemove: true });
  const response = await handler(admin)(request({ action: "cleanup", job_id: JOB }));
  const body = await response.json();
  assert(response.status === 500 && body.error === "fixture_storage_cleanup_failed", "storage failure response");
  assert(state.jobs.length === 1, "job row must remain");
});
Deno.test("HTTP create resolves a concurrent unique-key winner without uploading", async () => {
  const { admin, state } = mockAdmin({ concurrentWinner: true });
  const response = await handler(admin)(request({ action: "create", idempotency_key: KEY }));
  const body = await response.json();
  assert(response.status === 409 && body.error === "fixture_creation_in_progress", "winner reservation is protected");
  assert(state.uploads.length === 0 && state.removed.length === 0, "loser never uploads or removes winner objects");
});
Deno.test("HTTP cleanup reports database failure after Storage removal", async () => {
  const { admin, state } = mockAdmin({ existing: existingFixture(), failDelete: true });
  const response = await handler(admin)(request({ action: "cleanup", job_id: JOB }));
  const body = await response.json();
  assert(response.status === 500 && body.error === "fixture_job_cleanup_failed", "database failure response");
  assert(state.removed.length === 4 && state.jobs.length === 1, "storage removed, job retained for retry");
});
Deno.test("HTTP create cleans a partial upload failure and removes its reservation", async () => {
  const { admin, state } = mockAdmin({ failUploadAt: 3 });
  const response = await handler(admin)(request({ action: "create", idempotency_key: KEY }));
  const body = await response.json();
  assert(response.status === 500 && body.error === "fixture_storage_write_failed", "upload failure returned");
  assert(state.uploads.length === 2 && state.removed.length === 4, "all possible paths cleaned idempotently");
  assert(state.jobs.length === 0, "reservation removed after successful Storage cleanup");
});
Deno.test("HTTP create keeps reservation when partial upload cleanup fails for stale recovery", async () => {
  const { admin, state } = mockAdmin({ failUploadAt: 2, failRemove: true });
  const response = await handler(admin)(request({ action: "create", idempotency_key: KEY }));
  const body = await response.json();
  assert(response.status === 500 && body.error === "fixture_partial_storage_cleanup_failed", "cleanup failure surfaced");
  assert(state.jobs.length === 1 && state.jobs[0].status === "uploading", "reservation retained for later cleanup");
});
Deno.test("HTTP create refuses a recent in-progress reservation", async () => {
  const pending = existingFixture({ status: "uploading", created_at: NOW.toISOString() });
  const { admin, state } = mockAdmin({ existing: pending });
  const response = await handler(admin)(request({ action: "create", idempotency_key: KEY }));
  const body = await response.json();
  assert(response.status === 409 && body.error === "fixture_creation_in_progress", "active reservation not disturbed");
  assert(state.removed.length === 0 && state.jobs.length === 1, "active uploads remain untouched");
});
Deno.test("HTTP create reaps stale partial reservation and starts a clean attempt", async () => {
  const staleDate = new Date(NOW.getTime() - 16 * 60 * 1000).toISOString();
  const pending = existingFixture({ status: "uploading", created_at: staleDate });
  const { admin, state } = mockAdmin({ existing: pending });
  const response = await handler(admin)(request({ action: "create", idempotency_key: KEY }));
  const body = await response.json();
  assert(response.status === 201 && body.job.id === JOB, "stale reservation recovered");
  assert(state.removed.length === 4 && state.jobs.length === 1, "stale paths removed and reservation replaced");
  assert(state.jobs[0].status === "completed", "new reservation finalized");
});
Deno.test("HTTP create retains stale reservation when stale Storage cleanup fails", async () => {
  const staleDate = new Date(NOW.getTime() - 16 * 60 * 1000).toISOString();
  const pending = existingFixture({ status: "uploading", created_at: staleDate });
  const { admin, state } = mockAdmin({ existing: pending, failRemove: true });
  const response = await handler(admin)(request({ action: "create", idempotency_key: KEY }));
  const body = await response.json();
  assert(response.status === 500 && body.error === "fixture_stale_storage_cleanup_failed", "stale Storage failure surfaced");
  assert(state.jobs.length === 1 && state.inserted.length === 0, "reservation retained and no replacement created");
});
Deno.test("HTTP create retains stale reservation when stale database deletion fails", async () => {
  const staleDate = new Date(NOW.getTime() - 16 * 60 * 1000).toISOString();
  const pending = existingFixture({ status: "uploading", created_at: staleDate });
  const { admin, state } = mockAdmin({ existing: pending, failDelete: true });
  const response = await handler(admin)(request({ action: "create", idempotency_key: KEY }));
  const body = await response.json();
  assert(response.status === 500 && body.error === "fixture_stale_job_cleanup_failed", "stale DB failure surfaced");
  assert(state.jobs.length === 1 && state.inserted.length === 0, "reservation retained and no replacement created");
});
Deno.test("HTTP create preserves reservation and objects when finalization result is ambiguous", async () => {
  const { admin, state } = mockAdmin({ failUpdate: true });
  const response = await handler(admin)(request({ action: "create", idempotency_key: KEY }));
  const body = await response.json();
  assert(response.status === 500 && body.error === "fixture_job_finalize_failed", "finalization error returned");
  assert(state.uploads.length === 4 && state.removed.length === 0, "objects preserved until durable status is known");
  assert(state.jobs.length === 1 && state.jobs[0].status === "uploading", "reservation retained for safe retry/reconciliation");
});
