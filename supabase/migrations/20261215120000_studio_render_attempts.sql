-- Server-side render attempts and upload rate limits.
-- No anon/authenticated access. Service role only. No user emails or photo bytes.

create table if not exists public.studio_render_attempts (
  id uuid primary key,
  status text not null check (status in ('queued', 'running', 'completed', 'failed')),
  surface text not null,
  error_class text,
  image_url text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table if not exists public.studio_upload_events (
  id uuid primary key default gen_random_uuid(),
  ip_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists studio_upload_events_ip_created_idx
  on public.studio_upload_events (ip_hash, created_at desc);

create table if not exists public.ops_alert_state (
  alert_key text primary key,
  last_level text not null,
  last_sent_at timestamptz not null default now()
);

alter table public.studio_render_attempts enable row level security;
alter table public.studio_upload_events enable row level security;
alter table public.ops_alert_state enable row level security;

revoke all on public.studio_render_attempts from public, anon, authenticated;
revoke all on public.studio_upload_events from public, anon, authenticated;
revoke all on public.ops_alert_state from public, anon, authenticated;

grant all on public.studio_render_attempts to service_role;
grant all on public.studio_upload_events to service_role;
grant all on public.ops_alert_state to service_role;

create or replace function public.ops_storage_bytes()
returns bigint
language sql
stable
security definer
set search_path = storage, public
as $$
  select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects;
$$;

revoke all on function public.ops_storage_bytes() from public, anon, authenticated;
grant execute on function public.ops_storage_bytes() to service_role;
