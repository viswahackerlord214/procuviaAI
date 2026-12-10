-- =============================================================================
-- PROCUVIA AI — Migration 0003: AI execution harness, copilot, evaluations,
-- notifications and audit logs
-- =============================================================================

create table if not exists public.ai_executions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  agent            text not null check (agent in ('document_intelligence','quote_analysis','recommendation','reconciliation','spend_intelligence','supplier_intelligence','copilot','evaluation')),
  task             text not null,
  status           text not null default 'queued' check (status in ('queued','running','succeeded','failed','timeout','cancelled')),
  mode             text not null default 'ai' check (mode in ('ai','deterministic')),
  input_ref        jsonb not null default '{}',
  input_summary    text,
  output           jsonb,
  error            jsonb,
  model            text,
  prompt_version   text,
  attempts         integer not null default 0,
  max_attempts     integer not null default 2 check (max_attempts between 1 and 5),
  timeout_ms       integer not null default 60000,
  tokens_in        integer not null default 0,
  tokens_out       integer not null default 0,
  cost_usd         numeric(12,6) not null default 0,
  duration_ms      integer,
  started_at       timestamptz,
  completed_at     timestamptz,
  created_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  unique (id, organization_id)
);
create index if not exists idx_ai_exec_org on public.ai_executions(organization_id, created_at desc);
create index if not exists idx_ai_exec_agent on public.ai_executions(organization_id, agent, status);

create table if not exists public.ai_execution_steps (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  execution_id     uuid not null,
  step_no          integer not null,
  step_type        text not null check (step_type in ('llm_call','tool_call','validation','retry','deterministic','guardrail')),
  name             text not null,
  status           text not null default 'succeeded' check (status in ('running','succeeded','failed','skipped')),
  input            jsonb,
  output           jsonb,
  error            text,
  duration_ms      integer,
  created_at       timestamptz not null default now(),
  foreign key (execution_id, organization_id) references public.ai_executions(id, organization_id) on delete cascade
);
create index if not exists idx_ai_steps_exec on public.ai_execution_steps(execution_id, step_no);

create table if not exists public.ai_conversations (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  user_id          uuid not null references auth.users(id) on delete cascade,
  title            text not null default 'New conversation',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, organization_id)
);
create index if not exists idx_ai_conv_user on public.ai_conversations(organization_id, user_id, updated_at desc);
create trigger trg_ai_conv_updated before update on public.ai_conversations
  for each row execute function public.set_updated_at();

create table if not exists public.ai_messages (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  conversation_id  uuid not null,
  role             text not null check (role in ('user','assistant','tool','system')),
  content          text not null default '',
  tool_calls       jsonb,
  data_refs        jsonb not null default '[]',
  pending_action   jsonb,
  action_status    text check (action_status in ('pending','confirmed','cancelled','executed','failed')),
  execution_id     uuid,
  created_at       timestamptz not null default now(),
  foreign key (conversation_id, organization_id) references public.ai_conversations(id, organization_id) on delete cascade
);
create index if not exists idx_ai_messages_conv on public.ai_messages(conversation_id, created_at);

-- Evaluation runs (datasets with manually verified expected answers live in
-- the repository under src/evals/datasets; results are measured, never typed in).
create table if not exists public.eval_runs (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  name             text not null,
  suite            text not null,
  mode             text not null check (mode in ('ai','deterministic')),
  model            text,
  prompt_version   text,
  status           text not null default 'running' check (status in ('running','completed','failed')),
  metrics          jsonb not null default '{}',
  total_cases      integer not null default 0,
  passed_cases     integer not null default 0,
  total_cost_usd   numeric(12,6) not null default 0,
  avg_duration_ms  integer,
  started_at       timestamptz not null default now(),
  completed_at     timestamptz,
  created_by       uuid references auth.users(id) on delete set null,
  unique (id, organization_id)
);
create index if not exists idx_eval_runs_org on public.eval_runs(organization_id, started_at desc);

create table if not exists public.eval_results (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  run_id           uuid not null,
  case_id          text not null,
  task             text not null,
  expected         jsonb,
  actual           jsonb,
  scores           jsonb not null default '{}',
  passed           boolean not null default false,
  duration_ms      integer,
  cost_usd         numeric(12,6) not null default 0,
  error            text,
  created_at       timestamptz not null default now(),
  foreign key (run_id, organization_id) references public.eval_runs(id, organization_id) on delete cascade
);
create index if not exists idx_eval_results_run on public.eval_results(run_id);

create table if not exists public.notifications (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  user_id          uuid references auth.users(id) on delete cascade, -- null = all members
  type             text not null,
  severity         text not null default 'info' check (severity in ('info','success','warning','critical')),
  title            text not null,
  body             text,
  link             text,
  read_at          timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists idx_notifications_org on public.notifications(organization_id, created_at desc);

-- Per-user read state for broadcast notifications
create table if not exists public.notification_reads (
  notification_id  uuid not null references public.notifications(id) on delete cascade,
  user_id          uuid not null references auth.users(id) on delete cascade,
  read_at          timestamptz not null default now(),
  primary key (notification_id, user_id)
);

create table if not exists public.audit_logs (
  id               bigserial primary key,
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  actor_id         uuid references auth.users(id) on delete set null,
  action           text not null,
  entity_type      text not null,
  entity_id        text,
  details          jsonb not null default '{}',
  created_at       timestamptz not null default now()
);
create index if not exists idx_audit_org on public.audit_logs(organization_id, created_at desc);

-- Simple fixed-window rate limiter used by AI endpoints
create table if not exists public.rate_limits (
  user_id       uuid not null references auth.users(id) on delete cascade,
  bucket        text not null,
  window_start  timestamptz not null,
  count         integer not null default 0,
  primary key (user_id, bucket, window_start)
);

create or replace function public.check_rate_limit(p_bucket text, p_limit integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_count integer;
begin
  if auth.uid() is null then return false; end if;
  insert into public.rate_limits (user_id, bucket, window_start, count)
  values (auth.uid(), p_bucket, v_window, 1)
  on conflict (user_id, bucket, window_start) do update set count = public.rate_limits.count + 1
  returning count into v_count;
  delete from public.rate_limits where user_id = auth.uid() and window_start < now() - interval '1 day';
  return v_count <= p_limit;
end $$;
grant execute on function public.check_rate_limit(text, integer, integer) to authenticated;
