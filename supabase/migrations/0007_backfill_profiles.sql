-- =============================================================================
-- PROCUVIA AI — Migration 0007: Backfill profiles for existing auth.users
-- Ensures any user created before 0001_core_tenancy.sql has full_name & email
-- =============================================================================

insert into public.profiles (id, email, full_name)
select
  id,
  email,
  coalesce(nullif(trim(raw_user_meta_data->>'full_name'), ''), split_part(email, '@', 1))
from auth.users
on conflict (id) do update set
  email = coalesce(public.profiles.email, excluded.email),
  full_name = coalesce(nullif(trim(public.profiles.full_name), ''), excluded.full_name);
