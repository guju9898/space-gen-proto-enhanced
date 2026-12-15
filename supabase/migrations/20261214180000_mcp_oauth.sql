-- OAuth 2.1 clients, authorization codes, and grants for the hosted MCP server.
-- Access tokens are rs_live_ API keys (api_keys). Grants record expiry and refresh.
-- Service role only.

create table if not exists public.oauth_clients (
  client_id text primary key,
  client_secret_hash text,
  client_name text not null default '',
  redirect_uris text[] not null,
  grant_types text[] not null default array['authorization_code', 'refresh_token']::text[],
  response_types text[] not null default array['code']::text[],
  token_endpoint_auth_method text not null default 'none',
  created_at timestamptz not null default now(),
  constraint oauth_clients_redirect_uris_nonempty check (cardinality(redirect_uris) > 0),
  constraint oauth_clients_auth_method_check check (
    token_endpoint_auth_method in ('none', 'client_secret_basic', 'client_secret_post')
  )
);

create table if not exists public.oauth_authorization_codes (
  code_hash text primary key,
  client_id text not null references public.oauth_clients (client_id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null,
  code_challenge_method text not null default 'S256',
  scope text not null,
  resource text,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists oauth_authorization_codes_expires_idx
  on public.oauth_authorization_codes (expires_at);

create table if not exists public.oauth_grants (
  id uuid primary key default gen_random_uuid(),
  access_key_hash text not null unique,
  refresh_token_hash text not null unique,
  api_key_id uuid not null references public.api_keys (id) on delete cascade,
  client_id text not null references public.oauth_clients (client_id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  scope text not null,
  resource text,
  expires_at timestamptz not null,
  refresh_expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists oauth_grants_user_id_idx on public.oauth_grants (user_id);

alter table public.oauth_clients enable row level security;
alter table public.oauth_authorization_codes enable row level security;
alter table public.oauth_grants enable row level security;

revoke all on table public.oauth_clients from public, anon, authenticated;
revoke all on table public.oauth_authorization_codes from public, anon, authenticated;
revoke all on table public.oauth_grants from public, anon, authenticated;

grant all on table public.oauth_clients to service_role;
grant all on table public.oauth_authorization_codes to service_role;
grant all on table public.oauth_grants to service_role;

notify pgrst, 'reload schema';
