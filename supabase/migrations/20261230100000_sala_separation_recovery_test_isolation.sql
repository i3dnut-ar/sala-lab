-- SALA LAB only: isolate recovery-test fixtures from ordinary user jobs.
-- Applied and verified only in project i3dnut-sala-lab (migration version 20261230105719).
begin;

alter table public.sala_separation_jobs
  add column if not exists recovery_test_fixture boolean not null default false;

comment on column public.sala_separation_jobs.recovery_test_fixture is
  'True only for explicitly seeded LAB recovery-test fixtures. Ordinary recovery dispatch must exclude these rows.';

-- A fixture marker may only be set by a service-role request. The normal
-- application path leaves the column at its false default.
create or replace function public.sala_guard_recovery_test_fixture()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.recovery_test_fixture
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'recovery_test_fixture_service_role_required'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists sala_guard_recovery_test_fixture on public.sala_separation_jobs;
create trigger sala_guard_recovery_test_fixture
before insert or update of recovery_test_fixture
on public.sala_separation_jobs
for each row execute function public.sala_guard_recovery_test_fixture();

-- The scheduled production-like reaper must never claim test fixtures.
create or replace function public.sala_claim_separation_recovery_batch(
  p_batch_size integer default 10,
  p_dispatch_lease_seconds integer default 90
)
returns table(job_id uuid, dispatch_token uuid)
language plpgsql
security definer
set search_path = ''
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
     where not j.recovery_test_fixture
       and j.status in ('authorized','uploaded','submitted','processing','downloading','persisted','provider_deleted')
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

-- Test reaper RPC: it can reserve exactly one row, and only when that row
-- was explicitly marked as a test fixture. It cannot sweep the jobs table.
create or replace function public.sala_claim_separation_recovery_fixture(
  p_job_id uuid,
  p_dispatch_lease_seconds integer default 90
)
returns table(job_id uuid, dispatch_token uuid)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_job_id is null then
    raise exception 'recovery_fixture_job_id_required' using errcode = '22023';
  end if;
  if p_dispatch_lease_seconds < 15 or p_dispatch_lease_seconds > 300 then
    raise exception 'recovery_dispatch_lease_out_of_range' using errcode = '22023';
  end if;

  return query
  with candidate as (
    select j.id
      from public.sala_separation_jobs j
     where j.id = p_job_id
       and j.recovery_test_fixture
       and j.status in ('authorized','uploaded','submitted','processing','downloading','persisted','provider_deleted')
       and (j.lease_token is null or j.lease_expires_at <= clock_timestamp())
       and (j.recovery_dispatch_token is null or j.recovery_dispatch_expires_at <= clock_timestamp())
       and j.recovery_next_dispatch_at <= clock_timestamp()
       and j.recovery_exhausted_at is null
       and j.recovery_dispatch_failures < 8
     for update skip locked
  )
  update public.sala_separation_jobs j
     set recovery_dispatch_token = gen_random_uuid(),
         recovery_dispatch_expires_at = clock_timestamp() + make_interval(secs => p_dispatch_lease_seconds),
         updated_at = clock_timestamp()
    from candidate c
   where j.id = c.id
  returning j.id, j.recovery_dispatch_token;
end;
$$;

revoke all on function public.sala_claim_separation_recovery_batch(integer,integer) from public, anon, authenticated;
revoke all on function public.sala_claim_separation_recovery_fixture(uuid,integer) from public, anon, authenticated;
revoke all on function public.sala_guard_recovery_test_fixture() from public, anon, authenticated;
grant execute on function public.sala_claim_separation_recovery_batch(integer,integer) to service_role;
grant execute on function public.sala_claim_separation_recovery_fixture(uuid,integer) to service_role;

commit;
