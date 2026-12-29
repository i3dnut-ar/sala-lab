-- SALA LAB only: durable, fenced dispatch reservations for expired separation jobs.
-- This migration is proposed in Git; it has NOT been applied to any Supabase project.
begin;

alter table public.sala_separation_jobs
  add column if not exists recovery_dispatch_token uuid,
  add column if not exists recovery_dispatch_expires_at timestamptz,
  add column if not exists recovery_dispatch_failures integer not null default 0,
  add column if not exists recovery_next_dispatch_at timestamptz not null default now(),
  add column if not exists recovery_exhausted_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sala_separation_jobs'::regclass
      and conname = 'sala_separation_jobs_recovery_dispatch_pair_check'
  ) then
    alter table public.sala_separation_jobs
      add constraint sala_separation_jobs_recovery_dispatch_pair_check
      check ((recovery_dispatch_token is null) = (recovery_dispatch_expires_at is null));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sala_separation_jobs'::regclass
      and conname = 'sala_separation_jobs_recovery_failures_check'
  ) then
    alter table public.sala_separation_jobs
      add constraint sala_separation_jobs_recovery_failures_check
      check (recovery_dispatch_failures >= 0);
  end if;
end $$;

create index if not exists sala_separation_jobs_recovery_due_idx
  on public.sala_separation_jobs (recovery_next_dispatch_at, lease_expires_at, created_at)
  where status in ('authorized','uploaded','submitted','processing','downloading','persisted','provider_deleted')
    and recovery_exhausted_at is null;

-- Include every persisted, resumable state in the atomic worker lease claim.
-- The previous version omitted 'uploaded', which could strand a job after upload.
create or replace function public.sala_claim_separation_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_lease_seconds integer default 120
)
returns setof public.sala_separation_jobs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_job_id is null or p_lease_token is null then
    raise exception 'invalid_lease_arguments' using errcode = '22023';
  end if;
  if p_lease_seconds < 15 or p_lease_seconds > 900 then
    raise exception 'lease_seconds_out_of_range' using errcode = '22023';
  end if;

  return query
  update public.sala_separation_jobs as job
     set lease_token = p_lease_token,
         lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds),
         lease_attempts = job.lease_attempts + case when job.lease_token is distinct from p_lease_token then 1 else 0 end,
         updated_at = clock_timestamp()
   where job.id = p_job_id
     and job.status in ('authorized','uploaded','submitted','processing','downloading','persisted','provider_deleted')
     and (job.lease_token is null or job.lease_expires_at <= clock_timestamp() or job.lease_token = p_lease_token)
  returning job.*;
end;
$$;

revoke all on function public.sala_claim_separation_job(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.sala_claim_separation_job(uuid,uuid,integer) to service_role;

create or replace function public.sala_claim_separation_recovery_batch(
  p_batch_size integer default 10,
  p_dispatch_lease_seconds integer default 90
)
returns table(job_id uuid, dispatch_token uuid)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_batch_size < 1 or p_batch_size > 50 then
    raise exception 'recovery_batch_size_out_of_range' using errcode = '22023';
  end if;
  if p_dispatch_lease_seconds < 15 or p_dispatch_lease_seconds > 300 then
    raise exception 'recovery_dispatch_lease_out_of_range' using errcode = '22023';
  end if;

  return query
  with candidates as (
    select j.id
      from public.sala_separation_jobs j
     where j.status in ('authorized','uploaded','submitted','processing','downloading','persisted','provider_deleted')
       and (j.lease_token is null or j.lease_expires_at <= clock_timestamp())
       and (j.recovery_dispatch_token is null or j.recovery_dispatch_expires_at <= clock_timestamp())
       and j.recovery_next_dispatch_at <= clock_timestamp()
       and j.recovery_exhausted_at is null
       and j.recovery_dispatch_failures < 8
     order by j.recovery_next_dispatch_at, j.created_at
     for update skip locked
     limit p_batch_size
  )
  update public.sala_separation_jobs j
     set recovery_dispatch_token = gen_random_uuid(),
         recovery_dispatch_expires_at = clock_timestamp() + make_interval(secs => p_dispatch_lease_seconds),
         updated_at = clock_timestamp()
    from candidates c
   where j.id = c.id
  returning j.id, j.recovery_dispatch_token;
end;
$$;

create or replace function public.sala_finish_separation_recovery_dispatch(
  p_job_id uuid,
  p_dispatch_token uuid,
  p_accepted boolean
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_job_id is null or p_dispatch_token is null or p_accepted is null then
    raise exception 'invalid_recovery_finish_arguments' using errcode = '22023';
  end if;

  update public.sala_separation_jobs
     set recovery_dispatch_failures = case when p_accepted then 0 else recovery_dispatch_failures + 1 end,
         recovery_next_dispatch_at = case
           when p_accepted then clock_timestamp() + interval '30 seconds'
           else clock_timestamp() + make_interval(secs =>
             least(1800, 30 * (2 ^ least(recovery_dispatch_failures, 6))::integer))
         end,
         recovery_exhausted_at = case
           when not p_accepted and recovery_dispatch_failures + 1 >= 8 then clock_timestamp()
           else recovery_exhausted_at
         end,
         recovery_dispatch_token = null,
         recovery_dispatch_expires_at = null,
         updated_at = clock_timestamp()
   where id = p_job_id
     and recovery_dispatch_token = p_dispatch_token
     and recovery_dispatch_expires_at > clock_timestamp();

  return found;
end;
$$;

revoke all on function public.sala_claim_separation_recovery_batch(integer,integer) from public, anon, authenticated;
revoke all on function public.sala_finish_separation_recovery_dispatch(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.sala_claim_separation_recovery_batch(integer,integer) to service_role;
grant execute on function public.sala_finish_separation_recovery_dispatch(uuid,uuid,boolean) to service_role;

commit;
