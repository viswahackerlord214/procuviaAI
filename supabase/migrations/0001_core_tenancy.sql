-- =============================================================================
-- PROCUVIA AI — Migration 0001: Core tenancy, profiles, organizations, members
-- Run in the Supabase SQL editor in numeric order (0001 → 0005).
-- =============================================================================

-- gen_random_uuid() is built into PostgreSQL 13+; no extension required.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.app_role as enum ('admin', 'procurement_manager', 'viewer');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Generic updated_at trigger
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text,
  full_name   text,
  job_title   text,
  avatar_url  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Organizations
-- ---------------------------------------------------------------------------
create table if not exists public.organizations (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (char_length(name) between 2 and 120),
  slug              text not null unique,
  industry          text,
  country           text default 'India',
  currency          text not null default 'INR' check (char_length(currency) = 3),
  default_tax_rate  numeric(5,2) not null default 18 check (default_tax_rate >= 0 and default_tax_rate <= 100),
  address           text,
  tax_id            text,
  is_demo           boolean not null default false,
  created_by        uuid references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create trigger trg_organizations_updated before update on public.organizations
  for each row execute function public.set_updated_at();

create table if not exists public.organization_members (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  user_id          uuid not null references auth.users(id) on delete cascade,
  role             public.app_role not null default 'viewer',
  created_at       timestamptz not null default now(),
  unique (organization_id, user_id)
);
create index if not exists idx_org_members_user on public.organization_members(user_id);

create table if not exists public.organization_invitations (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  email            text not null,
  role             public.app_role not null default 'viewer',
  invited_by       uuid references auth.users(id) on delete set null,
  accepted_at      timestamptz,
  created_at       timestamptz not null default now(),
  unique (organization_id, email)
);
create index if not exists idx_org_invites_email on public.organization_invitations(lower(email));

-- ---------------------------------------------------------------------------
-- Authorization helpers (SECURITY DEFINER to avoid RLS recursion)
-- ---------------------------------------------------------------------------
create or replace function public.is_org_member(org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = org and m.user_id = auth.uid()
  );
$$;

create or replace function public.has_org_role(org uuid, roles public.app_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = org and m.user_id = auth.uid() and m.role = any(roles)
  );
$$;

-- Writers = admin + procurement_manager
create or replace function public.can_write(org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_org_role(org, array['admin','procurement_manager']::public.app_role[]);
$$;

create or replace function public.is_org_admin(org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_org_role(org, array['admin']::public.app_role[]);
$$;

create or replace function public.shares_org_with(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members a
    join public.organization_members b on a.organization_id = b.organization_id
    where a.user_id = auth.uid() and b.user_id = other
  );
$$;

-- ---------------------------------------------------------------------------
-- Organization creation RPC (creator becomes admin atomically)
-- ---------------------------------------------------------------------------
create or replace function public.create_organization(
  p_name text,
  p_industry text default null,
  p_country text default 'India',
  p_currency text default 'INR',
  p_is_demo boolean default false
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_slug text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_name is null or char_length(trim(p_name)) < 2 then
    raise exception 'Organization name must be at least 2 characters';
  end if;
  -- Guard against abuse: max 10 organizations created per user
  if (select count(*) from public.organizations where created_by = auth.uid()) >= 10 then
    raise exception 'Organization limit reached';
  end if;

  v_slug := regexp_replace(lower(trim(p_name)), '[^a-z0-9]+', '-', 'g')
            || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

  insert into public.organizations (name, slug, industry, country, currency, is_demo, created_by)
  values (trim(p_name), v_slug, p_industry, coalesce(p_country, 'India'), upper(coalesce(p_currency, 'INR')), coalesce(p_is_demo, false), auth.uid())
  returning id into v_org;

  insert into public.organization_members (organization_id, user_id, role)
  values (v_org, auth.uid(), 'admin');

  return v_org;
end $$;

-- Accept pending invitations matching the caller's email
create or replace function public.accept_pending_invitations()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_count integer := 0;
  r record;
begin
  if auth.uid() is null then return 0; end if;
  select email into v_email from auth.users where id = auth.uid();
  for r in
    select * from public.organization_invitations
    where lower(email) = lower(v_email) and accepted_at is null
  loop
    insert into public.organization_members (organization_id, user_id, role)
    values (r.organization_id, auth.uid(), r.role)
    on conflict (organization_id, user_id) do nothing;
    update public.organization_invitations set accepted_at = now() where id = r.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- Prevent removing / demoting the last admin of an organization
create or replace function public.protect_last_admin()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_admins integer;
begin
  if (tg_op = 'DELETE' and old.role = 'admin') or (tg_op = 'UPDATE' and old.role = 'admin' and new.role <> 'admin') then
    -- Allow cascade deletes when the whole organization is being deleted
    if not exists (select 1 from public.organizations where id = old.organization_id) then
      return coalesce(new, old);
    end if;
    select count(*) into v_admins from public.organization_members
      where organization_id = old.organization_id and role = 'admin' and id <> old.id;
    if v_admins = 0 then
      raise exception 'An organization must have at least one admin';
    end if;
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists trg_protect_last_admin on public.organization_members;
create trigger trg_protect_last_admin before update or delete on public.organization_members
  for each row execute function public.protect_last_admin();

-- ---------------------------------------------------------------------------
-- Document numbering (PO-2026-0001 etc.), per organization
-- ---------------------------------------------------------------------------
create table if not exists public.org_counters (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  key             text not null,
  value           integer not null default 0,
  primary key (organization_id, key)
);

create or replace function public.next_document_number(p_org uuid, p_prefix text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_year text := to_char(now(), 'YYYY');
  v_key  text := p_prefix || '-' || v_year;
  v_val  integer;
begin
  if not public.can_write(p_org) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  insert into public.org_counters (organization_id, key, value) values (p_org, v_key, 1)
  on conflict (organization_id, key) do update set value = public.org_counters.value + 1
  returning value into v_val;
  return v_key || '-' || lpad(v_val::text, 4, '0');
end $$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.organization_invitations enable row level security;
alter table public.org_counters enable row level security;

create policy profiles_select on public.profiles for select
  using (id = auth.uid() or public.shares_org_with(id));
create policy profiles_update on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_insert on public.profiles for insert
  with check (id = auth.uid());

create policy orgs_select on public.organizations for select
  using (public.is_org_member(id));
create policy orgs_update on public.organizations for update
  using (public.is_org_admin(id)) with check (public.is_org_admin(id));
create policy orgs_delete on public.organizations for delete
  using (public.is_org_admin(id));
-- INSERT only via create_organization() RPC (no insert policy).

create policy members_select on public.organization_members for select
  using (public.is_org_member(organization_id));
create policy members_insert on public.organization_members for insert
  with check (public.is_org_admin(organization_id));
create policy members_update on public.organization_members for update
  using (public.is_org_admin(organization_id)) with check (public.is_org_admin(organization_id));
create policy members_delete on public.organization_members for delete
  using (public.is_org_admin(organization_id) or user_id = auth.uid());

create policy invites_select on public.organization_invitations for select
  using (public.is_org_member(organization_id));
create policy invites_write on public.organization_invitations for all
  using (public.is_org_admin(organization_id)) with check (public.is_org_admin(organization_id));

create policy counters_select on public.org_counters for select
  using (public.is_org_member(organization_id));

grant execute on function public.create_organization(text, text, text, text, boolean) to authenticated;
grant execute on function public.accept_pending_invitations() to authenticated;
grant execute on function public.next_document_number(uuid, text) to authenticated;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.has_org_role(uuid, public.app_role[]) to authenticated;
grant execute on function public.can_write(uuid) to authenticated;
grant execute on function public.is_org_admin(uuid) to authenticated;
