-- Optional LAB-only setup. Do not run until the migration and Edge Function have
-- been reviewed and deployed in LAB, and the dedicated flag is intentionally enabled.
-- Store the exact LAB endpoint and server secret in Supabase Vault:
--   sala_ui_fixture_reaper_url
--   sala_ui_fixture_reaper_apikey
-- This schedule is independent of the real worker reaper.
-- Requires pg_cron, pg_net and Vault extensions.

select cron.unschedule(jobid)
from cron.job
where jobname = 'sala-ui-fixture-reaper';

select cron.schedule(
  'sala-ui-fixture-reaper',
  '* * * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'sala_ui_fixture_reaper_url' limit 1),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'sala_ui_fixture_reaper_apikey' limit 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
  $job$
);
