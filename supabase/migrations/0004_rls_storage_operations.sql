-- =============================================================================
-- PROCUVIA AI — Migration 0004: Row Level Security, storage, and atomic
-- business operations (PO transitions, goods receipts)
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Standard org-scoped policies:
--   SELECT: any member of the organization
--   INSERT/UPDATE/DELETE: admin or procurement_manager
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  standard_tables text[] := array[
    'suppliers','supplier_documents','documents','products','comparison_sessions',
    'quotations','quotation_items','comparison_results','purchase_orders',
    'purchase_order_items','goods_receipts','goods_receipt_items','invoices',
    'invoice_items','invoice_discrepancies','budgets','procurement_transactions',
    'supplier_performance','eval_runs','eval_results'
  ];
begin
  foreach t in array standard_tables loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select using (public.is_org_member(organization_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert with check (public.can_write(organization_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update using (public.can_write(organization_id)) with check (public.can_write(organization_id))', t || '_update', t);
    execute format('create policy %I on public.%I for delete using (public.can_write(organization_id))', t || '_delete', t);
  end loop;
end $$;

-- Append-only histories
alter table public.quotation_approvals enable row level security;
create policy quotation_approvals_select on public.quotation_approvals for select
  using (public.is_org_member(organization_id));
create policy quotation_approvals_insert on public.quotation_approvals for insert
  with check (public.can_write(organization_id) and actor_id = auth.uid());

alter table public.purchase_order_events enable row level security;
create policy po_events_select on public.purchase_order_events for select
  using (public.is_org_member(organization_id));
create policy po_events_insert on public.purchase_order_events for insert
  with check (public.can_write(organization_id) and actor_id = auth.uid());

-- AI executions: any member may run read-only AI (e.g. Copilot) so any member may log
alter table public.ai_executions enable row level security;
create policy ai_exec_select on public.ai_executions for select
  using (public.is_org_member(organization_id));
create policy ai_exec_insert on public.ai_executions for insert
  with check (public.is_org_member(organization_id) and created_by = auth.uid());
create policy ai_exec_update on public.ai_executions for update
  using (public.is_org_member(organization_id) and created_by = auth.uid())
  with check (public.is_org_member(organization_id));

alter table public.ai_execution_steps enable row level security;
create policy ai_steps_select on public.ai_execution_steps for select
  using (public.is_org_member(organization_id));
create policy ai_steps_insert on public.ai_execution_steps for insert
  with check (public.is_org_member(organization_id) and exists (
    select 1 from public.ai_executions e where e.id = execution_id and e.created_by = auth.uid()));

-- Copilot conversations are private to their author within the org
alter table public.ai_conversations enable row level security;
create policy ai_conv_all on public.ai_conversations for all
  using (user_id = auth.uid() and public.is_org_member(organization_id))
  with check (user_id = auth.uid() and public.is_org_member(organization_id));

alter table public.ai_messages enable row level security;
create policy ai_messages_all on public.ai_messages for all
  using (exists (select 1 from public.ai_conversations c where c.id = conversation_id and c.user_id = auth.uid())
         and public.is_org_member(organization_id))
  with check (exists (select 1 from public.ai_conversations c where c.id = conversation_id and c.user_id = auth.uid())
         and public.is_org_member(organization_id));

-- Notifications
alter table public.notifications enable row level security;
create policy notifications_select on public.notifications for select
  using (public.is_org_member(organization_id) and (user_id is null or user_id = auth.uid()));
create policy notifications_insert on public.notifications for insert
  with check (public.is_org_member(organization_id));
create policy notifications_update on public.notifications for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table public.notification_reads enable row level security;
create policy notification_reads_all on public.notification_reads for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Audit log: append-only, readable by admins and procurement managers
alter table public.audit_logs enable row level security;
create policy audit_select on public.audit_logs for select
  using (public.can_write(organization_id));
create policy audit_insert on public.audit_logs for insert
  with check (public.is_org_member(organization_id) and actor_id = auth.uid());

alter table public.rate_limits enable row level security; -- accessed only via check_rate_limit()

-- ---------------------------------------------------------------------------
-- Storage: private "documents" bucket, path = <organization_id>/<...>
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 20971520, array[
  'application/pdf','text/csv','application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'image/png','image/jpeg','image/webp'
])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists documents_read on storage.objects;
drop policy if exists documents_insert on storage.objects;
drop policy if exists documents_delete on storage.objects;

create policy documents_read on storage.objects for select to authenticated
  using (bucket_id = 'documents' and public.is_org_member(((storage.foldername(name))[1])::uuid));
create policy documents_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and public.can_write(((storage.foldername(name))[1])::uuid));
create policy documents_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and public.can_write(((storage.foldername(name))[1])::uuid));

-- ---------------------------------------------------------------------------
-- Atomic operation: purchase order status transitions (+ spend ledger)
-- Runs as the caller (SECURITY INVOKER) so RLS still applies.
-- ---------------------------------------------------------------------------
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

  -- Spend ledger: committed spend recorded when the order is placed
  if p_to = 'ordered' then
    delete from public.procurement_transactions where purchase_order_id = p_po;
    insert into public.procurement_transactions
      (organization_id, supplier_id, purchase_order_id, product_id, product_name, category, project,
       quantity, unit, unit_price, net_amount, tax_amount, total_amount, transaction_date, source, is_demo)
    select v_po.organization_id, v_po.supplier_id, p_po, i.product_id, i.product_name, v_po.category, v_po.project,
           i.quantity, i.unit, i.unit_price, i.line_subtotal, i.tax_amount, i.line_total,
           coalesce(v_po.order_date, current_date), 'po', v_po.is_demo
    from public.purchase_order_items i where i.purchase_order_id = p_po;
    if coalesce(v_po.delivery_charges, 0) + coalesce(v_po.other_charges, 0) > 0 then
      insert into public.procurement_transactions
        (organization_id, supplier_id, purchase_order_id, product_name, category, project,
         quantity, unit_price, net_amount, tax_amount, total_amount, transaction_date, source, is_demo)
      values (v_po.organization_id, v_po.supplier_id, p_po, 'Delivery & other charges', v_po.category, v_po.project,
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
grant execute on function public.transition_purchase_order(uuid, public.po_status, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Atomic operation: record a goods receipt and update PO quantities/status
-- p_items: [{"purchase_order_item_id": uuid, "quantity_received": n,
--            "quantity_damaged": n, "quantity_rejected": n, "notes": text}]
-- ---------------------------------------------------------------------------
create or replace function public.record_goods_receipt(
  p_po uuid,
  p_receipt_date date,
  p_items jsonb,
  p_notes text default null,
  p_delivery_note_ref text default null,
  p_document_id uuid default null,
  p_is_demo boolean default false
) returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_po public.purchase_orders;
  v_grn uuid;
  v_number text;
  v_item jsonb;
  v_poi public.purchase_order_items;
  v_recv numeric; v_dmg numeric; v_rej numeric;
  v_any boolean := false;
  v_all_received boolean;
begin
  select * into v_po from public.purchase_orders where id = p_po for update;
  if not found then raise exception 'Purchase order not found'; end if;
  if not public.can_write(v_po.organization_id) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if v_po.status not in ('ordered','partially_received') then
    raise exception 'Goods can only be received against ordered purchase orders (current status: %)', v_po.status;
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'At least one received line is required';
  end if;
  if p_receipt_date is null or p_receipt_date > current_date + 1 then
    raise exception 'Receipt date cannot be in the future';
  end if;

  v_number := public.next_document_number(v_po.organization_id, 'GRN');

  insert into public.goods_receipts (organization_id, grn_number, purchase_order_id, supplier_id, receipt_date,
    delivery_note_ref, notes, document_id, is_demo, created_by)
  values (v_po.organization_id, v_number, p_po, v_po.supplier_id, p_receipt_date,
    p_delivery_note_ref, p_notes, p_document_id, p_is_demo, auth.uid())
  returning id into v_grn;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_recv := coalesce((v_item->>'quantity_received')::numeric, 0);
    v_dmg  := coalesce((v_item->>'quantity_damaged')::numeric, 0);
    v_rej  := coalesce((v_item->>'quantity_rejected')::numeric, 0);
    if v_recv = 0 then continue; end if;
    if v_recv < 0 or v_dmg < 0 or v_rej < 0 then raise exception 'Quantities cannot be negative'; end if;
    if v_dmg + v_rej > v_recv then raise exception 'Damaged + rejected cannot exceed received quantity'; end if;

    select * into v_poi from public.purchase_order_items
      where id = (v_item->>'purchase_order_item_id')::uuid and purchase_order_id = p_po for update;
    if not found then raise exception 'Line item does not belong to this purchase order'; end if;
    if v_poi.received_qty + v_recv > v_poi.quantity then
      raise exception 'Received quantity for "%" exceeds remaining ordered quantity (% remaining)',
        v_poi.product_name, v_poi.quantity - v_poi.received_qty;
    end if;

    insert into public.goods_receipt_items (organization_id, goods_receipt_id, purchase_order_item_id,
      quantity_received, quantity_damaged, quantity_rejected, notes)
    values (v_po.organization_id, v_grn, v_poi.id, v_recv, v_dmg, v_rej, v_item->>'notes');

    update public.purchase_order_items set
      received_qty = received_qty + v_recv,
      damaged_qty  = damaged_qty + v_dmg,
      rejected_qty = rejected_qty + v_rej,
      accepted_qty = accepted_qty + (v_recv - v_dmg - v_rej)
    where id = v_poi.id;
    v_any := true;
  end loop;

  if not v_any then raise exception 'At least one line must have a received quantity greater than zero'; end if;

  select bool_and(received_qty >= quantity) into v_all_received
    from public.purchase_order_items where purchase_order_id = p_po;

  update public.purchase_orders
    set status = case when v_all_received then 'received'::public.po_status else 'partially_received'::public.po_status end
    where id = p_po;

  insert into public.purchase_order_events (organization_id, purchase_order_id, from_status, to_status, comment, actor_id)
  values (v_po.organization_id, p_po, v_po.status,
    case when v_all_received then 'received'::public.po_status else 'partially_received'::public.po_status end,
    'Goods receipt ' || v_number, auth.uid());

  return v_grn;
end $$;
grant execute on function public.record_goods_receipt(uuid, date, jsonb, text, text, uuid, boolean) to authenticated;
