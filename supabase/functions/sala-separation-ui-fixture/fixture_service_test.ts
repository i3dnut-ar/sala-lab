import {
  classifyExistingFixture,
  cleanupFixtureResources,
  fixtureAuthorizationError,
  recoverConcurrentFixtureCreate,
} from "./fixture_service.ts";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

const DEVICE = "cel-12345678901234567890";
const JOB = "123e4567-e89b-42d3-a456-426614174000";
const paths = {
  Voz: `separaciones/${JOB}/voz.audio`,
  Batería: `separaciones/${JOB}/bateria.audio`,
  Bajo: `separaciones/${JOB}/bajo.audio`,
  Resto: `separaciones/${JOB}/resto.audio`,
};
const baseAuth = {
  deviceRegistered: true,
  ensayo: { owner_device_id: DEVICE, codigo_pro: "PRO-1", expira: null },
  pro: { activo: true, vencimiento: "2027-12-31", dispositivos: [DEVICE] },
  deviceId: DEVICE,
  today: "2026-12-31",
  nowMs: Date.parse("2026-12-31T12:00:00Z"),
};

Deno.test("authorization rejects missing/invalid device registration", () => {
  assert(fixtureAuthorizationError({ ...baseAuth, deviceRegistered: false })?.error === "device_unauthorized", "unregistered device");
  assert(fixtureAuthorizationError({ ...baseAuth, credentialError: true })?.status === 403, "credential query error");
});

Deno.test("authorization rejects missing ensayo, non-owner and missing PRO code", () => {
  assert(fixtureAuthorizationError({ ...baseAuth, ensayo: null })?.error === "ensayo_not_found", "missing ensayo");
  assert(fixtureAuthorizationError({ ...baseAuth, ensayo: { ...baseAuth.ensayo, owner_device_id: "cel-00000000000000000000" } })?.error === "creator_device_required", "non-owner");
  assert(fixtureAuthorizationError({ ...baseAuth, ensayo: { ...baseAuth.ensayo, codigo_pro: null } })?.error === "pro_required", "missing PRO");
});

Deno.test("authorization rejects inactive, expired and device-unassigned PRO codes", () => {
  assert(fixtureAuthorizationError({ ...baseAuth, pro: { ...baseAuth.pro, activo: false } })?.error === "pro_inactive", "inactive PRO");
  assert(fixtureAuthorizationError({ ...baseAuth, pro: { ...baseAuth.pro, vencimiento: "2026-12-30" } })?.error === "pro_inactive", "expired PRO");
  assert(fixtureAuthorizationError({ ...baseAuth, pro: { ...baseAuth.pro, dispositivos: [] } })?.error === "pro_inactive", "device not assigned");
  assert(fixtureAuthorizationError({ ...baseAuth, proError: true })?.error === "pro_inactive", "PRO query error");
});

Deno.test("authorization rejects expired ensayo and accepts a valid owner with active PRO", () => {
  const expired = { ...baseAuth, ensayo: { ...baseAuth.ensayo, expira: "2026-12-30T00:00:00Z" } };
  assert(fixtureAuthorizationError(expired)?.error === "ensayo_expired", "expired ensayo");
  assert(fixtureAuthorizationError(baseAuth) === null, "valid access should pass");
});

