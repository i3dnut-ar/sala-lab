-- LAB correction: recognize the effective Postgres role used by Supabase secret-key requests.
-- The trigger must run as INVOKER so current_user reflects the PostgREST role.
begin;

create or replace function public.sala_guard_recovery_test_fixture()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.recovery_test_fixture and current_user <> 'service_role' then
    raise exception 'recovery_test_fixture_service_role_required'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.sala_guard_recovery_test_fixture() from public, anon, authenticated;

commit;
