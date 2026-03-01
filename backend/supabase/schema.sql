-- Run in Supabase SQL editor.
-- This schema stores user accounts/profile metadata and one encrypted-at-rest state blob per user.

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
before update on public.profiles
for each row
execute function public.set_updated_at();

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
on public.profiles
for select
to authenticated
using (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
on public.profiles
for update
to authenticated
using (auth.uid() = id)
with check (auth.uid() = id);

create table if not exists public.account_entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_status text not null default 'none' check (plan_status in ('none', 'trial', 'paid')),
  allow_cloud_storage boolean not null default false,
  trial_ends_at timestamptz,
  last_webhook_event_id text,
  last_webhook_event_timestamp_ms bigint not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.account_entitlements
  add column if not exists last_webhook_event_id text;

alter table public.account_entitlements
  add column if not exists last_webhook_event_timestamp_ms bigint not null default 0;

drop trigger if exists trg_account_entitlements_updated_at on public.account_entitlements;
create trigger trg_account_entitlements_updated_at
before update on public.account_entitlements
for each row
execute function public.set_updated_at();

alter table public.account_entitlements enable row level security;

drop policy if exists "entitlements_select_own" on public.account_entitlements;
create policy "entitlements_select_own"
on public.account_entitlements
for select
to authenticated
using (auth.uid() = user_id);

create table if not exists public.revenuecat_webhook_events (
  event_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null,
  event_timestamp_ms bigint not null,
  received_at timestamptz not null default timezone('utc', now()),
  payload jsonb not null default '{}'::jsonb
);

create index if not exists idx_revenuecat_webhook_events_user_ts
on public.revenuecat_webhook_events (user_id, event_timestamp_ms desc);

alter table public.revenuecat_webhook_events enable row level security;

create table if not exists public.user_app_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state_json jsonb not null default '{}'::jsonb,
  schema_version integer not null default 1 check (schema_version >= 1 and schema_version <= 100),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_user_app_state_updated_at on public.user_app_state;
create trigger trg_user_app_state_updated_at
before update on public.user_app_state
for each row
execute function public.set_updated_at();

alter table public.user_app_state enable row level security;

drop policy if exists "state_select_own" on public.user_app_state;
create policy "state_select_own"
on public.user_app_state
for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "state_insert_own_if_entitled" on public.user_app_state;
drop policy if exists "state_update_own_if_entitled" on public.user_app_state;

create table if not exists public.ai_content_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null,
  assistant_message text not null,
  user_message_context text,
  conversation_id text,
  message_id text,
  screen text,
  app_version text,
  platform text,
  reporter_ip_hash text,
  request_id text,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_ai_content_reports_user_ts
on public.ai_content_reports (user_id, created_at desc);

create index if not exists idx_ai_content_reports_ip_ts
on public.ai_content_reports (reporter_ip_hash, created_at desc);

alter table public.ai_content_reports enable row level security;

drop policy if exists "ai_reports_select_own" on public.ai_content_reports;
create policy "ai_reports_select_own"
on public.ai_content_reports
for select
to authenticated
using (auth.uid() = user_id);
