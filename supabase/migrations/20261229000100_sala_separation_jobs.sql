-- SALA LAB: registro seguro de trabajos de separación.
-- No habilita compras, packs, consumo de créditos ni llamadas al proveedor.
create table if not exists public.sala_separation_jobs (
  id uuid primary key default gen_random_uuid(),
  ensayo_id text not null references public.ensayos(id) on delete cascade,
  owner_device_id text not null check (owner_device_id ~ '^cel-[A-Za-z0-9]{20}$'),
  idempotency_key uuid not null,
  source_bucket text not null check (source_bucket = 'ensayos-privado'),
  source_path text not null,
  source_duration_seconds numeric(10,3) not null check (source_duration_seconds > 0 and source_duration_seconds <= 540),
  requested_stems text[] not null default array['vocals','drum','bass']::text[],
  provider text not null default 'lalal_ai' check (provider in ('lalal_ai')),
  status text not null default 'authorized'
    check (status in ('authorized','uploaded','submitted','processing','downloading','persisted','provider_deleted','completed','partial','failed')),
  estimated_api_minutes numeric(10,3) not null check (estimated_api_minutes > 0),
  actual_api_minutes numeric(10,3),
  provider_source_id text,
  provider_task_ids jsonb not null default '[]'::jsonb,
  result_paths jsonb not null default '{}'::jsonb,
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (owner_device_id, idempotency_key)
);
create index if not exists sala_separation_jobs_ensayo_created_idx on public.sala_separation_jobs (ensayo_id, created_at desc);
create index if not exists sala_separation_jobs_status_created_idx on public.sala_separation_jobs (status, created_at)
  where status not in ('completed','failed','provider_deleted');
alter table public.sala_separation_jobs enable row level security;
revoke all on public.sala_separation_jobs from anon, authenticated;
grant all on public.sala_separation_jobs to service_role;
comment on table public.sala_separation_jobs is 'SALA LAB: trabajos de separación. Acceso exclusivo backend; no representa saldo ni venta de minutos.';
comment on column public.sala_separation_jobs.estimated_api_minutes is 'Estimación informativa: duración del audio por cantidad de stems solicitados. No es un débito.';
comment on column public.sala_separation_jobs.actual_api_minutes is 'Consumo confirmado por proveedor; queda null hasta integrar y verificar respuesta del proveedor.';
