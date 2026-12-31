import { createFixtureHttpHandler } from "./fixture_handler.ts";

const DEVICE = "cel-12345678901234567890";
const ENSAYO = "ABCDEFGHIJKLMNOP";
const TOKEN = "a".repeat(64);
const KEY = "123e4567-e89b-42d3-a456-426614174000";
const JOB = "123e4567-e89b-42d3-a456-426614174001";
const ENV = { SUPABASE_URL: "https://vajuymdinxiykycvmvmy.supabase.co", SALA_UI_FIXTURE_TEST_ENABLED: "true", SALA_WORKER_DISPATCH_ENABLED: "false", SALA_LALAL_LIVE_ENABLED: "false" };
const paths = { Voz: `separaciones/${JOB}/voz.audio`, "Batería": `separaciones/${JOB}/bateria.audio`, Bajo: `separaciones/${JOB}/bajo.audio`, Resto: `separaciones/${JOB}/resto.audio` };
function assert(v: unknown, m: string): asserts v { if (!v) throw new Error(m); }
async function tokenHash(token: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2,"0")).join("");
}
function mockAdmin(opts: { existing?: any; failUpload?: boolean; failRemove?: boolean; failDelete?: boolean; concurrentWinner?: boolean } = {}) {
  const state: any = { jobs: opts.existing ? [opts.existing] : [], uploads: [] as string[], removed: [] as string[], inserted: [] as any[] };
  const registered = { device_id: DEVICE, token_hash: "" };
  let hashPromise: Promise<string> | null = null;
  const admin: any = {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      let mode = "select", payload: any;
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
          if (opts.concurrentWinner) { state.jobs.push({ ...row, id: JOB }); return { error: new Error("unique conflict") }; }
          if (state.jobs.some((j: any) => j.owner_device_id === row.owner_device_id && j.idempotency_key === row.idempotency_key)) return { error: new Error("unique conflict") };
          state.jobs.push(row); return { error: null };
        },
        delete() { mode = "delete"; return q; },
        then(resolve: any, reject: any) {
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
      upload: async (path: string) => { if (opts.failUpload) return { error: new Error("upload failed") }; state.uploads.push(path); return { error: null }; },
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
function handler(admin: any, env = ENV) {
  return createFixtureHttpHandler({ admin, env, now: () => new Date("2026-12-31T12:00:00Z"), randomUUID: () => JOB });
}
Deno.test("HTTP create returns four synthetic channels and never invokes provider", async () => {
  const { admin, state } = mockAdmin();
  const response = await handler(admin)(request({ action: "create", idempotency_key: KEY }));
  const body = await response.json();
  assert(response.status === 201 && body.job.id === JOB, "create response");
  assert(body.channels.length === 4 && body.provider_called === false && body.minutes_charged === 0, "fixture safety contract");
  assert(state.uploads.length === 4 && state.jobs.length === 1, "four uploads and one job");
});
Deno.test("HTTP create replay returns the same completed fixture without uploading again", async () => {
  const existing = { id: JOB, ensayo_id: ENSAYO, owner_device_id: DEVICE, status: "completed", recovery_test_fixture: true, result_paths: paths, idempotency_key: KEY };
  const { admin, state } = mockAdmin({ existing });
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
  const existing = { id: JOB, ensayo_id: ENSAYO, owner_device_id: DEVICE, status: "completed", recovery_test_fixture: true, result_paths: paths, idempotency_key: KEY };
  const { admin, state } = mockAdmin({ existing });
  const response = await handler(admin)(request({ action: "cleanup", job_id: JOB }));
  const body = await response.json();
  assert(response.status === 200 && body.cleaned === true, "cleanup response");
  assert(state.removed.length === 4 && state.jobs.length === 0, "storage then database cleanup");
});
Deno.test("HTTP cleanup preserves job row when Storage removal fails", async () => {
  const existing = { id: JOB, ensayo_id: ENSAYO, owner_device_id: DEVICE, status: "completed", recovery_test_fixture: true, result_paths: paths, idempotency_key: KEY };
  const { admin, state } = mockAdmin({ existing, failRemove: true });
  const response = await handler(admin)(request({ action: "cleanup", job_id: JOB }));
  const body = await response.json();
  assert(response.status === 500 && body.error === "fixture_storage_cleanup_failed", "storage failure response");
  assert(state.jobs.length === 1, "job row must remain");
});
Deno.test("HTTP create resolves a concurrent unique-key winner and cleans losing uploads", async () => {
  const { admin, state } = mockAdmin({ concurrentWinner: true });
  const response = await handler(admin)(request({ action: "create", idempotency_key: KEY }));
  const body = await response.json();
  assert(response.status === 200 && body.reused === true && body.job.id === JOB, "winner reused");
  assert(state.removed.length === 4, "losing uploads cleaned");
});
Deno.test("HTTP cleanup reports database failure after Storage removal", async () => {
  const existing = { id: JOB, ensayo_id: ENSAYO, owner_device_id: DEVICE, status: "completed", recovery_test_fixture: true, result_paths: paths, idempotency_key: KEY };
  const { admin, state } = mockAdmin({ existing, failDelete: true });
  const response = await handler(admin)(request({ action: "cleanup", job_id: JOB }));
  const body = await response.json();
  assert(response.status === 500 && body.error === "fixture_job_cleanup_failed", "database failure response");
  assert(state.removed.length === 4 && state.jobs.length === 1, "storage removed, job retained for retry");
});