Deno.test("idempotency reuses only a completed fixture for the same ensayo and device", () => {
  const job = {
    id: JOB, ensayo_id: "ABCDEFGHIJKLMNOP", owner_device_id: DEVICE,
    status: "completed", recovery_test_fixture: true, result_paths: paths,
  };
  assert(classifyExistingFixture(job, job.ensayo_id, DEVICE, Date.parse("2026-12-31T12:00:00Z"), 15 * 60 * 1000).kind === "reuse", "same fixture should be reused");
  assert(classifyExistingFixture(job, "QRSTUVWXYZABCDEF", DEVICE, Date.parse("2026-12-31T12:00:00Z"), 15 * 60 * 1000).kind === "conflict", "different ensayo must conflict");
  assert(classifyExistingFixture(job, job.ensayo_id, "cel-00000000000000000000", Date.parse("2026-12-31T12:00:00Z"), 15 * 60 * 1000).kind === "conflict", "different device must conflict");
  assert(classifyExistingFixture({ ...job, status: "processing" }, job.ensayo_id, DEVICE, Date.parse("2026-12-31T12:00:00Z"), 15 * 60 * 1000).kind === "conflict", "non-completed job must conflict");
  assert(classifyExistingFixture({ ...job, recovery_test_fixture: false }, job.ensayo_id, DEVICE, Date.parse("2026-12-31T12:00:00Z"), 15 * 60 * 1000).kind === "conflict", "non-fixture job must conflict");
  assert(classifyExistingFixture({ ...job, result_paths: { ...paths, Extra: "outside" } }, job.ensayo_id, DEVICE, Date.parse("2026-12-31T12:00:00Z"), 15 * 60 * 1000).kind === "conflict", "invalid paths must conflict");
});

Deno.test("idempotency distinguishes fresh and stale uploading reservations", () => {
  const now = Date.parse("2026-12-31T12:00:00Z");
  const active = { id: JOB, ensayo_id: "ABCDEFGHIJKLMNOP", owner_device_id: DEVICE, status: "uploading", recovery_test_fixture: true, result_paths: paths, created_at: new Date(now - 60_000).toISOString() };
  const stale = { ...active, created_at: new Date(now - 16 * 60_000).toISOString() };
  assert(classifyExistingFixture(active, active.ensayo_id, DEVICE, now, 15 * 60_000).kind === "in_progress", "fresh reservation remains protected");
  assert(classifyExistingFixture(stale, stale.ensayo_id, DEVICE, now, 15 * 60_000).kind === "stale", "expired reservation can be recovered");
});

Deno.test("concurrent create recovery removes losing uploads before reusing winner", async () => {
  const order: string[] = [];
  const winner = { id: JOB };
  const result = await recoverConcurrentFixtureCreate(
    [paths.Voz, paths.Batería],
    async uploaded => { order.push(`remove:${uploaded.length}`); return {}; },
    async () => { order.push("lookup-winner"); return winner; },
  );
  assert(result.winner === winner, "winner should be returned");
  assert(!result.cleanupError, "cleanup should succeed");
  assert(order.join(",") === "remove:2,lookup-winner", "losing objects must be removed before winner lookup");
});

Deno.test("concurrent create recovery reports cleanup failure and does not hide it", async () => {
  const result = await recoverConcurrentFixtureCreate(
    [paths.Voz],
    async () => ({ error: new Error("storage unavailable") }),
    async () => ({ id: JOB }),
  );
  assert(result.cleanupError, "cleanup failure must be surfaced");
  assert(result.winner?.id === JOB, "winner lookup still runs for diagnosis/recovery");
});

Deno.test("cleanup stops before deleting the job if Storage removal fails", async () => {
  let deleted = false;
  const result = await cleanupFixtureResources(
    Object.values(paths),
    async () => ({ error: new Error("storage failure") }),
    async () => { deleted = true; return {}; },
  );
  assert(result === "storage_failed", "storage failure result");
  assert(!deleted, "database row must remain when storage removal fails");
});

Deno.test("cleanup reports database failure after Storage removal", async () => {
  const calls: string[] = [];
  const result = await cleanupFixtureResources(
    Object.values(paths),
    async () => { calls.push("storage"); return {}; },
    async () => { calls.push("database"); return { error: new Error("database failure") }; },
  );
  assert(result === "job_failed", "database failure result");
  assert(calls.join(",") === "storage,database", "storage must be removed before row deletion");
});

Deno.test("cleanup succeeds in Storage-then-database order", async () => {
  const calls: string[] = [];
  const result = await cleanupFixtureResources(
    Object.values(paths),
    async () => { calls.push("storage"); return {}; },
    async () => { calls.push("database"); return {}; },
  );
  assert(result === "cleaned", "cleanup success result");
  assert(calls.join(",") === "storage,database", "cleanup order");
});
