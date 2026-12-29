import { createRecoveryReaper, type RecoveryClaim } from "./recovery_reaper.ts";

const JOB = "00000000-0000-4000-8000-000000000099";
const TOKEN = "00000000-0000-4000-8000-000000000098";
const request = (method = "POST", headers = new Headers()) =>
  new Request("https://reaper.test", { method, headers, body: method === "GET" ? undefined : "{}" });
const enabled = () => ({
  getEnv: (name: string) => ({
    SALA_WORKER_DISPATCH_ENABLED: "true",
    SALA_LALAL_LIVE_ENABLED: "true",
  } as Record<string, string>)[name],
  isTrustedService: () => true,
  claimBatch: async (): Promise<RecoveryClaim[]> => [{ job_id: JOB, dispatch_token: TOKEN }],
  finish: async () => true,
  dispatch: async () => 202,
});

Deno.test("reaper rejects browser requests and untrusted callers", async () => {
  let claims = 0;
  const deps = { ...enabled(), claimBatch: async () => { claims++; return []; } };
  const handler = createRecoveryReaper(deps);
  const browser = await handler(request("POST", new Headers({ origin: "https://app.test" })));
  const untrusted = await createRecoveryReaper({ ...deps, isTrustedService: () => false })(request());
  if (browser.status !== 403 || untrusted.status !== 403 || claims !== 0) throw new Error("reaper auth gate failed");
});

Deno.test("reaper remains inert unless both explicit flags are enabled", async () => {
  let claims = 0;
  const deps = { ...enabled(), getEnv: () => undefined, claimBatch: async () => { claims++; return []; } };
  const response = await createRecoveryReaper(deps)(request());
  const body = await response.json();
  if (body.state !== "disabled" || claims !== 0) throw new Error("disabled reaper must not query jobs");
});

Deno.test("reaper dispatches a claimed job and acknowledges accepted status", async () => {
  const finished: unknown[] = [];
  const deps = {
    ...enabled(),
    finish: async (...args: [string, string, boolean]) => { finished.push(args); return true; },
  };
  const response = await createRecoveryReaper(deps)(request());
  const body = await response.json();
  if (body.dispatched !== 1 || body.failed !== 0) throw new Error("accepted dispatch should be counted");
  if (JSON.stringify(finished) !== JSON.stringify([[JOB, TOKEN, true]])) throw new Error("dispatch must be acknowledged with its claim token");
});

Deno.test("HTTP 409 is treated as accepted because a worker already owns the lease", async () => {
  let accepted: boolean | undefined;
  const deps = { ...enabled(), dispatch: async () => 409, finish: async (_id: string, _token: string, value: boolean) => { accepted = value; return true; } };
  await createRecoveryReaper(deps)(request());
  if (accepted !== true) throw new Error("busy worker should not cause repeated dispatch backoff");
});

Deno.test("failed dispatch is recorded for backoff", async () => {
  let accepted: boolean | undefined;
  const deps = { ...enabled(), dispatch: async () => { throw new Error("network"); }, finish: async (_id: string, _token: string, value: boolean) => { accepted = value; return true; } };
  const response = await createRecoveryReaper(deps)(request());
  const body = await response.json();
  if (accepted !== false || body.failed !== 1) throw new Error("failed dispatch must be recorded");
});

Deno.test("reaper does not hide a lost dispatch reservation", async () => {
  const deps = { ...enabled(), finish: async () => false };
  const response = await createRecoveryReaper(deps)(request());
  const body = await response.json();
  if (body.failed !== 1) throw new Error("failed finalization must be visible");
});
