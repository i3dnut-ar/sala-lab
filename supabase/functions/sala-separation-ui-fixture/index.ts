import { withSupabase } from "npm:@supabase/server@1";
import { createFixtureHttpHandler } from "./fixture_handler.ts";

Deno.serve(withSupabase({ auth: "publishable", cors: "disabled" }, async (req, ctx) => {
  const handler = createFixtureHttpHandler({
    admin: ctx.supabaseAdmin,
    env: {
      SUPABASE_URL: Deno.env.get("SUPABASE_URL"),
      SALA_UI_FIXTURE_TEST_ENABLED: Deno.env.get("SALA_UI_FIXTURE_TEST_ENABLED"),
      SALA_WORKER_DISPATCH_ENABLED: Deno.env.get("SALA_WORKER_DISPATCH_ENABLED"),
      SALA_LALAL_LIVE_ENABLED: Deno.env.get("SALA_LALAL_LIVE_ENABLED"),
    },
  });
  return await handler(req);
}));
