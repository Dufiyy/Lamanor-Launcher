-- Lamanor Skin Network / Supabase PostgreSQL schema
-- Run this once in Supabase SQL Editor before deploying the Vercel API.

create extension if not exists pgcrypto;

create table if not exists public.minecraft_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  minecraft_uuid text not null unique,
  username text not null,
  username_norm text not null,
  provider text not null default 'minecraft-java' check (provider = 'minecraft-java'),
  verified_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint minecraft_accounts_uuid_format check (minecraft_uuid ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  constraint minecraft_accounts_username_format check (username ~ '^[A-Za-z0-9_]{3,16}$'),
  constraint minecraft_accounts_username_norm check (username_norm = lower(username))
);

create index if not exists minecraft_accounts_owner_idx on public.minecraft_accounts(owner_id);
create index if not exists minecraft_accounts_username_idx on public.minecraft_accounts(username_norm);

create table if not exists public.skin_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  minecraft_account_id uuid not null references public.minecraft_accounts(id) on delete cascade,
  minecraft_uuid text not null,
  username text not null,
  display_name text not null default 'Lamanor Görünümü',
  model text not null check (model in ('classic', 'slim')),
  skin_hash text not null,
  storage_path text not null,
  expected_texture_url text not null check (expected_texture_url ~* '^https://textures\.minecraft\.net/texture/[a-f0-9]{32,64}$'),
  texture_value text,
  texture_signature text,
  status text not null default 'processing' check (status in ('processing', 'ready', 'failed')),
  failure_reason text,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint skin_profiles_hash_format check (skin_hash ~ '^[0-9a-f]{64}$'),
  constraint skin_profiles_signed_pair check ((texture_value is null and texture_signature is null) or (texture_value is not null and texture_signature is not null)),
  constraint skin_profiles_ready_signature check (status <> 'ready' or (texture_value is not null and texture_signature is not null))
);

create index if not exists skin_profiles_owner_idx on public.skin_profiles(owner_id, updated_at desc);
create index if not exists skin_profiles_account_idx on public.skin_profiles(minecraft_account_id, is_active, status);
create unique index if not exists skin_profiles_one_active_per_account
  on public.skin_profiles(minecraft_account_id) where is_active = true;
drop index if exists public.skin_profiles_account_hash;
create unique index if not exists skin_profiles_account_hash_model
  on public.skin_profiles(minecraft_account_id, skin_hash, model);

alter table public.minecraft_accounts enable row level security;
alter table public.skin_profiles enable row level security;

-- The launcher and Paper plugin never receive the service-role key.
-- All account writes pass through the Vercel function, which verifies Supabase Auth
-- and uses the service-role key only in server-side environment variables.
-- No anon/authenticated table policies are intentionally created.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lamanor-skins', 'lamanor-skins', true, 524288, array['image/png'])
on conflict (id) do update set public = true, file_size_limit = 524288, allowed_mime_types = array['image/png'];

-- Do not add direct INSERT/UPDATE/DELETE Storage policies for anon users.
-- The Vercel service function performs ownership checks before any write.


-- Atomically set exactly one ready, signed skin as active for a verified Minecraft account.
-- Only the Vercel service-role backend may call this function.
create or replace function public.activate_lamanor_skin(p_skin_id uuid, p_owner_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_account_id uuid;
begin
  select s.minecraft_account_id into target_account_id
    from public.skin_profiles s
    join public.minecraft_accounts m on m.id = s.minecraft_account_id
   where s.id = p_skin_id
     and s.owner_id = p_owner_id
     and m.owner_id = p_owner_id
     and s.status = 'ready'
     and s.texture_value is not null
     and s.texture_signature is not null
   for update of s;

  if target_account_id is null then
    raise exception 'Skin does not exist, is not owned by this account, or is not ready and signed';
  end if;

  -- Serialize active-skin switches for one Minecraft account. This prevents
  -- two concurrent selection requests from racing over the one-active index.
  perform 1 from public.minecraft_accounts where id = target_account_id and owner_id = p_owner_id for update;
  if not found then
    raise exception 'Minecraft account no longer exists or is not owned by this Lamanor account';
  end if;

  update public.skin_profiles
     set is_active = false
   where minecraft_account_id = target_account_id
     and is_active = true;

  update public.skin_profiles
     set is_active = true, updated_at = now()
   where id = p_skin_id
     and owner_id = p_owner_id;

  return true;
end;
$$;

revoke all on function public.activate_lamanor_skin(uuid, uuid) from public;
revoke all on function public.activate_lamanor_skin(uuid, uuid) from anon;
revoke all on function public.activate_lamanor_skin(uuid, uuid) from authenticated;
grant execute on function public.activate_lamanor_skin(uuid, uuid) to service_role;


-- Atomically bind a verified Minecraft UUID to exactly one Lamanor account.
-- Concurrent attempts from different Lamanor users cannot overwrite ownership.
create or replace function public.link_lamanor_minecraft_account(
  p_owner_id uuid,
  p_minecraft_uuid text,
  p_username text
)
returns table(id uuid, minecraft_uuid text, username text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  linked_row public.minecraft_accounts%rowtype;
begin
  if p_minecraft_uuid !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or p_username !~ '^[A-Za-z0-9_]{3,16}$' then
    raise exception 'Invalid Minecraft profile identity';
  end if;

  insert into public.minecraft_accounts as existing (
    owner_id, minecraft_uuid, username, username_norm, provider, verified_at, updated_at
  ) values (
    p_owner_id, lower(p_minecraft_uuid), p_username, lower(p_username), 'minecraft-java', now(), now()
  )
  on conflict (minecraft_uuid) do update
     set username = excluded.username,
         username_norm = excluded.username_norm,
         verified_at = now(),
         updated_at = now()
   where existing.owner_id = excluded.owner_id
  returning existing.* into linked_row;

  if linked_row.id is null then
    raise exception 'Minecraft UUID is already linked to another Lamanor account';
  end if;

  return query select linked_row.id, linked_row.minecraft_uuid, linked_row.username;
end;
$$;

revoke all on function public.link_lamanor_minecraft_account(uuid, text, text) from public;
revoke all on function public.link_lamanor_minecraft_account(uuid, text, text) from anon;
revoke all on function public.link_lamanor_minecraft_account(uuid, text, text) from authenticated;
grant execute on function public.link_lamanor_minecraft_account(uuid, text, text) to service_role;
