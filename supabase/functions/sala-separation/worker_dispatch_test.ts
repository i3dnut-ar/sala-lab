import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { dispatchSeparationWorker } from "./worker_dispatch.ts";

const JOB = "123e4567-e89b-42d3-a456-426614174000";

Deno.test("dispatch is disabled unless both server-side flags are enabled", async () => {
  let calls = 0;
  const result = await dispatchSeparationWorker(JOB, {
    getEnv: name => name === "SALA_WORKER_DISPATCH_ENABLED" ? "true" : undefined,
    fetcher: async () => { calls++; return new Response(null, { status: 202 }); },
  });
  assertEquals(result, { state: "disabled" });
  assertEquals(calls, 0);
});

Deno.test("dispatch sends secret default only in apikey header", async () => {
  const capturedRequests: Request[] = [];
  const result = await dispatchSeparationWorker(JOB, {
    getEnv: name => ({
      SALA_WORKER_DISPATCH_ENABLED: "true",
      SALA_LALAL_LIVE_ENABLED: "true",
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_test_only" }),
    })[name],
    fetcher: async (input, init) => {
      capturedRequests.push(new Request(input, init));
      return new Response(null, { status: 202 });
    },
  });
  assertEquals(result, { state: "dispatched", http_status: 202 });
  const captured = capturedRequests[0];
  if (!captured) throw new Error("fetch was not called");
  assertEquals(captured.url, "https://example.supabase.co/functions/v1/sala-separation-worker");
  assertEquals(captured.method, "POST");
  assertEquals(captured.headers.get("apikey"), "sb_secret_test_only");
  assertEquals(captured.headers.get("authorization"), null);
  assertEquals(await captured.json(), { job_id: JOB });
});

Deno.test("dispatch never follows redirects", async () => {
  let redirectMode = "";
  const result = await dispatchSeparationWorker(JOB, {
    getEnv: name => ({
      SALA_WORKER_DISPATCH_ENABLED: "true",
      SALA_LALAL_LIVE_ENABLED: "true",
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_test_only" }),
    })[name],
    fetcher: async (_input, init) => {
      redirectMode = String(init?.redirect);
      return new Response(null, { status: 307 });
    },
  });
  assertEquals(redirectMode, "error");
  assertEquals(result, { state: "rejected", http_status: 307 });
});

Deno.test("missing secret and invalid job IDs fail closed", async () => {
  const base: Record<string, string> = {
    SALA_WORKER_DISPATCH_ENABLED: "true",
    SALA_LALAL_LIVE_ENABLED: "true",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SECRET_KEYS: JSON.stringify({}),
  };
  const missing = await dispatchSeparationWorker(JOB, {
    getEnv: name => base[name],
    fetcher: async () => { throw new Error("must not call"); },
  });
  assertEquals(missing, { state: "misconfigured", reason: "secret_default_missing" });

  const invalid = await dispatchSeparationWorker("not-a-uuid", {
    getEnv: name => base[name],
    fetcher: async () => { throw new Error("must not call"); },
  });
  assertEquals(invalid, { state: "rejected", http_status: 400 });
});
