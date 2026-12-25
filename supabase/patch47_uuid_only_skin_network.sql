-- PATCH47: Lamanor hesabı olmadan Minecraft UUID Skin Network migration
-- Run this file once in Supabase SQL Editor after the base PATCH46 schema.
-- It is intentionally idempotent (CREATE IF NOT EXISTS / CREATE OR REPLACE).
-- Do not put any service-role key in this file or in the launcher.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lamanor-skins', 'lamanor-skins', true, 524288, array['image/png'])
on conflict (id) do update set public = true, file_size_limit = 524288, allowed_mime_types = array['image/png'];

-- PATCH47: account-free UUID identity. A Minecraft UUID is bound only after an
-- online-mode Paper server consumes a short-lived one-time pairing code. The
-- launcher stores the resulting random device token encrypted with OS storage.
create table if not exists public.guest_skin_pair_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique check (code_hash ~ '^[a-f0-9]{64}$'),
  device_token_hash text not null check (device_token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  minecraft_uuid text,
  username text,
  created_at timestamptz not null default now(),
  constraint guest_skin_pair_uuid_format check (minecraft_uuid is null or minecraft_uuid ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  constraint guest_skin_pair_username_format check (username is null or username ~ '^[A-Za-z0-9_]{3,16}$')
);
create index if not exists guest_skin_pair_device_idx on public.guest_skin_pair_codes(device_token_hash, created_at desc);
create index if not exists guest_skin_pair_expiry_idx on public.guest_skin_pair_codes(expires_at) where consumed_at is null;

create table if not exists public.guest_skin_devices (
  id uuid primary key default gen_random_uuid(),
  minecraft_uuid text not null,
  username text not null,
  device_token_hash text not null unique check (device_token_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint guest_skin_devices_uuid_format check (minecraft_uuid ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  constraint guest_skin_devices_username_format check (username ~ '^[A-Za-z0-9_]{3,16}$')
);
create index if not exists guest_skin_devices_uuid_idx on public.guest_skin_devices(minecraft_uuid) where revoked_at is null;

create table if not exists public.guest_skin_profiles (
  id uuid primary key default gen_random_uuid(),
  minecraft_uuid text not null,
  username text not null,
  display_name text not null default 'Lamanor Görünümü',
  model text not null check (model in ('classic', 'slim')),
  skin_hash text not null,
  storage_path text not null,
  expected_texture_url text,
  signing_source text not null default 'mineskin' check (signing_source = 'mineskin'),
  signing_job_id text,
  texture_value text,
  texture_signature text,
  status text not null default 'processing' check (status in ('processing', 'ready', 'failed')),
  failure_reason text,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint guest_skin_profiles_uuid_format check (minecraft_uuid ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  constraint guest_skin_profiles_username_format check (username ~ '^[A-Za-z0-9_]{3,16}$'),
  constraint guest_skin_profiles_hash_format check (skin_hash ~ '^[0-9a-f]{64}$'),
  constraint guest_skin_profiles_signed_pair check ((texture_value is null and texture_signature is null) or (texture_value is not null and texture_signature is not null)),
  constraint guest_skin_profiles_ready_signature check (status <> 'ready' or (texture_value is not null and texture_signature is not null))
);
create index if not exists guest_skin_profiles_uuid_idx on public.guest_skin_profiles(minecraft_uuid, updated_at desc);
create unique index if not exists guest_skin_profiles_one_active_per_uuid on public.guest_skin_profiles(minecraft_uuid) where is_active = true;
create unique index if not exists guest_skin_profiles_hash_model on public.guest_skin_profiles(minecraft_uuid, skin_hash, model);

alter table public.guest_skin_pair_codes enable row level security;
alter table public.guest_skin_devices enable row level security;
alter table public.guest_skin_profiles enable row level security;
-- No direct anon/authenticated policies. All operations are performed by the
-- Vercel server function with the service-role key; the client only has a scoped
-- 256-bit device capability, never the Supabase service key.

create or replace function public.create_guest_skin_pair_code(p_code_hash text, p_device_token_hash text, p_expires_at timestamptz)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_code_hash !~ '^[a-f0-9]{64}$' or p_device_token_hash !~ '^[a-f0-9]{64}$' or p_expires_at <= now() or p_expires_at > now() + interval '11 minutes' then
    raise exception 'Invalid guest pairing request';
  end if;
  if exists (select 1 from public.guest_skin_pair_codes where device_token_hash = p_device_token_hash and created_at > now() - interval '10 seconds') then
    raise exception 'Pairing code rate limited';
  end if;
  update public.guest_skin_pair_codes set expires_at = now()
   where device_token_hash = p_device_token_hash and consumed_at is null and expires_at > now();
  insert into public.guest_skin_pair_codes(code_hash, device_token_hash, expires_at)
  values (lower(p_code_hash), lower(p_device_token_hash), p_expires_at);
  return p_expires_at;
end;
$$;
revoke all on function public.create_guest_skin_pair_code(text, text, timestamptz) from public;
revoke all on function public.create_guest_skin_pair_code(text, text, timestamptz) from anon;
revoke all on function public.create_guest_skin_pair_code(text, text, timestamptz) from authenticated;
grant execute on function public.create_guest_skin_pair_code(text, text, timestamptz) to service_role;

create or replace function public.consume_guest_skin_pair_code(p_code_hash text, p_minecraft_uuid text, p_username text, p_online_mode boolean)
returns table(minecraft_uuid text, username text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  code_row public.guest_skin_pair_codes%rowtype;
  linked_row public.guest_skin_devices%rowtype;
begin
  if not coalesce(p_online_mode, false) then raise exception 'Only online-mode Paper servers can verify Minecraft identity'; end if;
  if p_code_hash !~ '^[a-f0-9]{64}$'
     or p_minecraft_uuid !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or p_username !~ '^[A-Za-z0-9_]{3,16}$' then
    raise exception 'Invalid guest Minecraft identity';
  end if;
  select * into code_row from public.guest_skin_pair_codes
   where code_hash = lower(p_code_hash) and consumed_at is null and expires_at > now()
   for update;
  if not found then raise exception 'Pair code is invalid, expired, or already used'; end if;

  insert into public.guest_skin_devices as existing(minecraft_uuid, username, device_token_hash)
  values (lower(p_minecraft_uuid), p_username, code_row.device_token_hash)
  on conflict (device_token_hash) do update
     set username = excluded.username, last_seen_at = now()
   where existing.minecraft_uuid = excluded.minecraft_uuid and existing.revoked_at is null
  returning existing.* into linked_row;
  if linked_row.id is null then raise exception 'This device token is already bound to another Minecraft UUID'; end if;

  update public.guest_skin_pair_codes
     set consumed_at = now(), minecraft_uuid = lower(p_minecraft_uuid), username = p_username
   where id = code_row.id;
  return query select lower(p_minecraft_uuid), p_username;
end;
$$;
revoke all on function public.consume_guest_skin_pair_code(text, text, text, boolean) from public;
revoke all on function public.consume_guest_skin_pair_code(text, text, text, boolean) from anon;
revoke all on function public.consume_guest_skin_pair_code(text, text, text, boolean) from authenticated;
grant execute on function public.consume_guest_skin_pair_code(text, text, text, boolean) to service_role;

create or replace function public.activate_guest_lamanor_skin(p_skin_id uuid, p_minecraft_uuid text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.guest_skin_profiles where id = p_skin_id and minecraft_uuid = lower(p_minecraft_uuid) and status = 'ready' and texture_value is not null and texture_signature is not null for update) then
    raise exception 'Guest skin is not ready or does not belong to this UUID';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(lower(p_minecraft_uuid), 0));
  update public.guest_skin_profiles set is_active = false where minecraft_uuid = lower(p_minecraft_uuid) and is_active = true;
  update public.guest_skin_profiles set is_active = true, updated_at = now() where id = p_skin_id and minecraft_uuid = lower(p_minecraft_uuid);
  return true;
end;
$$;
revoke all on function public.activate_guest_lamanor_skin(uuid, text) from public;
revoke all on function public.activate_guest_lamanor_skin(uuid, text) from anon;
revoke all on function public.activate_guest_lamanor_skin(uuid, text) from authenticated;
grant execute on function public.activate_guest_lamanor_skin(uuid, text) to service_role;

