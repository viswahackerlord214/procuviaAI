-- =============================================================================
-- PROCUVIA AI — Migration 0005: Explicit table, sequence, and function grants
-- for the Supabase `authenticated` role (RLS policies enforce row-level access)
-- =============================================================================

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
