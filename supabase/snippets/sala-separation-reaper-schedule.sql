-- Optional LAB setup only. Run after the recovery migration and after storing
-- the exact project URL and server secret in Supabase Vault:
--   name = sala_reaper_url       value = https://<project-ref>.supabase.co/functions/v1/sala-separation-reaper
--   name = sala_reaper_apikey    value = the server-side SUPABASE_SECRET_KEYS.default key
-- Never commit actual values or run this against production during LAB testing.
-- Requires the Supabase pg_cron, pg_net and Vault extensions to be enabled.

select cron.unschedule(jobid)
from cron.job
where jobname = 'sala-separation-reaper';

select cron.schedule(
  'sala-separation-reaper',
  '* * * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'sala_reaper_url' limit 1),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'sala_reaper_apikey' limit 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
  $job$
);
