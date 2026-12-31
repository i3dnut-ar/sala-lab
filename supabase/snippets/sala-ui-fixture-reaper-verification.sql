-- LAB-only verification for 20261231120000_sala_ui_fixture_cleanup_reaper.sql.
-- Run only AFTER the migration is applied in LAB.
-- All fixture rows and lease mutations are inside this transaction and rolled back.
begin;

do $verification$
declare
  v_ensayo_id text;
  v_job_id uuid;
  v_old_token uuid;
  v_new_token uuid;
  v_lease timestamptz;
  v_last_error text;
  v_claim_count integer;
  v_exists boolean;
begin
  -- Do not let this test claim or modify an existing abandoned fixture.
  if exists (
    select 1
      from public.sala_separation_jobs
     where recovery_test_fixture is true
       and status = 'uploading'
       and created_at <= clock_timestamp() - interval '15 minutes'
       and (fixture_cleanup_token is null
            or fixture_cleanup_lease_expires_at is null
            or fixture_cleanup_lease_expires_at <= clock_timestamp())
  ) then
    raise exception 'verification_aborted_existing_due_fixture';
  end if;

  select id into v_ensayo_id
    from public.ensayos
   order by id
   limit 1;
  if v_ensayo_id is null then
    raise exception 'verification_requires_existing_ensayo';
  end if;

  if has_function_privilege('anon',
       'public.sala_claim_expired_ui_fixture_cleanup(integer,integer)', 'EXECUTE')
     or has_function_privilege('authenticated',
       'public.sala_claim_expired_ui_fixture_cleanup(integer,integer)', 'EXECUTE')
     or has_function_privilege('anon',
       'public.sala_finish_ui_fixture_cleanup(uuid,uuid,boolean,text)', 'EXECUTE')
     or has_function_privilege('authenticated',
       'public.sala_finish_ui_fixture_cleanup(uuid,uuid,boolean,text)', 'EXECUTE') then
    raise exception 'verification_failed_client_role_rpc_privileges';
  end if;

  if not has_function_privilege('service_role',
       'public.sala_claim_expired_ui_fixture_cleanup(integer,integer)', 'EXECUTE')
     or not has_function_privilege('service_role',
       'public.sala_finish_ui_fixture_cleanup(uuid,uuid,boolean,text)', 'EXECUTE') then
    raise exception 'verification_failed_service_role_rpc_privileges';
  end if;

  insert into public.sala_separation_jobs (
    ensayo_id, owner_device_id, idempotency_key, source_bucket, source_path,
    source_duration_seconds, status, estimated_api_minutes,
    recovery_test_fixture, result_paths, created_at
  ) values (
    v_ensayo_id,
    'cel-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 20),
    gen_random_uuid(),
    'ensayos-privado',
    'verification/rollback-only/source.wav',
    1,
    'uploading',
    0.001,
    true,
    jsonb_build_object(
      'Voz', 'separaciones/00000000-0000-4000-8000-000000000001/voz.audio',
      'Batería', 'separaciones/00000000-0000-4000-8000-000000000001/bateria.audio',
      'Bajo', 'separaciones/00000000-0000-4000-8000-000000000001/bajo.audio',
      'Resto', 'separaciones/00000000-0000-4000-8000-000000000001/resto.audio'
    ),
    clock_timestamp() - interval '16 minutes'
  )
  returning id into v_job_id;

  -- Use the real job UUID in the fixture paths, as the runtime validator expects.
  update public.sala_separation_jobs
     set result_paths = jsonb_build_object(
       'Voz', 'separaciones/' || v_job_id::text || '/voz.audio',
       'Batería', 'separaciones/' || v_job_id::text || '/bateria.audio',
       'Bajo', 'separaciones/' || v_job_id::text || '/bajo.audio',
       'Resto', 'separaciones/' || v_job_id::text || '/resto.audio'
     )
   where id = v_job_id;

  select count(*) into v_claim_count
    from public.sala_claim_expired_ui_fixture_cleanup(20, 300) c
   where c.job_id = v_job_id;
  if v_claim_count <> 1 then
    raise exception 'verification_failed_first_claim';
  end if;

  select fixture_cleanup_token into v_old_token
    from public.sala_separation_jobs
   where id = v_job_id;
  if v_old_token is null then
    raise exception 'verification_failed_claim_token';
  end if;

  -- Simulate a Storage failure. The row must retain its active lease/token.
  if not public.sala_finish_ui_fixture_cleanup(
    v_job_id, v_old_token, false, 'fixture_storage_cleanup_failed'
  ) then
    raise exception 'verification_failed_storage_failure_record';
  end if;

  select fixture_cleanup_lease_expires_at, fixture_cleanup_last_error
    into v_lease, v_last_error
    from public.sala_separation_jobs
   where id = v_job_id;
  if v_lease is null or v_lease <= clock_timestamp()
     or v_last_error <> 'fixture_storage_cleanup_failed' then
    raise exception 'verification_failed_failure_backoff_state';
  end if;

  -- A one-minute Cron tick must not reclaim while the 300-second lease is active.
  select count(*) into v_claim_count
    from public.sala_claim_expired_ui_fixture_cleanup(20, 300) c
   where c.job_id = v_job_id;
  if v_claim_count <> 0 then
    raise exception 'verification_failed_immediate_retry_was_allowed';
  end if;

  -- Simulate expiry, then prove a new token fences the previous claimant.
  update public.sala_separation_jobs
     set fixture_cleanup_lease_expires_at = clock_timestamp() - interval '1 second'
   where id = v_job_id
     and fixture_cleanup_token = v_old_token;

  select count(*) into v_claim_count
    from public.sala_claim_expired_ui_fixture_cleanup(20, 300) c
   where c.job_id = v_job_id;
  if v_claim_count <> 1 then
    raise exception 'verification_failed_retry_after_lease_expiry';
  end if;

  select fixture_cleanup_token into v_new_token
    from public.sala_separation_jobs
   where id = v_job_id;
  if v_new_token is null or v_new_token = v_old_token then
    raise exception 'verification_failed_token_rotation';
  end if;

  if public.sala_finish_ui_fixture_cleanup(v_job_id, v_old_token, true, null) then
    raise exception 'verification_failed_stale_token_was_accepted';
  end if;

  if not public.sala_finish_ui_fixture_cleanup(v_job_id, v_new_token, true, null) then
    raise exception 'verification_failed_current_token_finalize';
  end if;

  select exists (
    select 1 from public.sala_separation_jobs where id = v_job_id
  ) into v_exists;
  if v_exists then
    raise exception 'verification_failed_successful_cleanup_kept_row';
  end if;

  raise notice 'PASS: role grants, isolated claim, Storage-failure backoff, lease expiry retry, stale-token fencing, and successful row deletion';
end;
$verification$;

rollback;
