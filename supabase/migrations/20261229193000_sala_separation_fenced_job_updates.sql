-- SALA LAB: every worker checkpoint must prove current, unexpired lease ownership.
create or replace function public.sala_update_separation_job_with_lease(
  p_job_id uuid,
  p_lease_token uuid,
  p_patch jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  requested_status text;
begin
  if p_job_id is null or p_lease_token is null or p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'invalid_fenced_update_arguments' using errcode = '22023';
  end if;

  if p_patch - array['status','provider_source_id','provider_task_ids','result_paths','completed_at','error_code']::text[] <> '{}'::jsonb then
    raise exception 'fenced_update_field_not_allowed' using errcode = '22023';
  end if;

  requested_status := p_patch->>'status';
  if requested_status is not null and requested_status not in
    ('authorized','uploading','uploaded','submitted','processing','downloading','persisted','provider_deleted','completed','failed','cleanup_pending') then
    raise exception 'invalid_separation_job_status' using errcode = '22023';
  end if;

  update public.sala_separation_jobs
     set status = case when p_patch ? 'status' then p_patch->>'status' else status end,
         provider_source_id = case when p_patch ? 'provider_source_id' then nullif(p_patch->>'provider_source_id','null') else provider_source_id end,
         provider_task_ids = case when p_patch ? 'provider_task_ids' then p_patch->'provider_task_ids' else provider_task_ids end,
         result_paths = case when p_patch ? 'result_paths' then p_patch->'result_paths' else result_paths end,
         completed_at = case when p_patch ? 'completed_at' then nullif(p_patch->>'completed_at','null')::timestamptz else completed_at end,
         error_code = case when p_patch ? 'error_code' then nullif(p_patch->>'error_code','null') else error_code end,
         updated_at = clock_timestamp()
   where id = p_job_id
     and lease_token = p_lease_token
     and lease_expires_at > clock_timestamp()
     and status not in ('completed','failed','provider_deleted');

  return found;
end;
$$;

revoke all on function public.sala_update_separation_job_with_lease(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sala_update_separation_job_with_lease(uuid,uuid,jsonb) to service_role;
