-- SALA LAB: vínculo de dispositivo creador y registro privado de Push.
-- No se crean políticas para anon/authenticated: sólo la Edge Function con service role opera estas tablas.

alter table public.ensayos
  add column if not exists owner_device_id text;

create table if not exists public.sala_push_subscriptions (
  device_id text primary key
    check (device_id ~ '^cel-[A-Za-z0-9]{20}$'),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  expiration_time timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_success_at timestamptz,
  disabled_at timestamptz
);

create table if not exists public.sala_expiry_notifications (
  ensayo_id text primary key
    references public.ensayos(id) on delete cascade,
  device_id text not null
    check (device_id ~ '^cel-[A-Za-z0-9]{20}$'),
  scheduled_for timestamptz not null,
  sent_at timestamptz,
  status text not null default 'pending'
    check (status in ('pending','sent','failed','skipped')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sala_expiry_notifications_pending_idx
  on public.sala_expiry_notifications (scheduled_for)
  where status in ('pending','failed') and sent_at is null;

alter table public.sala_push_subscriptions enable row level security;
alter table public.sala_expiry_notifications enable row level security;

revoke all on public.sala_push_subscriptions from anon, authenticated;
revoke all on public.sala_expiry_notifications from anon, authenticated;
grant all on public.sala_push_subscriptions to service_role;
grant all on public.sala_expiry_notifications to service_role;
