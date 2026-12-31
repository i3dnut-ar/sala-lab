import { createFixtureReaper, validateFixtureReaperPaths } from "./fixture_reaper.ts";

const JOB = "00000000-0000-4000-8000-000000000099";
const TOKEN = "00000000-0000-4000-8000-000000000098";
const PATHS = {
  "Voz": `separaciones/${JOB}/voz.audio`,
  "Batería": `separaciones/${JOB}/bateria.audio`,
  "Bajo": `separaciones/${JOB}/bajo.audio`,
  "Resto": `separaciones/${JOB}/resto.audio`,
};
const request = (method = "POST", headers = new Headers()) =>
  new Request("https://fixture-reaper.test", { method, headers, body: method === "GET" ? undefined : "{}" });
const base = () => ({
  getEnv: (name: string) => ({
    SUPABASE_URL: "https://vajuymdinxiykycvmvmy.supabase.co",
    SALA_UI_FIXTURE_REAPER_ENABLED: "true",
  } as Record<string, string>)[name],
  isTrustedService: () => true,
  claimBatch: async () => [{ job_id: JOB, result_paths: PATHS, cleanup_token: TOKEN }],
  remove: async () => ({}),
  finish: async () => true,
});

Deno.test("fixture path validator accepts exactly the four expected private paths", () => {
  if (!validateFixtureReaperPaths(JOB, PATHS)) throw new Error("valid fixture paths rejected");
  if (validateFixtureReaperPaths(JOB, { ...PATHS, Extra: "other" })) throw new Error("extra path accepted");
  if (validateFixtureReaperPaths(JOB, { ...PATHS, Voz: "separaciones/other/voz.audio" })) throw new Error("foreign job path accepted");
  if (validateFixtureReaperPaths(JOB, { ...PATHS, Resto: PATHS["Voz"] })) throw new Error("duplicate path accepted");
});

Deno.test("fixture reaper rejects browser and untrusted requests before claiming", async () => {
  let claims = 0;
  const deps = { ...base(), claimBatch: async () => { claims++; return []; } };
  const browser = await createFixtureReaper(deps)(request("POST", new Headers({ origin: "https://app.test" })));
  const untrusted = await createFixtureReaper({ ...deps, isTrustedService: () => false })(request());
  if (browser.status !== 403 || untrusted.status !== 403 || claims !== 0) throw new Error("auth gate failed");
});

Deno.test("fixture reaper rejects non-POST methods", async () => {
  const response = await createFixtureReaper(base())(request("GET"));
  if (response.status !== 405) throw new Error("non-POST request was accepted");
});

Deno.test("fixture reaper is inert when its dedicated flag is off", async () => {
  let claims = 0;
  const deps = { ...base(), getEnv: (name: string) => name === "SUPABASE_URL" ? "https://vajuymdinxiykycvmvmy.supabase.co" : undefined, claimBatch: async () => { claims++; return []; } };
  const response = await createFixtureReaper(deps)(request());
  const body = await response.json();
  if (body.state !== "disabled" || claims !== 0) throw new Error("disabled reaper claimed jobs");
});

Deno.test("fixture reaper refuses non-LAB project", async () => {
  let claims = 0;
  const deps = { ...base(), getEnv: (name: string) => name === "SUPABASE_URL" ? "https://production.supabase.co" : "true", claimBatch: async () => { claims++; return []; } };
  const response = await createFixtureReaper(deps)(request());
  if (response.status !== 403 || claims !== 0) throw new Error("non-LAB project was not blocked");
});

Deno.test("fixture reaper removes only validated fixture paths then finalizes the reservation", async () => {
  let removed: string[] = [];
  let finished: [string, string, boolean, string | null][] = [];
  const deps = {
    ...base(),
    remove: async (paths: string[]) => { removed = paths; return {}; },
    finish: async (...args: [string, string, boolean, string | null]) => { finished.push(args); return true; },
  };
  const response = await createFixtureReaper(deps)(request());
  const body = await response.json();
  if (body.cleaned !== 1 || body.failed !== 0) throw new Error("fixture not cleaned");
  if (removed.length !== 4 || finished.length !== 1 || finished[0][2] !== true) throw new Error("cleanup ordering/confirmation failed");
});

Deno.test("invalid fixture paths are never sent to Storage and reservation is retained", async () => {
  let removeCalls = 0;
  let finishArgs: unknown[] = [];
  const deps = {
    ...base(),
    claimBatch: async () => [{ job_id: JOB, result_paths: { ...PATHS, Voz: "outside" }, cleanup_token: TOKEN }],
    remove: async () => { removeCalls++; return {}; },
    finish: async (...args: [string, string, boolean, string | null]) => { finishArgs = args; return true; },
  };
  const response = await createFixtureReaper(deps)(request());
  const body = await response.json();
  if (removeCalls !== 0 || finishArgs[2] !== false || finishArgs[3] !== "fixture_paths_invalid" || body.failed !== 1) throw new Error("invalid path was not safely retained");
});

Deno.test("Storage failure is recorded and the database keeps the lease for bounded retry", async () => {
  let finishArgs: unknown[] = [];
  const deps = {
    ...base(),
    remove: async () => ({ error: new Error("storage unavailable") }),
    finish: async (...args: [string, string, boolean, string | null]) => { finishArgs = args; return true; },
  };
  const response = await createFixtureReaper(deps)(request());
  const body = await response.json();
  if (finishArgs[2] !== false ||
      finishArgs[3] !== "fixture_storage_cleanup_failed" ||
      body.failed !== 1) {
    throw new Error("Storage failure was not recorded for lease-bounded retry");
  }
});

Deno.test("failed database finalization is reported even after Storage cleanup", async () => {
  const deps = { ...base(), finish: async () => false };
  const response = await createFixtureReaper(deps)(request());
  const body = await response.json();
  if (body.cleaned !== 0 || body.failed !== 1) throw new Error("lost finalization was hidden");
});
