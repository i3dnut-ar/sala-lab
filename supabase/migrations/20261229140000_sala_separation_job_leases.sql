-- SALA LAB: atomic worker leases for separation jobs. Proposed only; not applied.
alter table public.sala_separation_jobs
  add column if not exists lease_token uuid,
  add column if not exists lease_expires_at timestamptz,
  add column if not exists lease_attempts integer not null default 0;

alter table public.sala_separation_jobs
  add constraint sala_separation_jobs_lease_pair_check
  check ((lease_token is null) = (lease_expires_at is null));
alter table public.sala_separation_jobs
  add constraint sala_separation_jobs_lease_attempts_check
  check (lease_attempts >= 0);

create index if not exists sala_separation_jobs_lease_queue_idx
  on public.sala_separation_jobs (status, lease_expires_at, created_at)
  where status not in ('completed', 'failed', 'provider_deleted');

create or replace function public.sala_claim_separation_job(p_job_id uuid, p_lease_token uuid, p_lease_seconds integer default 120)
returns setof public.sala_separation_jobs
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_job_id is null or p_lease_token is null then raise exception 'invalid_lease_arguments' using errcode = '22023'; end if;
  if p_lease_seconds < 15 or p_lease_seconds > 900 then raise exception 'lease_seconds_out_of_range' using errcode = '22023'; end if;
  return query
  update public.sala_separation_jobs as job
     set lease_token = p_lease_token,
         lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds),
         lease_attempts = job.lease_attempts + case when job.lease_token is distinct from p_lease_token then 1 else 0 end,
         updated_at = clock_timestamp()
   where job.id = p_job_id
     and job.status in ('authorized','uploading','submitted','processing','downloading','persisted','cleanup_pending')
     and (job.lease_token is null or job.lease_expires_at <= clock_timestamp() or job.lease_token = p_lease_token)
  returning job.*;
end; $$;

create or replace function public.sala_renew_separation_job_lease(p_job_id uuid, p_lease_token uuid, p_lease_seconds integer default 120)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_job_id is null or p_lease_token is null then raise exception 'invalid_lease_arguments' using errcode = '22023'; end if;
  if p_lease_seconds < 15 or p_lease_seconds > 900 then raise exception 'lease_seconds_out_of_range' using errcode = '22023'; end if;
  update public.sala_separation_jobs
     set lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds), updated_at = clock_timestamp()
   where id = p_job_id and lease_token = p_lease_token and lease_expires_at > clock_timestamp()
     and status not in ('completed','failed','provider_deleted');
  return found;
end; $$;

create or replace function public.sala_release_separation_job_lease(p_job_id uuid, p_lease_token uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_job_id is null or p_lease_token is null then raise exception 'invalid_lease_arguments' using errcode = '22023'; end if;
  update public.sala_separation_jobs set lease_token = null, lease_expires_at = null, updated_at = clock_timestamp()
   where id = p_job_id and lease_token = p_lease_token;
  return found;
end; $$;

revoke all on function public.sala_claim_separation_job(uuid,uuid,integer) from public, anon, authenticated;
revoke all on function public.sala_renew_separation_job_lease(uuid,uuid,integer) from public, anon, authenticated;
revoke all on function public.sala_release_separation_job_lease(uuid,uuid) from public, anon, authenticated;
grant execute on function public.sala_claim_separation_job(uuid,uuid,integer) to service_role;
grant execute on function public.sala_renew_separation_job_lease(uuid,uuid,integer) to service_role;
grant execute on function public.sala_release_separation_job_lease(uuid,uuid) to service_role;
