-- Tighten reconciliation of ambiguous provider uploads in SALA LAB.
-- This is a forward-only correction: the original reconciliation migration
-- may already be recorded with an earlier generated version in LAB.
begin;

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
     or p_operator_reference is null
     or length(trim(p_operator_reference)) not between 1 and 120
     or p_note is null
     or length(trim(p_note)) not between 1 and 1000 then
    raise exception 'invalid_upload_review_resolution' using errcode = '22023';
  end if;

  if p_resolution = 'source_id_found'
     and (p_provider_source_id is null or length(trim(p_provider_source_id)) = 0) then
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

  if not found then
    return false;
  end if;

  if p_resolution = 'confirmed_not_uploaded' then
    -- A retry is forbidden while the previous lease is active or ambiguous.
    -- A separate 15-minute quarantine cooldown must also have elapsed.
    if (current_job.lease_token is not null and
        (current_job.lease_expires_at is null
         or current_job.lease_expires_at > clock_timestamp()))
       or current_job.upload_review_required_at is null
       or current_job.upload_review_required_at > clock_timestamp() - interval '15 minutes' then
      raise exception 'upload_review_cooldown_not_elapsed' using errcode = '55000';
    end if;

    if p_note not like 'Evidence reference: %'
       or position(
         'Provider confirmation: LALAL.AI explicitly confirmed non-receipt.'
         in p_note
       ) <= length('Evidence reference: ')
       or length(trim(substr(
         p_note,
         length('Evidence reference: ') + 1,
         position(
           'Provider confirmation: LALAL.AI explicitly confirmed non-receipt.'
           in p_note
         ) - length('Evidence reference: ') - 1
       ))) = 0 then
      raise exception 'provider_evidence_reference_required' using errcode = '22023';
    end if;
  end if;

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

revoke all on function public.sala_resolve_separation_upload_review(uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.sala_resolve_separation_upload_review(uuid,text,text,text,text)
  to service_role;

commit;
