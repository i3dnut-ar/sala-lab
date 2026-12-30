-- SALA LAB only: durable evidence and explicit reconciliation for ambiguous provider uploads.
begin;

alter table public.sala_separation_jobs
  add column if not exists upload_attempt_id uuid,
  add column if not exists upload_started_at timestamptz,
  add column if not exists source_sha256 text,
  add column if not exists upload_review_required_at timestamptz;

alter table public.sala_separation_jobs
  drop constraint if exists sala_separation_jobs_upload_attempt_pair_check,
  add constraint sala_separation_jobs_upload_attempt_pair_check
    check ((upload_attempt_id is null) = (upload_started_at is null)),
  drop constraint if exists sala_separation_jobs_source_sha256_check,
  add constraint sala_separation_jobs_source_sha256_check
    check (source_sha256 is null or source_sha256 ~ '^[0-9a-f]{64}

alter table public.sala_separation_jobs
  drop constraint if exists sala_separation_jobs_status_check;
alter table public.sala_separation_jobs
  add constraint sala_separation_jobs_status_check
  check (status = any (array[
    'authorized','uploading','upload_review','uploaded','submitted','processing',
    'downloading','persisted','provider_deleted','completed','partial','failed'
  ]::text[]));

create table if not exists public.sala_separation_upload_review_events (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.sala_separation_jobs(id) on delete cascade,
  resolution text not null check (resolution in ('source_id_found','confirmed_not_uploaded')),
  provider_source_id text,
  operator_reference text not null check (length(operator_reference) between 1 and 120),
  note text not null check (length(note) between 1 and 1000),
  upload_attempt_id uuid,
  source_sha256 text,
  resolved_at timestamptz not null default clock_timestamp(),
  check (
    (resolution = 'source_id_found' and provider_source_id is not null and length(provider_source_id) > 0)
    or (resolution = 'confirmed_not_uploaded' and provider_source_id is null)
  )
);

alter table public.sala_separation_upload_review_events enable row level security;
revoke all on public.sala_separation_upload_review_events from public, anon, authenticated;
grant all on public.sala_separation_upload_review_events to service_role;

create or replace function public.sala_update_separation_job_with_lease(
  p_job_id uuid,
  p_lease_token uuid,
  p_patch jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  requested_status text;
begin
  if p_job_id is null or p_lease_token is null or p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'invalid_fenced_update_arguments' using errcode = '22023';
  end if;

  if p_patch - array[
    'status','provider_source_id','provider_task_ids','result_paths','completed_at',
    'error_code','upload_attempt_id','upload_started_at','source_sha256','upload_review_required_at'
  ]::text[] <> '{}'::jsonb then
    raise exception 'fenced_update_field_not_allowed' using errcode = '22023';
  end if;

  requested_status := p_patch->>'status';
  if requested_status is not null and requested_status not in
    ('authorized','uploading','upload_review','uploaded','submitted','processing',
     'downloading','persisted','provider_deleted','completed','partial','failed') then
    raise exception 'invalid_separation_job_status' using errcode = '22023';
  end if;

  update public.sala_separation_jobs
     set status = case when p_patch ? 'status' then p_patch->>'status' else status end,
         provider_source_id = case when p_patch ? 'provider_source_id' then nullif(p_patch->>'provider_source_id','null') else provider_source_id end,
         provider_task_ids = case when p_patch ? 'provider_task_ids' then p_patch->'provider_task_ids' else provider_task_ids end,
         result_paths = case when p_patch ? 'result_paths' then p_patch->'result_paths' else result_paths end,
         completed_at = case when p_patch ? 'completed_at' then nullif(p_patch->>'completed_at','null')::timestamptz else completed_at end,
         error_code = case when p_patch ? 'error_code' then nullif(p_patch->>'error_code','null') else error_code end,
         upload_attempt_id = case when p_patch ? 'upload_attempt_id' then nullif(p_patch->>'upload_attempt_id','null')::uuid else upload_attempt_id end,
         upload_started_at = case when p_patch ? 'upload_started_at' then nullif(p_patch->>'upload_started_at','null')::timestamptz else upload_started_at end,
         source_sha256 = case when p_patch ? 'source_sha256' then nullif(p_patch->>'source_sha256','null') else source_sha256 end,
         upload_review_required_at = case when p_patch ? 'upload_review_required_at' then nullif(p_patch->>'upload_review_required_at','null')::timestamptz else upload_review_required_at end,
         updated_at = clock_timestamp()
   where id = p_job_id
     and lease_token = p_lease_token
     and lease_expires_at > clock_timestamp()
     and status not in ('completed','failed','upload_review');

  return found;
end;
$function$;

create index if not exists sala_separation_jobs_uploading_lease_idx
  on public.sala_separation_jobs (lease_expires_at)
  where status = 'uploading';

-- A hard runtime termination may leave the row in uploading without executing
-- the worker's catch/failure hook. Quarantine it after the worker lease expires;
-- never dispatch it back to the upload path.
create or replace function public.sala_quarantine_expired_separation_uploads()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  quarantined_count integer;
begin
  update public.sala_separation_jobs
     set status = 'upload_review',
         error_code = 'upload_outcome_unknown_manual_review',
         upload_review_required_at = coalesce(upload_review_required_at, clock_timestamp()),
         updated_at = clock_timestamp()
   where status = 'uploading'
     and (lease_token is null or lease_expires_at <= clock_timestamp());

  get diagnostics quarantined_count = row_count;
  return quarantined_count;
end;
$function$;

revoke all on function public.sala_quarantine_expired_separation_uploads() from public, anon, authenticated;
grant execute on function public.sala_quarantine_expired_separation_uploads() to service_role;

create or replace function public.sala_resolve_separation_upload_review(
  p_job_id uuid,
  p_resolution text,
  p_operator_reference text,
  p_note text,
  p_provider_source_id text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_job public.sala_separation_jobs%rowtype;
begin
  if p_job_id is null or p_resolution is null
     or p_resolution not in ('source_id_found','confirmed_not_uploaded')
     or p_operator_reference is null or length(trim(p_operator_reference)) not between 1 and 120
     or p_note is null or length(trim(p_note)) not between 1 and 1000 then
    raise exception 'invalid_upload_review_resolution' using errcode = '22023';
  end if;
  if p_resolution = 'source_id_found' and (p_provider_source_id is null or length(trim(p_provider_source_id)) = 0) then
    raise exception 'provider_source_id_required' using errcode = '22023';
  end if;
  if p_resolution = 'confirmed_not_uploaded' and p_provider_source_id is not null then
    raise exception 'provider_source_id_not_allowed' using errcode = '22023';
  end if;

  select * into current_job
    from public.sala_separation_jobs
   where id = p_job_id
     and status = 'upload_review'
     and error_code = 'upload_outcome_unknown_manual_review'
   for update;

  if not found then return false; end if;

  insert into public.sala_separation_upload_review_events (
    job_id, resolution, provider_source_id, operator_reference, note,
    upload_attempt_id, source_sha256
  ) values (
    p_job_id, p_resolution, p_provider_source_id, trim(p_operator_reference), trim(p_note),
    current_job.upload_attempt_id, current_job.source_sha256
  );

  update public.sala_separation_jobs
     set status = case when p_resolution = 'source_id_found' then 'uploaded' else 'authorized' end,
         provider_source_id = case when p_resolution = 'source_id_found' then p_provider_source_id else null end,
         upload_attempt_id = case when p_resolution = 'source_id_found' then upload_attempt_id else null end,
         upload_started_at = case when p_resolution = 'source_id_found' then upload_started_at else null end,
         source_sha256 = case when p_resolution = 'source_id_found' then source_sha256 else null end,
         error_code = null,
         upload_review_required_at = null,
         updated_at = clock_timestamp()
   where id = p_job_id;

  return true;
end;
$function$;

revoke all on function public.sala_resolve_separation_upload_review(uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.sala_resolve_separation_upload_review(uuid,text,text,text,text) to service_role;

commit;
);

alter table public.sala_separation_jobs
  drop constraint if exists sala_separation_jobs_status_check;
alter table public.sala_separation_jobs
  add constraint sala_separation_jobs_status_check
  check (status = any (array[
    'authorized','uploading','upload_review','uploaded','submitted','processing',
    'downloading','persisted','provider_deleted','completed','partial','failed'
  ]::text[]));

create table if not exists public.sala_separation_upload_review_events (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.sala_separation_jobs(id) on delete cascade,
  resolution text not null check (resolution in ('source_id_found','confirmed_not_uploaded')),
  provider_source_id text,
  operator_reference text not null check (length(operator_reference) between 1 and 120),
  note text not null check (length(note) between 1 and 1000),
  upload_attempt_id uuid,
  source_sha256 text,
  resolved_at timestamptz not null default clock_timestamp(),
  check (
    (resolution = 'source_id_found' and provider_source_id is not null and length(provider_source_id) > 0)
    or (resolution = 'confirmed_not_uploaded' and provider_source_id is null)
  )
);

alter table public.sala_separation_upload_review_events enable row level security;
revoke all on public.sala_separation_upload_review_events from public, anon, authenticated;
grant all on public.sala_separation_upload_review_events to service_role;

create or replace function public.sala_update_separation_job_with_lease(
  p_job_id uuid,
  p_lease_token uuid,
  p_patch jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  requested_status text;
begin
  if p_job_id is null or p_lease_token is null or p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'invalid_fenced_update_arguments' using errcode = '22023';
  end if;

  if p_patch - array[
    'status','provider_source_id','provider_task_ids','result_paths','completed_at',
    'error_code','upload_attempt_id','upload_started_at','source_sha256'
  ]::text[] <> '{}'::jsonb then
    raise exception 'fenced_update_field_not_allowed' using errcode = '22023';
  end if;

  requested_status := p_patch->>'status';
  if requested_status is not null and requested_status not in
    ('authorized','uploading','upload_review','uploaded','submitted','processing',
     'downloading','persisted','provider_deleted','completed','partial','failed') then
    raise exception 'invalid_separation_job_status' using errcode = '22023';
  end if;

  update public.sala_separation_jobs
     set status = case when p_patch ? 'status' then p_patch->>'status' else status end,
         provider_source_id = case when p_patch ? 'provider_source_id' then nullif(p_patch->>'provider_source_id','null') else provider_source_id end,
         provider_task_ids = case when p_patch ? 'provider_task_ids' then p_patch->'provider_task_ids' else provider_task_ids end,
         result_paths = case when p_patch ? 'result_paths' then p_patch->'result_paths' else result_paths end,
         completed_at = case when p_patch ? 'completed_at' then nullif(p_patch->>'completed_at','null')::timestamptz else completed_at end,
         error_code = case when p_patch ? 'error_code' then nullif(p_patch->>'error_code','null') else error_code end,
         upload_attempt_id = case when p_patch ? 'upload_attempt_id' then nullif(p_patch->>'upload_attempt_id','null')::uuid else upload_attempt_id end,
         upload_started_at = case when p_patch ? 'upload_started_at' then nullif(p_patch->>'upload_started_at','null')::timestamptz else upload_started_at end,
         source_sha256 = case when p_patch ? 'source_sha256' then nullif(p_patch->>'source_sha256','null') else source_sha256 end,
         updated_at = clock_timestamp()
   where id = p_job_id
     and lease_token = p_lease_token
     and lease_expires_at > clock_timestamp()
     and status not in ('completed','failed','upload_review');

  return found;
end;
$function$;

create or replace function public.sala_resolve_separation_upload_review(
  p_job_id uuid,
  p_resolution text,
  p_operator_reference text,
  p_note text,
  p_provider_source_id text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_job public.sala_separation_jobs%rowtype;
begin
  if p_job_id is null
     or p_resolution not in ('source_id_found','confirmed_not_uploaded')
     or p_operator_reference is null or length(trim(p_operator_reference)) not between 1 and 120
     or p_note is null or length(trim(p_note)) not between 1 and 1000 then
    raise exception 'invalid_upload_review_resolution' using errcode = '22023';
  end if;
  if p_resolution = 'source_id_found' and (p_provider_source_id is null or length(trim(p_provider_source_id)) = 0) then
    raise exception 'provider_source_id_required' using errcode = '22023';
  end if;
  if p_resolution = 'confirmed_not_uploaded' and p_provider_source_id is not null then
    raise exception 'provider_source_id_not_allowed' using errcode = '22023';
  end if;

  select * into current_job
    from public.sala_separation_jobs
   where id = p_job_id
     and status = 'upload_review'
     and error_code = 'upload_outcome_unknown_manual_review'
   for update;

  if not found then return false; end if;

  insert into public.sala_separation_upload_review_events (
    job_id, resolution, provider_source_id, operator_reference, note,
    upload_attempt_id, source_sha256
  ) values (
    p_job_id, p_resolution, p_provider_source_id, trim(p_operator_reference), trim(p_note),
    current_job.upload_attempt_id, current_job.source_sha256
  );

  update public.sala_separation_jobs
     set status = case when p_resolution = 'source_id_found' then 'uploaded' else 'authorized' end,
         provider_source_id = case when p_resolution = 'source_id_found' then p_provider_source_id else null end,
         upload_attempt_id = case when p_resolution = 'source_id_found' then upload_attempt_id else null end,
         upload_started_at = case when p_resolution = 'source_id_found' then upload_started_at else null end,
         source_sha256 = case when p_resolution = 'source_id_found' then source_sha256 else null end,
         error_code = null,
         updated_at = clock_timestamp()
   where id = p_job_id;

  return true;
end;
$function$;

revoke all on function public.sala_resolve_separation_upload_review(uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.sala_resolve_separation_upload_review(uuid,text,text,text,text) to service_role;

commit;
