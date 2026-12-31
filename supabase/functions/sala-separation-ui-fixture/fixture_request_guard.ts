export type FixtureEnv = Record<string, string | undefined>;

const LAB_HOST = "vajuymdinxiykycvmvmy.supabase.co";
const LIVE_FLAGS = ["SALA_WORKER_DISPATCH_ENABLED", "SALA_LALAL_LIVE_ENABLED"] as const;

function isAllowedOrigin(origin: string | null): boolean {
  return !origin || origin === "https://i3dnut-ar.github.io" ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function json(status: number, error: string, origin: string | null): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      ...(origin && isAllowedOrigin(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

/** Returns an early HTTP response for transport and environment guard failures, or null. */
export function guardFixtureRequest(req: Request, env: FixtureEnv): Response | null {
  const origin = req.headers.get("origin");

  if (req.method === "OPTIONS") {
    if (origin && !isAllowedOrigin(origin)) return new Response(null, { status: 403 });
    return new Response("ok", {
      headers: {
        ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
        "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin",
      },
    });
  }
  if (req.method !== "POST") return json(405, "method_not_allowed", origin);
  if (origin && !isAllowedOrigin(origin)) return json(403, "origin_not_allowed", origin);

  let hostname = "";
  try { hostname = new URL(env.SUPABASE_URL ?? "").hostname; } catch { /* invalid URL */ }
  if (hostname !== LAB_HOST) return json(404, "lab_project_only", origin);
  if (env.SALA_UI_FIXTURE_TEST_ENABLED !== "true") {
    return json(404, "fixture_harness_disabled", origin);
  }
  if (LIVE_FLAGS.some(name => env[name] === "true")) {
    return json(423, "live_processing_flags_must_remain_disabled", origin);
  }
  return null;
}
