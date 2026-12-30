-- Manual, rollback-only verification for:
-- 20261230100000_sala_separation_recovery_test_isolation.sql
-- Run only in i3dnut-sala-lab after the migration is reviewed and applied.
-- The script aborts if any ordinary recovery candidate exists, so the normal
-- batch RPC cannot reserve a real user's job during this check.
begin;

do $$
declare
  v_fixture_ensayo text := 'RECOVTEST0000001';
  v_fixture_job uuid := '00000000-0000-4000-8000-000000000201';
  v_claimed integer;
begin
  if exists (
    select 1
      from public.sala_separation_jobs j
     where not coalesce(j.recovery_test_fixture, false)
       and j.status in ('authorized','uploaded','submitted','processing','downloading','persisted','provider_deleted')
       and (j.lease_token is null or j.lease_expires_at <= clock_timestamp())
       and (j.recovery_dispatch_token is null or j.recovery_dispatch_expires_at <= clock_timestamp())
       and j.recovery_next_dispatch_at <= clock_timestamp()
       and j.recovery_exhausted_at is null
       and j.recovery_dispatch_failures < 8
  ) then
    raise exception 'verification_aborted_ordinary_recovery_candidates_exist';
  end if;

  perform set_config('request.jwt.claim.role', 'service_role', true);

  insert into public.ensayos (id, nombre, fecha, duracion, temas, owner_device_id)
  values (v_fixture_ensayo, 'SALA recovery fixture verification', clock_timestamp(), 1, '[]'::jsonb, 'cel-AAAAAAAAAAAAAAAAAAAA');

  insert into public.sala_separation_jobs (
    id, ensayo_id, owner_device_id, idempotency_key, source_bucket, source_path,
    source_duration_seconds, requested_stems, provider, status, estimated_api_minutes,
    recovery_test_fixture
  ) values (
    v_fixture_job, v_fixture_ensayo, 'cel-AAAAAAAAAAAAAAAAAAAA',
    '00000000-0000-4000-8000-000000000202', 'ensayos-privado',
    'recovery-test/verification/source.wav', 1,
    array['vocals','drum','bass'], 'lalal_ai', 'authorized', 0.05, true
  );

  perform set_config('request.jwt.claim.role', 'authenticated', true);
  begin
    update public.sala_separation_jobs
       set recovery_test_fixture = true
     where id = v_fixture_job;
    raise exception 'fixture_marker_write_should_have_been_denied';
  exception when insufficient_privilege then
    null;
  end;

  perform set_config('request.jwt.claim.role', 'service_role', true);

  select count(*) into v_claimed
    from public.sala_claim_separation_recovery_batch(10, 90);
  if v_claimed <> 0 then
    raise exception 'ordinary_reaper_claimed_fixture_or_unexpected_job';
  end if;

  select count(*) into v_claimed
    from public.sala_claim_separation_recovery_fixture(v_fixture_job, 90);
  if v_claimed <> 1 then
    raise exception 'fixture_reaper_did_not_claim_exact_fixture';
  end if;

  select count(*) into v_claimed
    from public.sala_claim_separation_recovery_fixture(v_fixture_job, 90);
  if v_claimed <> 0 then
    raise exception 'fixture_reaper_claimed_same_reservation_twice';
  end if;

  if not has_function_privilege('service_role', 'public.sala_claim_separation_recovery_fixture(uuid,integer)', 'EXECUTE') then
    raise exception 'service_role_fixture_rpc_permission_missing';
  end if;
  if has_function_privilege('anon', 'public.sala_claim_separation_recovery_fixture(uuid,integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.sala_claim_separation_recovery_fixture(uuid,integer)', 'EXECUTE') then
    raise exception 'fixture_rpc_exposed_to_client_role';
  end if;

  delete from public.sala_separation_jobs where id = v_fixture_job;
  delete from public.ensayos where id = v_fixture_ensayo;
end;
$$;

rollback;
