-- SALA LAB: endurecimiento de identidad de dispositivo y cola Push.
-- Aplicar sólo en Supabase LAB. No contiene secretos.

create table if not exists public.sala_push_devices (
  device_id text primary key check (device_id ~ '^cel-[A-Za-z0-9]{20}$'),
  token_hash text not null check (token_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.sala_push_devices enable row level security;
revoke all on public.sala_push_devices from anon, authenticated;
grant all on public.sala_push_devices to service_role;

alter table public.sala_expiry_notifications
  add column if not exists expiry_at timestamptz,
  add column if not exists next_attempt_at timestamptz not null default now(),
  add column if not exists claimed_until timestamptz;

alter table public.sala_expiry_notifications
  drop constraint if exists sala_expiry_notifications_status_check;
alter table public.sala_expiry_notifications
  add constraint sala_expiry_notifications_status_check
  check (status in ('pending','processing','sent','failed','skipped'));

create index if not exists sala_expiry_notifications_claim_idx
  on public.sala_expiry_notifications (next_attempt_at, scheduled_for)
  where status in ('pending','failed','processing') and sent_at is null;

create or replace function public.sala_register_push_device(
  p_device_id text, p_token_hash text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_hash text;
begin
  if p_device_id !~ '^cel-[A-Za-z0-9]{20}$'
     or p_token_hash !~ '^[a-f0-9]{64}$' then
    return false;
  end if;
  insert into public.sala_push_devices(device_id, token_hash)
  values (p_device_id, p_token_hash)
  on conflict (device_id) do nothing;
  select token_hash into v_hash
  from public.sala_push_devices
  where device_id = p_device_id;
  return v_hash = p_token_hash;
end;
$$;

create or replace function public.sala_queue_expiry_notification(
  p_ensayo_id text, p_device_id text, p_expiry_at timestamptz
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.sala_expiry_notifications(
    ensayo_id, device_id, expiry_at, scheduled_for, status,
    attempts, next_attempt_at, claimed_until, sent_at, last_error, updated_at
  ) values (
    p_ensayo_id, p_device_id, p_expiry_at, p_expiry_at - interval '24 hours',
    'pending', 0, now(), null, null, null, now()
  )
  on conflict (ensayo_id) do update set
    device_id = excluded.device_id,
    expiry_at = excluded.expiry_at,
    scheduled_for = excluded.scheduled_for,
    status = 'pending',
    attempts = 0,
    next_attempt_at = now(),
    claimed_until = null,
    sent_at = null,
    last_error = null,
    updated_at = now()
  where public.sala_expiry_notifications.expiry_at
        is distinct from excluded.expiry_at;
end;
$$;

create or replace function public.sala_claim_expiry_notifications(p_limit integer default 50)
returns table(ensayo_id text, device_id text, attempts integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with candidates as (
    select n.ensayo_id
    from public.sala_expiry_notifications n
    where n.sent_at is null
      and n.attempts < 5
      and n.scheduled_for <= now()
      and n.next_attempt_at <= now()
      and (
        n.status in ('pending','failed')
        or (n.status = 'processing' and n.claimed_until < now())
      )
    order by n.scheduled_for
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 50), 100))
  ), claimed as (
    update public.sala_expiry_notifications n
    set status = 'processing',
        attempts = n.attempts + 1,
        claimed_until = now() + interval '5 minutes',
        updated_at = now()
    from candidates c
    where n.ensayo_id = c.ensayo_id
    returning n.ensayo_id, n.device_id, n.attempts
  )
  select c.ensayo_id, c.device_id, c.attempts from claimed c;
end;
$$;

create or replace function public.sala_finish_expiry_notification(
  p_ensayo_id text, p_success boolean, p_error text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.sala_expiry_notifications
  set status = case when p_success then 'sent' else 'failed' end,
      sent_at = case when p_success then now() else null end,
      claimed_until = null,
      next_attempt_at = case
        when p_success then now()
        else now() + make_interval(mins => least(60, 5 * power(2, greatest(0, attempts - 1))::integer))
      end,
      last_error = case when p_success then null else left(coalesce(p_error,'push_delivery_failed'), 100) end,
      updated_at = now()
  where ensayo_id = p_ensayo_id
    and status = 'processing'
    and sent_at is null;
  return found;
end;
$$;

-- Cancelar avisos todavía no enviados si el ensayo fue renovado/reactivado
-- o si cambió su vencimiento. La próxima ventana se encolará con el nuevo ciclo.
create or replace function public.sala_cancel_stale_expiry_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  update public.sala_expiry_notifications n
  set status = 'skipped', claimed_until = null,
      last_error = 'expiry_changed_or_cleared', updated_at = now()
  from public.ensayos e
  where e.id = n.ensayo_id
    and n.sent_at is null
    and n.status in ('pending','failed','processing')
    and (e.expira is null or e.expira is distinct from n.expiry_at);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.sala_register_push_device(text,text) from public, anon, authenticated;
revoke all on function public.sala_queue_expiry_notification(text,text,timestamptz) from public, anon, authenticated;
revoke all on function public.sala_claim_expiry_notifications(integer) from public, anon, authenticated;
revoke all on function public.sala_finish_expiry_notification(text,boolean,text) from public, anon, authenticated;
revoke all on function public.sala_cancel_stale_expiry_notifications() from public, anon, authenticated;
grant execute on function public.sala_register_push_device(text,text) to service_role;
grant execute on function public.sala_queue_expiry_notification(text,text,timestamptz) to service_role;
grant execute on function public.sala_claim_expiry_notifications(integer) to service_role;
grant execute on function public.sala_finish_expiry_notification(text,boolean,text) to service_role;
grant execute on function public.sala_cancel_stale_expiry_notifications() to service_role;
