-- LAB-only: durable, fenced cleanup claims for abandoned UI audio fixtures.
begin;

alter table public.sala_separation_jobs
  add column if not exists fixture_cleanup_token uuid,
  add column if not exists fixture_cleanup_lease_expires_at timestamptz,
  add column if not exists fixture_cleanup_attempts integer not null default 0,
  add column if not exists fixture_cleanup_last_error text;

alter table public.sala_separation_jobs
  drop constraint if exists sala_separation_jobs_fixture_cleanup_attempts_check,
  add constraint sala_separation_jobs_fixture_cleanup_attempts_check
    check (fixture_cleanup_attempts >= 0);

create index if not exists sala_separation_jobs_fixture_cleanup_due_idx
  on public.sala_separation_jobs (created_at, fixture_cleanup_lease_expires_at)
  where recovery_test_fixture is true and status = 'uploading';

create or replace function public.sala_claim_expired_ui_fixture_cleanup(
  p_batch_size integer default 20,
  p_cleanup_lease_seconds integer default 300
)
returns table(job_id uuid, result_paths jsonb, cleanup_token uuid)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_batch_size is null or p_batch_size < 1 or p_batch_size > 100
     or p_cleanup_lease_seconds is null or p_cleanup_lease_seconds < 30 or p_cleanup_lease_seconds > 900 then
    raise exception 'invalid_fixture_cleanup_claim_arguments' using errcode = '22023';
  end if;

  return query
  with candidates as (
    select j.id
      from public.sala_separation_jobs j
     where j.recovery_test_fixture is true
       and j.status = 'uploading'
       and j.created_at <= clock_timestamp() - interval '15 minutes'
       and (j.fixture_cleanup_token is null
            or j.fixture_cleanup_lease_expires_at is null
            or j.fixture_cleanup_lease_expires_at <= clock_timestamp())
     order by j.created_at
     for update skip locked
     limit p_batch_size
  ), claimed as (
    update public.sala_separation_jobs j
       set fixture_cleanup_token = gen_random_uuid(),
           fixture_cleanup_lease_expires_at = clock_timestamp() + make_interval(secs => p_cleanup_lease_seconds),
           fixture_cleanup_attempts = j.fixture_cleanup_attempts + 1,
           fixture_cleanup_last_error = null,
           updated_at = clock_timestamp()
      from candidates c
     where j.id = c.id
    returning j.id, j.result_paths, j.fixture_cleanup_token
  )
  select claimed.id, claimed.result_paths, claimed.fixture_cleanup_token from claimed;
end;
$function$;

create or replace function public.sala_finish_ui_fixture_cleanup(
  p_job_id uuid,
  p_cleanup_token uuid,
  p_storage_cleaned boolean,
  p_error_code text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  affected integer;
begin
  if p_job_id is null or p_cleanup_token is null or p_storage_cleaned is null then
    raise exception 'invalid_fixture_cleanup_finish_arguments' using errcode = '22023';
  end if;
  if p_error_code is not null and p_error_code not in ('fixture_paths_invalid','fixture_storage_cleanup_failed') then
    raise exception 'invalid_fixture_cleanup_error' using errcode = '22023';
  end if;

  if p_storage_cleaned then
    delete from public.sala_separation_jobs
     where id = p_job_id
       and recovery_test_fixture is true
       and status = 'uploading'
       and fixture_cleanup_token = p_cleanup_token
       and fixture_cleanup_lease_expires_at > clock_timestamp();
    get diagnostics affected = row_count;
    return affected = 1;
  end if;

  -- Keep the current fencing token and lease until it expires. This provides
  -- bounded retry backoff (normally 300 seconds) instead of allowing the next
  -- one-minute Cron tick to immediately reclaim a persistent Storage failure.
  update public.sala_separation_jobs
     set fixture_cleanup_last_error = coalesce(p_error_code, 'fixture_cleanup_failed'),
         updated_at = clock_timestamp()
   where id = p_job_id
     and recovery_test_fixture is true
     and status = 'uploading'
     and fixture_cleanup_token = p_cleanup_token
     and fixture_cleanup_lease_expires_at > clock_timestamp();
  get diagnostics affected = row_count;
  return affected = 1;
end;
$function$;

revoke all on function public.sala_claim_expired_ui_fixture_cleanup(integer,integer) from public, anon, authenticated;
revoke all on function public.sala_finish_ui_fixture_cleanup(uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.sala_claim_expired_ui_fixture_cleanup(integer,integer) to service_role;
grant execute on function public.sala_finish_ui_fixture_cleanup(uuid,uuid,boolean,text) to service_role;

commit;
