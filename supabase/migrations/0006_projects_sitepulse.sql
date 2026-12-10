-- =============================================================================
-- PROCUVIA AI — Migration 0006: Project-Wise Procurement & SitePulse
-- Run in Supabase SQL Editor after 0001–0005.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Projects & Project-Level Membership
-- ---------------------------------------------------------------------------
create table if not exists public.projects (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations(id) on delete cascade,
  name                text not null check (char_length(name) between 2 and 160),
  code                text,
  description         text,
  project_type        text not null default 'civil' check (project_type in ('civil','electrical','infrastructure','commercial','residential','industrial','other')),
  location            text,
  client_name         text,
  project_manager_id  uuid references auth.users(id) on delete set null,
  start_date          date,
  end_date            date,
  approved_budget     numeric(16,2) not null default 0 check (approved_budget >= 0),
  status              text not null default 'active' check (status in ('planning','active','on_hold','completed','cancelled')),
  created_by          uuid references auth.users(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, organization_id),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index if not exists idx_projects_org on public.projects(organization_id, created_at desc);
create trigger trg_projects_updated before update on public.projects
  for each row execute function public.set_updated_at();

create table if not exists public.project_members (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  project_id       uuid not null,
  user_id          uuid not null references auth.users(id) on delete cascade,
  role             text not null default 'site_engineer' check (role in ('project_manager','site_engineer','procurement','viewer')),
  created_at       timestamptz not null default now(),
  unique (project_id, user_id),
  foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete cascade
);
create index if not exists idx_project_members_user on public.project_members(user_id);
create index if not exists idx_project_members_proj on public.project_members(project_id);

-- Project-level access helpers (SECURITY DEFINER to avoid RLS recursion)
create or replace function public.can_access_project(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.projects p
    where p.id = p_project
      and (
        public.is_org_admin(p.organization_id)
        or p.project_manager_id = auth.uid()
        or p.created_by = auth.uid()
        or exists (
          select 1 from public.project_members pm
          where pm.project_id = p.id and pm.user_id = auth.uid()
        )
      )
  );
$$;

create or replace function public.can_write_project(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.projects p
    where p.id = p_project
      and (
        public.is_org_admin(p.organization_id)
        or p.project_manager_id = auth.uid()
        or exists (
          select 1 from public.project_members pm
          where pm.project_id = p.id and pm.user_id = auth.uid()
            and pm.role in ('project_manager','site_engineer','procurement')
        )
      )
  );
$$;

create or replace function public.can_manage_project(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.projects p
    where p.id = p_project
      and (
        public.is_org_admin(p.organization_id)
        or p.project_manager_id = auth.uid()
        or exists (
          select 1 from public.project_members pm
          where pm.project_id = p.id and pm.user_id = auth.uid()
            and pm.role = 'project_manager'
        )
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Project-Specific Procurement Requests
-- ---------------------------------------------------------------------------
create table if not exists public.procurement_requests (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  project_id        uuid not null,
  request_number    text not null,
  title             text not null check (char_length(title) between 2 and 200),
  description       text,
  category          text,
  quantity          numeric(14,3),
  unit              text,
  estimated_budget  numeric(14,2) check (estimated_budget is null or estimated_budget >= 0),
  needed_by         date,
  priority          text not null default 'medium' check (priority in ('low','medium','high','urgent')),
  status            text not null default 'open' check (status in ('open','in_quoting','ordered','fulfilled','cancelled')),
  requested_by      uuid references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (organization_id, request_number),
  foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete cascade
);
create index if not exists idx_proc_req_project on public.procurement_requests(project_id, created_at desc);
create trigger trg_proc_req_updated before update on public.procurement_requests
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Link Existing Procurement Tables to Projects (nullable, non-breaking)
-- ---------------------------------------------------------------------------
alter table public.comparison_sessions add column if not exists project_id uuid;
alter table public.purchase_orders add column if not exists project_id uuid;
alter table public.goods_receipts add column if not exists project_id uuid;
alter table public.invoices add column if not exists project_id uuid;
alter table public.procurement_transactions add column if not exists project_id uuid;
alter table public.budgets add column if not exists project_id uuid;

do $$ begin
  alter table public.comparison_sessions add constraint fk_sessions_project
    foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete set null (project_id);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.purchase_orders add constraint fk_po_project
    foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete set null (project_id);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.goods_receipts add constraint fk_grn_project
    foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete set null (project_id);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.invoices add constraint fk_inv_project
    foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete set null (project_id);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.procurement_transactions add constraint fk_tx_project
    foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete set null (project_id);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.budgets add constraint fk_budgets_project
    foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete set null (project_id);
exception when duplicate_object then null; end $$;

create index if not exists idx_sessions_project on public.comparison_sessions(project_id);
create index if not exists idx_po_project on public.purchase_orders(project_id);
create index if not exists idx_grn_project on public.goods_receipts(project_id);
create index if not exists idx_inv_project on public.invoices(project_id);
create index if not exists idx_tx_project on public.procurement_transactions(project_id);

-- Update transition_purchase_order to propagate project_id into procurement_transactions
create or replace function public.transition_purchase_order(p_po uuid, p_to public.po_status, p_comment text default null)
returns public.purchase_orders language plpgsql security invoker set search_path = public as $$
declare
  v_po public.purchase_orders;
  v_allowed boolean;
  v_has_grn boolean;
  v_from public.po_status;
begin
  select * into v_po from public.purchase_orders where id = p_po for update;
  if not found then raise exception 'Purchase order not found'; end if;
  if not public.can_write(v_po.organization_id) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  v_from := v_po.status;
  v_allowed := case v_po.status
    when 'draft'              then p_to in ('pending_approval','cancelled')
    when 'pending_approval'   then p_to in ('approved','draft','cancelled')
    when 'approved'           then p_to in ('ordered','cancelled')
    when 'ordered'            then p_to in ('cancelled')
    when 'partially_received' then false
    when 'received'           then false
    when 'cancelled'          then false
  end;
  if not v_allowed then
    raise exception 'Invalid status transition from % to %', v_po.status, p_to;
  end if;

  if p_to = 'cancelled' then
    select exists(select 1 from public.goods_receipts where purchase_order_id = p_po and status = 'recorded') into v_has_grn;
    if v_has_grn then raise exception 'Cannot cancel a purchase order with recorded goods receipts'; end if;
    if coalesce(trim(p_comment), '') = '' then raise exception 'A cancellation reason is required'; end if;
  end if;

  if p_to = 'pending_approval' and not exists (select 1 from public.purchase_order_items where purchase_order_id = p_po) then
    raise exception 'A purchase order needs at least one line item';
  end if;

  update public.purchase_orders set
    status = p_to,
    approved_by  = case when p_to = 'approved' then auth.uid() else approved_by end,
    approved_at  = case when p_to = 'approved' then now() else approved_at end,
    ordered_at   = case when p_to = 'ordered' then now() else ordered_at end,
    cancelled_at = case when p_to = 'cancelled' then now() else cancelled_at end,
    cancel_reason = case when p_to = 'cancelled' then p_comment else cancel_reason end
  where id = p_po
  returning * into v_po;

  insert into public.purchase_order_events (organization_id, purchase_order_id, from_status, to_status, comment, actor_id)
  values (v_po.organization_id, p_po, v_from, p_to, p_comment, auth.uid());

  if p_to = 'ordered' then
    delete from public.procurement_transactions where purchase_order_id = p_po;
    insert into public.procurement_transactions
      (organization_id, supplier_id, purchase_order_id, product_id, product_name, category, project, project_id,
       quantity, unit, unit_price, net_amount, tax_amount, total_amount, transaction_date, source, is_demo)
    select v_po.organization_id, v_po.supplier_id, p_po, i.product_id, i.product_name, v_po.category, v_po.project, v_po.project_id,
           i.quantity, i.unit, i.unit_price, i.line_subtotal, i.tax_amount, i.line_total,
           coalesce(v_po.order_date, current_date), 'po', v_po.is_demo
    from public.purchase_order_items i where i.purchase_order_id = p_po;
    if coalesce(v_po.delivery_charges, 0) + coalesce(v_po.other_charges, 0) > 0 then
      insert into public.procurement_transactions
        (organization_id, supplier_id, purchase_order_id, product_name, category, project, project_id,
         quantity, unit_price, net_amount, tax_amount, total_amount, transaction_date, source, is_demo)
      values (v_po.organization_id, v_po.supplier_id, p_po, 'Delivery & other charges', v_po.category, v_po.project, v_po.project_id,
         1, coalesce(v_po.delivery_charges,0) + coalesce(v_po.other_charges,0),
         coalesce(v_po.delivery_charges,0) + coalesce(v_po.other_charges,0), 0,
         coalesce(v_po.delivery_charges,0) + coalesce(v_po.other_charges,0),
         coalesce(v_po.order_date, current_date), 'po', v_po.is_demo);
    end if;
  elsif p_to = 'cancelled' then
    delete from public.procurement_transactions where purchase_order_id = p_po;
  end if;

  return v_po;
end $$;

-- ---------------------------------------------------------------------------
-- 4. SitePulse: Site Photos & Daily Site Progress Reports
-- ---------------------------------------------------------------------------
create table if not exists public.site_photos (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations(id) on delete cascade,
  project_id          uuid not null,
  storage_path        text not null,
  file_name           text not null,
  mime_type           text not null,
  size_bytes          bigint not null check (size_bytes >= 0 and size_bytes <= 15728640),
  caption             text,
  work_category       text not null default 'civil' check (work_category in ('civil','electrical','plumbing','structural','finishing','mechanical','safety','other')),
  activity_milestone  text,
  taken_at            timestamptz not null default now(),
  uploaded_by         uuid references auth.users(id) on delete set null,
  created_at          timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete cascade
);
create index if not exists idx_site_photos_project on public.site_photos(project_id, taken_at desc);

create table if not exists public.daily_site_reports (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations(id) on delete cascade,
  project_id         uuid not null,
  report_date        date not null default current_date,
  submitted_by       uuid references auth.users(id) on delete set null,
  status             text not null default 'draft' check (status in ('draft','submitted','reviewed')),
  work_completed     text not null default '',
  work_in_progress   text not null default '',
  work_planned_next  text not null default '',
  delays_issues      text,
  remarks            text,
  reviewed_by        uuid references auth.users(id) on delete set null,
  reviewed_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete cascade
);
create index if not exists idx_daily_reports_project on public.daily_site_reports(project_id, report_date desc);
create trigger trg_daily_reports_updated before update on public.daily_site_reports
  for each row execute function public.set_updated_at();

create table if not exists public.daily_site_report_photos (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  report_id        uuid not null,
  photo_id         uuid not null,
  created_at       timestamptz not null default now(),
  unique (report_id, photo_id),
  foreign key (report_id, organization_id) references public.daily_site_reports(id, organization_id) on delete cascade,
  foreign key (photo_id, organization_id) references public.site_photos(id, organization_id) on delete cascade
);
create index if not exists idx_report_photos_report on public.daily_site_report_photos(report_id);

create table if not exists public.daily_site_report_comments (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  report_id        uuid not null,
  author_id        uuid references auth.users(id) on delete set null,
  comment          text not null check (char_length(trim(comment)) > 0),
  created_at       timestamptz not null default now(),
  foreign key (report_id, organization_id) references public.daily_site_reports(id, organization_id) on delete cascade
);
create index if not exists idx_report_comments_report on public.daily_site_report_comments(report_id, created_at);

-- ---------------------------------------------------------------------------
-- 5. Row Level Security (Project-Level Isolation)
-- ---------------------------------------------------------------------------
alter table public.projects enable row level security;
create policy projects_select on public.projects for select
  using (
    public.is_org_admin(organization_id)
    or project_manager_id = auth.uid()
    or created_by = auth.uid()
    or exists (
      select 1 from public.project_members pm
      where pm.project_id = projects.id and pm.user_id = auth.uid()
    )
  );
create policy projects_insert on public.projects for insert
  with check (public.can_write(organization_id));
create policy projects_update on public.projects for update
  using (public.can_manage_project(id)) with check (public.can_manage_project(id));
create policy projects_delete on public.projects for delete
  using (public.is_org_admin(organization_id));

alter table public.project_members enable row level security;
create policy project_members_select on public.project_members for select
  using (public.can_access_project(project_id));
create policy project_members_insert on public.project_members for insert
  with check (public.can_manage_project(project_id));
create policy project_members_update on public.project_members for update
  using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
create policy project_members_delete on public.project_members for delete
  using (public.can_manage_project(project_id));

alter table public.procurement_requests enable row level security;
create policy proc_req_select on public.procurement_requests for select
  using (public.can_access_project(project_id));
create policy proc_req_insert on public.procurement_requests for insert
  with check (public.can_write_project(project_id));
create policy proc_req_update on public.procurement_requests for update
  using (public.can_write_project(project_id)) with check (public.can_write_project(project_id));
create policy proc_req_delete on public.procurement_requests for delete
  using (public.can_manage_project(project_id));

alter table public.site_photos enable row level security;
create policy site_photos_select on public.site_photos for select
  using (public.can_access_project(project_id));
create policy site_photos_insert on public.site_photos for insert
  with check (public.can_write_project(project_id));
create policy site_photos_delete on public.site_photos for delete
  using (public.can_manage_project(project_id) or uploaded_by = auth.uid());

alter table public.daily_site_reports enable row level security;
create policy daily_reports_select on public.daily_site_reports for select
  using (public.can_access_project(project_id));
create policy daily_reports_insert on public.daily_site_reports for insert
  with check (public.can_write_project(project_id));
create policy daily_reports_update on public.daily_site_reports for update
  using (public.can_write_project(project_id)) with check (public.can_write_project(project_id));
create policy daily_reports_delete on public.daily_site_reports for delete
  using (public.can_manage_project(project_id) or (submitted_by = auth.uid() and status = 'draft'));

alter table public.daily_site_report_photos enable row level security;
create policy report_photos_select on public.daily_site_report_photos for select
  using (exists (select 1 from public.daily_site_reports r where r.id = report_id and public.can_access_project(r.project_id)));
create policy report_photos_insert on public.daily_site_report_photos for insert
  with check (exists (select 1 from public.daily_site_reports r where r.id = report_id and public.can_write_project(r.project_id)));
create policy report_photos_delete on public.daily_site_report_photos for delete
  using (exists (select 1 from public.daily_site_reports r where r.id = report_id and public.can_write_project(r.project_id)));

alter table public.daily_site_report_comments enable row level security;
create policy report_comments_select on public.daily_site_report_comments for select
  using (exists (select 1 from public.daily_site_reports r where r.id = report_id and public.can_access_project(r.project_id)));
create policy report_comments_insert on public.daily_site_report_comments for insert
  with check (author_id = auth.uid() and exists (select 1 from public.daily_site_reports r where r.id = report_id and public.can_access_project(r.project_id)));

-- ---------------------------------------------------------------------------
-- 6. Storage Bucket for SitePulse Photos: path = <org_id>/<project_id>/<file>
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-photos', 'site-photos', false, 15728640, array[
  'image/jpeg','image/png','image/webp','image/heic','image/heif'
])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists site_photos_obj_read on storage.objects;
drop policy if exists site_photos_obj_insert on storage.objects;
drop policy if exists site_photos_obj_delete on storage.objects;

create policy site_photos_obj_read on storage.objects for select to authenticated
  using (bucket_id = 'site-photos' and public.can_access_project(((storage.foldername(name))[2])::uuid));
create policy site_photos_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'site-photos' and public.can_write_project(((storage.foldername(name))[2])::uuid));
create policy site_photos_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'site-photos' and public.can_manage_project(((storage.foldername(name))[2])::uuid));

-- ---------------------------------------------------------------------------
-- 7. Grants for authenticated role
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
