-- Approved 51-table consolidation. No business table is removed.
SET LOCAL lock_timeout='5s';
DO $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM public.order_items WHERE price_id IS NOT NULL) THEN RAISE EXCEPTION 'Non-null legacy price IDs require archival before removal'; END IF;
 IF has_table_privilege('authenticated','public.profiles','UPDATE') OR has_table_privilege('authenticated','public.profiles','INSERT') THEN RAISE EXCEPTION 'Broad profile grants require review before adding protected classification'; END IF;
 IF md5(pg_get_functiondef('private.audit_record_change()'::regprocedure)) <> 'e0ce341774455926a6882af003de4f97' THEN RAISE EXCEPTION 'Function changed since preflight: private.audit_record_change()'; END IF;
IF md5(pg_get_functiondef('private.validate_financial_totals()'::regprocedure)) <> 'ad98d249a62285bec0064b9f1e6a529a' THEN RAISE EXCEPTION 'Function changed since preflight: private.validate_financial_totals()'; END IF;
IF md5(pg_get_functiondef('private.is_active_staff(uuid,uuid)'::regprocedure)) <> '5b3be7082a658aecf6c2a8033773b0a5' THEN RAISE EXCEPTION 'Function changed since preflight: private.is_active_staff(uuid,uuid)'; END IF;
IF md5(pg_get_functiondef('private.can_access_customer_branch(uuid,uuid,text)'::regprocedure)) <> 'a84da65c0f940a6fc479fd9f2621f8f6' THEN RAISE EXCEPTION 'Function changed since preflight: private.can_access_customer_branch(uuid,uuid,text)'; END IF;
IF md5(pg_get_functiondef('private.validate_record_relationships()'::regprocedure)) <> '5862f98cff3405a16ba1422ce4317001' THEN RAISE EXCEPTION 'Function changed since preflight: private.validate_record_relationships()'; END IF;
IF md5(pg_get_functiondef('private.has_permission(uuid,text,text,text)'::regprocedure)) <> 'c42c6e581d42234f89aa40fa3b64412d' THEN RAISE EXCEPTION 'Function changed since preflight: private.has_permission(uuid,text,text,text)'; END IF;
IF md5(pg_get_functiondef('private.protect_last_access_admin()'::regprocedure)) <> '19e2adfe5e0696845bb224a432047588' THEN RAISE EXCEPTION 'Function changed since preflight: private.protect_last_access_admin()'; END IF;
IF md5(pg_get_functiondef('private.protect_record_delete()'::regprocedure)) <> '7e2c80294d95dce0b4d129e77d00fb3c' THEN RAISE EXCEPTION 'Function changed since preflight: private.protect_record_delete()'; END IF;
IF md5(pg_get_functiondef('private.rpc_permission(uuid,text,text,text)'::regprocedure)) <> 'bd5e71f8809f7a8b37a68b79ae9fe9a7' THEN RAISE EXCEPTION 'Function changed since preflight: private.rpc_permission(uuid,text,text,text)'; END IF;
IF md5(pg_get_functiondef('private.rpc_quote(jsonb,uuid)'::regprocedure)) <> 'ef3def581928dd5a2a1f1a6080886af8' THEN RAISE EXCEPTION 'Function changed since preflight: private.rpc_quote(jsonb,uuid)'; END IF;
IF md5(pg_get_functiondef('private.rpc_allow_due_handover(uuid,text)'::regprocedure)) <> 'bab103538da278f4f6901f5dba426ebb' THEN RAISE EXCEPTION 'Function changed since preflight: private.rpc_allow_due_handover(uuid,text)'; END IF;
IF md5(pg_get_functiondef('private.rpc_authorize(text,jsonb,uuid)'::regprocedure)) <> '179fd761fa5a96fd781883e590dd8a63' THEN RAISE EXCEPTION 'Function changed since preflight: private.rpc_authorize(text,jsonb,uuid)'; END IF;
IF md5(pg_get_functiondef('private.rpc_finance(text,jsonb,uuid,uuid)'::regprocedure)) <> '9a891ef5b970f7c3a17cfa05f2c10d7f' THEN RAISE EXCEPTION 'Function changed since preflight: private.rpc_finance(text,jsonb,uuid,uuid)'; END IF;
IF md5(pg_get_functiondef('private.rpc_staff(text,jsonb,uuid,uuid)'::regprocedure)) <> 'ff48a5ab4dd4c8c4f54c0e6c8c34a49a' THEN RAISE EXCEPTION 'Function changed since preflight: private.rpc_staff(text,jsonb,uuid,uuid)'; END IF;
IF md5(pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure)) <> '1f9eb924f46446417a3cd6707d78aa55' THEN RAISE EXCEPTION 'Function changed since preflight: private.rpc_orders(text,jsonb,uuid,uuid)'; END IF;
IF md5(pg_get_functiondef('private.rpc_admin(text,jsonb,uuid,uuid)'::regprocedure)) <> '37f1d0e47d71d1a22f7861da379a6aca' THEN RAISE EXCEPTION 'Function changed since preflight: private.rpc_admin(text,jsonb,uuid,uuid)'; END IF;
IF md5(pg_get_functiondef('private.rpc_lock_customer(uuid,uuid)'::regprocedure)) <> '015050603a774576ea677183106b5563' THEN RAISE EXCEPTION 'Function changed since preflight: private.rpc_lock_customer(uuid,uuid)'; END IF;
IF md5(pg_get_functiondef('private.edge_backend_operation(text,jsonb)'::regprocedure)) <> 'be9fefac72c5d73fcf58dbda5f9fbc68' THEN RAISE EXCEPTION 'Function changed since preflight: private.edge_backend_operation(text,jsonb)'; END IF;
IF md5(pg_get_functiondef('admin_session()'::regprocedure)) <> '666329e3ed1aa3f2ef312c730c195fb2' THEN RAISE EXCEPTION 'Function changed since preflight: admin_session()'; END IF;
END $guard$;
ALTER TABLE public.access_roles RENAME TO roles;
ALTER TABLE public.access_role_permissions RENAME TO role_permissions;
ALTER TABLE public.staff_memberships RENAME TO role_assignments;
ALTER TABLE public.staff_employment_terms RENAME TO staff_terms;
ALTER TABLE public.customer_branch_accounts RENAME TO customer_branches;
ALTER TABLE public.work_tasks RENAME TO tasks;
ALTER TABLE public.franchise_royalty_statements RENAME TO royalty_statements;
ALTER TABLE public.franchise_royalty_receipts RENAME TO royalty_receipts;
ALTER TABLE public.order_items RENAME COLUMN catalog_item_id TO service_id;
ALTER TABLE public.order_items RENAME COLUMN catalog_code_snapshot TO service_code_snapshot;
ALTER TABLE public.coupon_scopes RENAME COLUMN catalog_item_id TO service_id;
ALTER TABLE public.order_items DROP COLUMN price_id RESTRICT;
ALTER TABLE public.profiles ADD COLUMN user_type text NOT NULL DEFAULT 'customer' CHECK(user_type IN ('customer','staff','super_admin'));
REVOKE INSERT(user_type), UPDATE(user_type) ON public.profiles FROM anon, authenticated;
CREATE OR REPLACE FUNCTION private.audit_record_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE old_row jsonb; new_row jsonb; safe_old jsonb; safe_new jsonb; changed text[]; row_data jsonb;
BEGIN
  old_row=CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  new_row=CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) ELSE '{}'::jsonb END;
  row_data=CASE WHEN TG_OP='DELETE' THEN old_row ELSE new_row END;
  SELECT coalesce(array_agg(k ORDER BY k),'{}'::text[]) INTO changed
    FROM (SELECT jsonb_object_keys(old_row||new_row) k) s WHERE old_row->k IS DISTINCT FROM new_row->k;
  SELECT coalesce(jsonb_object_agg(k,v),'{}'::jsonb) INTO safe_old FROM jsonb_each(old_row) e(k,v)
    WHERE k=ANY(ARRAY['id','status','processing_status','pricing_status','branch_id','role_id','profile_id','staff_id','customer_id','order_id','amount_paise','quantity_delta','balance_type','entry_type','is_active','user_type','is_system_protected','module','action','workspace','version','assignment_version']);
  SELECT coalesce(jsonb_object_agg(k,v),'{}'::jsonb) INTO safe_new FROM jsonb_each(new_row) e(k,v)
    WHERE k=ANY(ARRAY['id','status','processing_status','pricing_status','branch_id','role_id','profile_id','staff_id','customer_id','order_id','amount_paise','quantity_delta','balance_type','entry_type','is_active','user_type','is_system_protected','module','action','workspace','version','assignment_version']);
  INSERT INTO private.audit_events(actor_id,action,entity_type,entity_id,branch_id,changed_fields,module,before_snapshot,after_snapshot)
    VALUES(private.current_profile_id(),lower(TG_OP),TG_TABLE_NAME,(row_data->>'id')::uuid,
      (row_data->>'branch_id')::uuid,changed,TG_TABLE_NAME,safe_old,safe_new);
  RETURN NULL;
END $function$;
CREATE OR REPLACE FUNCTION private.validate_financial_totals()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE total numeric; limit_amount numeric; source_row record; pay public.payments%ROWTYPE;
BEGIN
  IF TG_TABLE_NAME='customer_balance_entries' THEN
    PERFORM 1 FROM public.profiles WHERE id=NEW.customer_id FOR UPDATE;
    SELECT coalesce(sum(e.amount_paise),0) INTO total FROM public.customer_balance_entries e
      WHERE e.customer_id=NEW.customer_id AND e.branch_id=NEW.branch_id AND e.balance_type=NEW.balance_type AND e.currency=NEW.currency;
    IF total<0 THEN RAISE EXCEPTION 'Balance cannot be overdrawn' USING ERRCODE='23514'; END IF;
    IF NEW.source_entry_id IS NOT NULL THEN
      SELECT * INTO source_row FROM public.customer_balance_entries WHERE id=NEW.source_entry_id;
      SELECT -coalesce(sum(amount_paise),0) INTO total FROM public.customer_balance_entries WHERE source_entry_id=NEW.source_entry_id;
      IF total>source_row.amount_paise OR (NEW.entry_type<>'expiry' AND source_row.expires_at<=NEW.created_at) THEN
        RAISE EXCEPTION 'Credit source is exhausted or expired' USING ERRCODE='23514';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME='orders' THEN
    PERFORM 1 FROM public.profiles WHERE id=NEW.customer_id FOR UPDATE;
    SELECT coalesce(sum(e.amount_paise),0) INTO limit_amount FROM public.customer_balance_entries e
      WHERE e.customer_id=NEW.customer_id AND e.branch_id=NEW.branch_id AND e.balance_type='wallet' AND e.currency=NEW.currency;
    SELECT coalesce(sum(o.wallet_reserved_paise),0) INTO total FROM public.orders o
      WHERE o.customer_id=NEW.customer_id AND o.branch_id=NEW.branch_id AND o.currency=NEW.currency AND o.wallet_reserved_until>now();
    IF total>limit_amount THEN RAISE EXCEPTION 'Wallet reservations exceed balance' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='payments' AND to_jsonb(NEW)->>'original_payment_id' IS NOT NULL THEN
    SELECT * INTO pay FROM public.payments WHERE id=NEW.original_payment_id FOR UPDATE;
    SELECT coalesce(sum(p.amount_paise),0) INTO total FROM public.payments p WHERE p.original_payment_id=pay.id AND p.status IN ('pending','succeeded');
    IF total>pay.amount_paise THEN RAISE EXCEPTION 'Refunds exceed original payment' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='payment_allocations' THEN
    SELECT * INTO pay FROM public.payments WHERE id=NEW.payment_id FOR UPDATE;
    IF pay.status<>'succeeded' OR NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=NEW.order_id AND o.customer_id=pay.customer_id AND o.branch_id=pay.branch_id AND o.currency=pay.currency) THEN
      RAISE EXCEPTION 'Allocation requires successful payment and matching order account' USING ERRCODE='23514';
    END IF;
    IF NEW.allocation_type='payment' AND pay.purpose<>'order' THEN
      RAISE EXCEPTION 'Only order payments fund order allocations' USING ERRCODE='23514';
    END IF;
    SELECT coalesce(sum(a.amount_paise),0) INTO total FROM public.payment_allocations a WHERE a.payment_id=pay.id;
    IF total>pay.amount_paise THEN RAISE EXCEPTION 'Allocations exceed payment amount' USING ERRCODE='23514'; END IF;
    IF NEW.reverses_allocation_id IS NOT NULL THEN
      SELECT * INTO source_row FROM public.payment_allocations WHERE id=NEW.reverses_allocation_id FOR UPDATE;
      IF source_row.allocation_type<>'payment' OR source_row.order_id<>NEW.order_id OR pay.original_payment_id IS DISTINCT FROM source_row.payment_id THEN
        RAISE EXCEPTION 'Reversal must link refund to its original allocation' USING ERRCODE='23514';
      END IF;
      SELECT coalesce(sum(amount_paise),0) INTO total FROM public.payment_allocations WHERE reverses_allocation_id=source_row.id;
      IF total>source_row.amount_paise THEN RAISE EXCEPTION 'Allocation reversals exceed original amount' USING ERRCODE='23514'; END IF;
    END IF;
  ELSIF TG_TABLE_NAME='inventory_movements' THEN
    SELECT * INTO source_row FROM public.inventory_items WHERE id=NEW.inventory_item_id FOR UPDATE;
    SELECT coalesce(sum(quantity_delta),0) INTO total FROM public.inventory_movements WHERE inventory_item_id=NEW.inventory_item_id;
    IF total<0 OR (source_row.unit='piece' AND NEW.quantity_delta<>trunc(NEW.quantity_delta)) THEN
      RAISE EXCEPTION 'Stock cannot be negative; piece quantities must be whole' USING ERRCODE='23514';
    END IF;
    IF NEW.movement_type='reversal' AND NOT EXISTS(SELECT 1 FROM public.inventory_movements x WHERE x.id=NEW.reverses_movement_id AND x.inventory_item_id=NEW.inventory_item_id AND x.quantity_delta=-NEW.quantity_delta) THEN
      RAISE EXCEPTION 'Stock reversal must offset its original movement' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='royalty_receipts' THEN
    SELECT * INTO source_row FROM public.royalty_statements WHERE id=NEW.statement_id FOR UPDATE;
    SELECT coalesce(sum(CASE WHEN reverses_receipt_id IS NULL THEN amount_paise ELSE -amount_paise END),0) INTO total FROM public.royalty_receipts WHERE statement_id=NEW.statement_id;
    IF source_row.status<>'issued' OR total<0 OR total>source_row.amount_due_paise THEN
      RAISE EXCEPTION 'Royalty receipt exceeds outstanding assessment' USING ERRCODE='23514';
    END IF;
    IF NEW.reverses_receipt_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.royalty_receipts x WHERE x.id=NEW.reverses_receipt_id AND x.statement_id=NEW.statement_id AND x.reverses_receipt_id IS NULL AND x.amount_paise=NEW.amount_paise) THEN
      RAISE EXCEPTION 'Royalty reversal must offset its original receipt' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='salary_advance_repayments' THEN
    SELECT * INTO source_row FROM public.salary_advances WHERE id=NEW.advance_id FOR UPDATE;
    SELECT coalesce(sum(CASE WHEN reverses_repayment_id IS NULL THEN amount_paise ELSE -amount_paise END),0) INTO total FROM public.salary_advance_repayments WHERE advance_id=NEW.advance_id;
    IF source_row.status NOT IN ('disbursed','settled') OR total<0 OR total>source_row.approved_amount_paise THEN
      RAISE EXCEPTION 'Repayment requires a disbursed advance and cannot exceed its balance' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='expenses' AND to_jsonb(NEW)->>'salary_statement_id' IS NOT NULL THEN
    IF NOT EXISTS(SELECT 1 FROM public.salary_statements s WHERE s.id=NEW.salary_statement_id AND s.branch_id=NEW.branch_id AND s.status='paid' AND s.net_pay_paise=NEW.amount_paise) THEN
      RAISE EXCEPTION 'Salary expense must match its paid statement' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='salary_statements' THEN
    SELECT coalesce(sum(CASE WHEN r.reverses_repayment_id IS NULL THEN r.amount_paise ELSE -r.amount_paise END),0) INTO total
      FROM public.salary_advance_repayments r WHERE r.salary_statement_id=NEW.id;
    IF NEW.status IN ('published','paid') AND total<>NEW.advance_deduction_paise THEN
      RAISE EXCEPTION 'Payroll advance deduction must match linked repayments' USING ERRCODE='23514';
    END IF;
    IF NEW.status='paid' AND NOT EXISTS(SELECT 1 FROM public.expenses e WHERE e.salary_statement_id=NEW.id AND e.status='paid' AND e.branch_id=NEW.branch_id AND e.amount_paise=NEW.net_pay_paise) THEN
      RAISE EXCEPTION 'Paid salary requires its unique matching paid expense' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='referrals' AND to_jsonb(NEW)->>'status'='rewarded' THEN
    IF NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=NEW.qualifying_order_id AND o.customer_id=NEW.referred_customer_id AND o.processing_status='delivered') OR
      NOT EXISTS(SELECT 1 FROM public.customer_balance_entries e WHERE e.id=NEW.reward_credit_entry_id AND e.referral_id=NEW.id AND e.customer_id=NEW.referrer_id AND e.branch_id=NEW.branch_id AND e.balance_type=NEW.reward_destination AND e.amount_paise=NEW.expected_reward_paise) THEN
      RAISE EXCEPTION 'Reward must match qualifying completed order and its single credit' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NULL;
END $function$;
CREATE OR REPLACE FUNCTION private.is_active_staff(p_staff_id uuid, p_branch_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.role_assignments m JOIN public.profiles p ON p.id=m.profile_id
    JOIN public.roles r ON r.id=m.role_id
    WHERE m.profile_id=p_staff_id AND p.status='active' AND p.merged_into_profile_id IS NULL
      AND m.branch_id=p_branch_id AND m.is_active AND r.status='active'
      AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now()))
$function$;
CREATE OR REPLACE FUNCTION private.can_access_customer_branch(p_customer_id uuid, p_branch_id uuid, p_action text DEFAULT 'view'::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS(SELECT 1 FROM public.customer_branches a
    WHERE a.customer_id=p_customer_id AND a.branch_id=p_branch_id)
    AND private.has_permission(p_branch_id,'customers',p_action)
$function$;
CREATE OR REPLACE FUNCTION private.validate_record_relationships()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE row_data jsonb=to_jsonb(NEW); old_data jsonb; branch uuid; customer uuid; original public.payments%ROWTYPE;
  related public.customer_balance_entries%ROWTYPE; order_row public.orders%ROWTYPE; f public.order_fulfillments%ROWTYPE;
BEGIN
  IF TG_OP='UPDATE' THEN
    old_data=to_jsonb(OLD);
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Record identity is immutable' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_TABLE_NAME='role_assignments' THEN
    IF NEW.branch_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.roles r WHERE r.id=NEW.role_id AND r.is_system_protected) THEN
      RAISE EXCEPTION 'Only protected system roles can have global membership' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='roles' AND TG_OP='UPDATE' THEN
    IF OLD.is_system_protected AND NEW IS DISTINCT FROM OLD THEN
      RAISE EXCEPTION 'Protected system role cannot be edited' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='role_permissions' AND TG_OP='UPDATE' THEN
    IF EXISTS(SELECT 1 FROM public.roles r WHERE r.id=OLD.role_id AND r.is_system_protected) THEN
      RAISE EXCEPTION 'Protected system grants cannot be edited' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='order_items' THEN
    SELECT * INTO order_row FROM public.orders WHERE id=NEW.order_id;
    IF order_row.pricing_status='finalized' THEN
      RAISE EXCEPTION 'Finalized order lines require a financial correction' USING ERRCODE='23514';
    END IF;
    IF TG_OP='UPDATE' AND NEW.minimum_quantity_snapshot IS DISTINCT FROM OLD.minimum_quantity_snapshot THEN
      RAISE EXCEPTION 'Agreed order minimum is immutable' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='order_fulfillments' THEN
    IF NEW.assigned_staff_id IS NOT NULL AND NOT private.is_active_staff(NEW.assigned_staff_id,NEW.branch_id) THEN
      RAISE EXCEPTION 'Assigned staff must have active branch membership' USING ERRCODE='23514';
    END IF;
    IF NEW.replaces_fulfillment_id IS NOT NULL AND EXISTS(WITH RECURSIVE predecessors AS (
      SELECT x.id,x.replaces_fulfillment_id FROM public.order_fulfillments x WHERE x.id=NEW.replaces_fulfillment_id
      UNION SELECT x.id,x.replaces_fulfillment_id FROM public.order_fulfillments x JOIN predecessors p ON x.id=p.replaces_fulfillment_id
    ) SELECT 1 FROM predecessors WHERE id=NEW.id) THEN
      RAISE EXCEPTION 'Fulfillment replacement cycle' USING ERRCODE='23514';
    END IF;
    IF NEW.status IN ('completed','branch_received') AND (NEW.completed_at IS NULL OR
      (NEW.type IN ('pickup','delivery') AND NEW.customer_handover_at IS NULL) OR
      (NEW.type='pickup' AND NEW.branch_received_at IS NULL)) THEN
      RAISE EXCEPTION 'Completion requires customer handover confirmation and applicable branch receipt' USING ERRCODE='23514';
    END IF;
    IF TG_OP='UPDATE' THEN
      IF OLD.completed_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN
        RAISE EXCEPTION 'Completed fulfillment is immutable' USING ERRCODE='23514';
      END IF;
      IF OLD.customer_handover_at IS NOT NULL AND (NEW.customer_handover_at IS DISTINCT FROM OLD.customer_handover_at OR NEW.assigned_staff_id IS DISTINCT FROM OLD.assigned_staff_id OR NEW.status IN ('pending','accepted','on_the_way','arrived','failed','rescheduled','rejected','cancelled')) THEN
        RAISE EXCEPTION 'Confirmed customer handover cannot regress or be reassigned' USING ERRCODE='23514';
      END IF;
      IF NEW.assigned_staff_id IS DISTINCT FROM OLD.assigned_staff_id AND NEW.assignment_version<=OLD.assignment_version THEN
        RAISE EXCEPTION 'Reassignment requires a newer assignment version' USING ERRCODE='23514';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME='order_attachments' THEN
    IF NEW.storage_path IS DISTINCT FROM ('orders/'||NEW.order_id::text||'/fulfillments/'||NEW.fulfillment_id::text||'/'||NEW.id::text||
      CASE NEW.mime_type WHEN 'image/jpeg' THEN '.jpg' WHEN 'image/png' THEN '.png' ELSE '.webp' END) THEN
      RAISE EXCEPTION 'Evidence path must match its metadata identity' USING ERRCODE='23514';
    END IF;
    IF NEW.purpose='pickup_photo' AND (NEW.source<>'camera' OR NOT EXISTS(SELECT 1 FROM public.order_fulfillments x WHERE x.id=NEW.fulfillment_id AND x.type='pickup')) THEN
      RAISE EXCEPTION 'Pickup evidence must be a camera image for its pickup' USING ERRCODE='23514';
    END IF;
    IF TG_OP='UPDATE' AND (NEW.storage_path IS DISTINCT FROM OLD.storage_path OR NEW.sha256 IS DISTINCT FROM OLD.sha256 OR NEW.fulfillment_id IS DISTINCT FROM OLD.fulfillment_id OR NEW.order_id IS DISTINCT FROM OLD.order_id OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by) THEN
      RAISE EXCEPTION 'Submitted evidence identity is immutable' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='staff_documents' THEN
    IF NEW.storage_path IS DISTINCT FROM ('staff/'||NEW.staff_id::text||'/'||NEW.id::text||'/'||NEW.version::text||
      CASE NEW.mime_type WHEN 'image/jpeg' THEN '.jpg' WHEN 'image/png' THEN '.png' ELSE '.pdf' END) THEN
      RAISE EXCEPTION 'Staff document path must match its metadata identity' USING ERRCODE='23514';
    END IF;
    IF NOT private.is_active_staff(NEW.staff_id,NEW.branch_id) THEN
      RAISE EXCEPTION 'Document submission requires active staff membership' USING ERRCODE='23514';
    END IF;
    IF TG_OP='UPDATE' AND (NEW.storage_path IS DISTINCT FROM OLD.storage_path OR NEW.sha256 IS DISTINCT FROM OLD.sha256 OR NEW.staff_id IS DISTINCT FROM OLD.staff_id OR NEW.branch_id IS DISTINCT FROM OLD.branch_id OR NEW.version IS DISTINCT FROM OLD.version) THEN
      RAISE EXCEPTION 'Submitted staff document identity is immutable' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='invoices' THEN
    IF TG_OP='UPDATE' AND OLD.status='issued' AND NEW IS DISTINCT FROM OLD THEN
      RAISE EXCEPTION 'Issued invoices are immutable; issue a linked correction' USING ERRCODE='23514';
    END IF;
    IF EXISTS(SELECT 1 FROM public.invoices i WHERE i.id IN (NEW.related_invoice_id,NEW.replaces_invoice_id) AND (i.order_id<>NEW.order_id OR i.currency<>NEW.currency)) THEN
      RAISE EXCEPTION 'Invoice correction must match original order and currency' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='payments' THEN
    IF NEW.original_payment_id IS NOT NULL THEN
      SELECT * INTO original FROM public.payments WHERE id=NEW.original_payment_id;
      IF original.status<>'succeeded' OR original.purpose<>'order' OR original.currency<>NEW.currency OR
        original.order_id IS DISTINCT FROM NEW.order_id OR (original.method='wallet' AND NEW.refund_destination<>'wallet') THEN
        RAISE EXCEPTION 'Refund must match a successful order payment and its funding rules' USING ERRCODE='23514';
      END IF;
    END IF;
    IF TG_OP='UPDATE' AND OLD.status='succeeded' AND
      ((to_jsonb(NEW)-ARRAY['updated_at','reconciled_at','reconciled_by','settled_at']) IS DISTINCT FROM
       (to_jsonb(OLD)-ARRAY['updated_at','reconciled_at','reconciled_by','settled_at'])) THEN
      RAISE EXCEPTION 'Successful payment financial fields are immutable' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='customer_balance_entries' THEN
    IF NEW.source_entry_id IS NOT NULL OR NEW.reverses_entry_id IS NOT NULL THEN
      SELECT * INTO related FROM public.customer_balance_entries WHERE id=coalesce(NEW.source_entry_id,NEW.reverses_entry_id);
      IF related.customer_id<>NEW.customer_id OR related.branch_id<>NEW.branch_id OR related.currency<>NEW.currency OR related.balance_type<>NEW.balance_type THEN
        RAISE EXCEPTION 'Balance references must match customer, branch, balance type and currency' USING ERRCODE='23514';
      END IF;
      IF NEW.source_entry_id IS NOT NULL AND (related.amount_paise<=0 OR NEW.amount_paise>=0) THEN
        RAISE EXCEPTION 'Source allocation must debit a positive credit' USING ERRCODE='23514';
      END IF;
      IF NEW.reverses_entry_id IS NOT NULL AND NEW.amount_paise<>-related.amount_paise THEN
        RAISE EXCEPTION 'A reversal must exactly offset its source entry' USING ERRCODE='23514';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME='order_reviews' THEN
    IF NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=NEW.order_id AND o.customer_id=NEW.customer_id AND o.processing_status='delivered'
      AND (o.handover_mode<>'doorstep' OR NEW.delivery_rating IS NOT NULL)) THEN
      RAISE EXCEPTION 'Review must belong to the customer and a completed order with applicable delivery rating' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='support_tickets' THEN
    IF NEW.order_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=NEW.order_id AND o.branch_id=NEW.branch_id AND (o.customer_id=NEW.requester_id OR private.is_active_staff(NEW.requester_id,NEW.branch_id))) THEN
      RAISE EXCEPTION 'Support order, branch and requester do not match' USING ERRCODE='23514';
    END IF;
    IF NEW.assigned_to IS NOT NULL AND NOT private.is_active_staff(NEW.assigned_to,NEW.branch_id) THEN
      RAISE EXCEPTION 'Support owner must be active branch staff' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='inventory_items' AND TG_OP='UPDATE' THEN
    IF (NEW.branch_id IS DISTINCT FROM OLD.branch_id OR NEW.unit IS DISTINCT FROM OLD.unit) AND EXISTS(SELECT 1 FROM public.inventory_movements x WHERE x.inventory_item_id=OLD.id) THEN
      RAISE EXCEPTION 'Stock branch and unit are immutable after opening' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='tasks' THEN
    IF NEW.customer_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.customer_branches a WHERE a.customer_id=NEW.customer_id AND a.branch_id=NEW.branch_id) THEN
      RAISE EXCEPTION 'Task customer must belong to branch' USING ERRCODE='23514';
    END IF;
    IF NEW.order_id IS NOT NULL AND NEW.customer_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=NEW.order_id AND o.customer_id=NEW.customer_id) THEN
      RAISE EXCEPTION 'Task customer must match order' USING ERRCODE='23514';
    END IF;
    IF NEW.assigned_to IS NOT NULL AND NOT private.is_active_staff(NEW.assigned_to,NEW.branch_id) THEN
      RAISE EXCEPTION 'Task owner must be active branch staff' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='referrals' THEN
    IF NEW.qualifying_order_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=NEW.qualifying_order_id AND o.customer_id=NEW.referred_customer_id AND o.branch_id=NEW.branch_id) THEN
      RAISE EXCEPTION 'Referral qualifying order must match referred customer and branch' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION private.has_permission(p_branch_id uuid, p_module text, p_action text, p_workspace text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.role_assignments m
    JOIN public.roles r ON r.id=m.role_id AND r.status='active'
    JOIN public.role_permissions g ON g.role_id=r.id
    WHERE m.profile_id=private.current_profile_id() AND m.is_active
      AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now())
      AND (m.branch_id IS NULL OR m.branch_id=p_branch_id)
      AND g.module=p_module AND (g.action=p_action OR (p_action='view' AND g.action='manage'))
      AND (p_workspace IS NULL OR g.workspace=p_workspace)
  ) AND NOT coalesce((SELECT auth.jwt()->>'is_anonymous')::boolean,false)
$function$;
CREATE OR REPLACE FUNCTION private.protect_last_access_admin()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE old_data jsonb=to_jsonb(OLD); affected_profile uuid; was_admin boolean=false;
BEGIN
  IF TG_TABLE_NAME='role_assignments' THEN
    affected_profile=(old_data->>'profile_id')::uuid;
    was_admin=coalesce((old_data->>'is_active')::boolean,false) AND old_data->>'branch_id' IS NULL
      AND EXISTS(SELECT 1 FROM public.roles r JOIN public.role_permissions g ON g.role_id=r.id
        WHERE r.id=(old_data->>'role_id')::uuid AND r.is_system_protected AND g.module='staff_accounts' AND g.action='manage_access');
  ELSIF TG_TABLE_NAME='profiles' THEN
    affected_profile=(old_data->>'id')::uuid;
    was_admin=old_data->>'status'='active' AND EXISTS(SELECT 1 FROM public.role_assignments m JOIN public.roles r ON r.id=m.role_id
      JOIN public.role_permissions g ON g.role_id=r.id WHERE m.profile_id=affected_profile AND m.is_active AND m.branch_id IS NULL
      AND r.is_system_protected AND g.module='staff_accounts' AND g.action='manage_access');
  ELSIF TG_TABLE_NAME='role_permissions' THEN
    was_admin=old_data->>'module'='staff_accounts' AND old_data->>'action'='manage_access'
      AND EXISTS(SELECT 1 FROM public.roles r WHERE r.id=(old_data->>'role_id')::uuid AND r.is_system_protected);
  END IF;
  IF was_admin THEN
    PERFORM 1 FROM public.roles r WHERE r.is_system_protected ORDER BY r.id FOR UPDATE;
    IF NOT EXISTS(SELECT 1 FROM public.role_assignments m JOIN public.profiles p ON p.id=m.profile_id
      JOIN public.roles r ON r.id=m.role_id JOIN public.role_permissions g ON g.role_id=r.id
      WHERE m.branch_id IS NULL AND m.is_active AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now())
      AND p.status='active' AND p.auth_user_id IS NOT NULL AND p.merged_into_profile_id IS NULL
      AND r.status='active' AND r.is_system_protected AND g.module='staff_accounts' AND g.action='manage_access') THEN
      RAISE EXCEPTION 'Cannot remove the last active access administrator' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NULL;
END $function$;
CREATE OR REPLACE FUNCTION private.protect_record_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE j jsonb=to_jsonb(OLD);
BEGIN
  IF TG_TABLE_NAME='payments' AND j->>'status'='succeeded' THEN
    RAISE EXCEPTION 'Successful payments cannot be deleted; record a refund' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME='invoices' AND j->>'status'='issued' THEN
    RAISE EXCEPTION 'Issued invoices cannot be deleted; issue a correction' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME='salary_statements' AND j->>'status' IN ('published','paid') THEN
    RAISE EXCEPTION 'Published payroll cannot be deleted' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME='expenses' AND j->>'status'='paid' THEN
    RAISE EXCEPTION 'Paid expenses cannot be deleted' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME='order_fulfillments' AND j->>'customer_handover_at' IS NOT NULL THEN
    RAISE EXCEPTION 'Confirmed handover history cannot be deleted' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME='roles' AND (j->>'is_system_protected')::boolean THEN
    RAISE EXCEPTION 'Protected role cannot be deleted' USING ERRCODE='23514';
  END IF;
  RETURN OLD;
END $function$;
CREATE OR REPLACE FUNCTION private.rpc_permission(p_branch_id uuid, p_module text, p_action text, p_workspace text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.rpc_require(private.has_permission(p_branch_id,p_module,p_action,p_workspace),'permission_denied','42501');
  PERFORM 1 FROM public.role_assignments m JOIN public.roles r ON r.id=m.role_id JOIN public.role_permissions g ON g.role_id=r.id
    WHERE m.profile_id=private.current_profile_id() AND m.is_active AND r.status='active' AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now())
      AND (m.branch_id IS NULL OR m.branch_id=p_branch_id) AND g.module=p_module
      AND (g.action=p_action OR (p_action='view' AND g.action='manage')) AND (p_workspace IS NULL OR g.workspace=p_workspace)
    ORDER BY m.id,g.id FOR SHARE OF m,r,g;
  PERFORM private.rpc_require(FOUND,'permission_denied','42501');
END $function$;
CREATE OR REPLACE FUNCTION private.rpc_quote(p_request jsonb, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_branch public.branches%ROWTYPE; v_settings public.organization_settings%ROWTYPE; v_slot public.branch_booking_slots%ROWTYPE;
 v_policy jsonb; v_item jsonb; v_price record; v_coupon public.coupons%ROWTYPE; v_address public.customer_addresses%ROWTYPE;
 v_lines jsonb='[]'::jsonb; v_subtotal bigint=0; v_discount bigint=0; v_tax bigint=0; v_amount bigint; v_qty numeric;
 v_customer uuid=CASE WHEN p_request ? 'new_customer' THEN NULL ELSE coalesce((p_request->>'customer_id')::uuid,p_actor) END; v_mode text=p_request->>'handover_mode';
 v_position integer=0; v_max_turnaround integer=0; v_manual bigint=0; v_extra bigint=coalesce((p_request->>'extra_charge_paise')::bigint,0);
 v_automatic uuid; v_count integer; v_expected bigint; v_address_json jsonb; v_coupon_json jsonb; v_scope_count integer; v_gross_seen bigint=0;
BEGIN
 -- Preserve the existing request contract while accepting the simplified key.
 IF jsonb_typeof(p_request->'items')='array' THEN
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_request->'items') x WHERE x ? 'service_id' AND x ? 'catalog_item_id' AND x->'service_id' IS DISTINCT FROM x->'catalog_item_id') THEN
     RAISE EXCEPTION 'Conflicting service identifiers' USING ERRCODE='22023';
   END IF;
   p_request=jsonb_set(p_request,'{items}',(SELECT coalesce(jsonb_agg(CASE WHEN x ? 'catalog_item_id' THEN (x-'catalog_item_id')||jsonb_build_object('service_id',coalesce(x->'service_id',x->'catalog_item_id')) ELSE x END),'[]'::jsonb) FROM jsonb_array_elements(p_request->'items') x));
 END IF;
 PERFORM private.rpc_keys(p_request,ARRAY['branch_id','customer_id','handover_mode','address_id','booking_slot_id','items','coupon_code','manual_discount_type','manual_discount_amount_paise','manual_discount_rate_bps','manual_discount_reason','extra_charge_paise','extra_charge_reason','instructions','bag_count','source_application','requested_ready_at','contact','new_customer','new_address']);
 SELECT * INTO v_branch FROM public.branches WHERE id=(p_request->>'branch_id')::uuid FOR SHARE;
 PERFORM private.rpc_require(FOUND AND v_branch.is_active,'branch_unavailable','55000');
 SELECT * INTO v_settings FROM public.organization_settings WHERE singleton FOR SHARE;
 PERFORM private.rpc_require(FOUND,'policy_not_configured:organization','55000');
 v_policy=private.rpc_policy('pricing');
 PERFORM private.rpc_require(v_policy->>'tax_mode'='exclusive' AND v_policy->>'rounding'='half_up_paise','unsupported_or_missing_pricing_policy','55000');
 PERFORM private.rpc_require(v_policy ? 'automatic_coupon_id' AND v_policy ? 'packaging_catalog_item_id' AND v_policy ? 'cancelled_orders_consume_coupon','policy_not_configured:pricing','55000');
 PERFORM private.rpc_require(v_mode IN ('doorstep','counter'),'invalid_handover_mode');
 IF v_customer IS DISTINCT FROM p_actor THEN
   PERFORM private.rpc_permission(v_branch.id,'orders','manage');
   IF NOT p_request ? 'new_customer' THEN PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.profiles WHERE id=v_customer AND status='active'),'customer_unavailable','42501'); END IF;
 END IF;
 PERFORM private.rpc_require(jsonb_typeof(p_request->'items')='array' AND jsonb_array_length(p_request->'items') BETWEEN 1 AND 100,'invalid_order_items');
 PERFORM private.rpc_require((SELECT count(*)=count(DISTINCT x->>'service_id') FROM jsonb_array_elements(p_request->'items') x),'duplicate_catalog_item');
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_request->'items') LOOP
   PERFORM private.rpc_keys(v_item,ARRAY['service_id','quantity']);
   v_qty=(v_item->>'quantity')::numeric;
   PERFORM private.rpc_require(v_qty>0 AND v_qty<=1000000 AND v_qty=round(v_qty,3),'invalid_quantity');
   SELECT NULL::uuid AS price_id,s.unit_price_paise,s.minimum_quantity,s.turnaround_minutes,s.tax_rate_bps,s.id AS item_id,s.name,s.code,'service'::text AS kind,s.billing_unit
     INTO v_price FROM public.services s
     WHERE s.id=(v_item->>'service_id')::uuid AND s.is_active FOR SHARE OF s;
   PERFORM private.rpc_require(FOUND,'catalog_price_unavailable','55000');
   PERFORM private.rpc_require(v_qty>=v_price.minimum_quantity AND (v_price.billing_unit='kg' OR v_qty=trunc(v_qty)),'invalid_service_quantity');
   v_amount=round(v_qty*v_price.unit_price_paise)::bigint; v_position=v_position+1;
   v_subtotal=v_subtotal+v_amount; v_max_turnaround=greatest(v_max_turnaround,v_price.turnaround_minutes);
   v_lines=v_lines||jsonb_build_array(jsonb_build_object('service_id',v_price.item_id,'price_id',v_price.price_id,'description',v_price.name,'code',v_price.code,'line_type',CASE WHEN v_price.kind='garment' THEN 'garment' WHEN v_price.kind='add_on' THEN 'add_on' ELSE 'service' END,'billing_unit',v_price.billing_unit,'quantity',v_qty,'unit_price_paise',v_price.unit_price_paise,'minimum_quantity_snapshot',v_price.minimum_quantity,'tax_rate_bps',v_price.tax_rate_bps,'amount_paise',v_amount,'position',v_position));
 END LOOP;
 IF (v_policy->>'packaging_catalog_item_id') IS NOT NULL THEN
   PERFORM private.rpc_require(v_policy->>'packaging_quantity_basis'='per_order','policy_not_configured:pricing.packaging_quantity_basis','55000');
   SELECT s.*,s.id AS service_id,NULL::uuid AS price_id INTO v_price FROM public.services s
     WHERE s.id=(v_policy->>'packaging_catalog_item_id')::uuid AND s.is_active FOR SHARE OF s;
   PERFORM private.rpc_require(FOUND AND v_price.minimum_quantity<=1 AND v_price.billing_unit IN ('piece','item'),'packaging_price_unavailable','55000');
   v_position=v_position+1; v_amount=v_price.unit_price_paise; v_subtotal=v_subtotal+v_amount;
   v_lines=v_lines||jsonb_build_array(jsonb_build_object('service_id',v_price.service_id,'price_id',v_price.price_id,'description',v_price.name,'code',v_price.code,'line_type','packaging','billing_unit',v_price.billing_unit,'quantity',1,'unit_price_paise',v_amount,'minimum_quantity_snapshot',v_price.minimum_quantity,'tax_rate_bps',v_price.tax_rate_bps,'amount_paise',v_amount,'position',v_position));
 END IF;
 PERFORM private.rpc_require(v_extra>=0,'negative_extra_charge');
 IF v_extra>0 OR p_request->>'manual_discount_type' IS NOT NULL THEN
   PERFORM private.rpc_permission(v_branch.id,'billing','manage');
 END IF;
 IF v_extra>0 THEN
   PERFORM private.rpc_reason(p_request->>'extra_charge_reason');
   PERFORM private.rpc_require(v_policy ? 'extra_charge_tax_rate_bps','policy_not_configured:pricing.extra_charge_tax_rate_bps','55000');
   PERFORM private.rpc_require((v_policy->>'extra_charge_tax_rate_bps')::integer BETWEEN 0 AND 10000,'invalid_extra_charge_tax_policy','55000');
   v_position=v_position+1; v_subtotal=v_subtotal+v_extra;
   v_lines=v_lines||jsonb_build_array(jsonb_build_object('description','Additional charge','line_type','adjustment','quantity',1,'unit_price_paise',v_extra,'tax_rate_bps',(v_policy->>'extra_charge_tax_rate_bps')::integer,'amount_paise',v_extra,'position',v_position));
 END IF;
 v_automatic=(v_policy->>'automatic_coupon_id')::uuid;
 IF nullif(p_request->>'coupon_code','') IS NOT NULL THEN
   PERFORM private.rpc_require(v_automatic IS NULL OR v_policy->>'coupon_selection'='code_over_automatic','policy_not_configured:pricing.coupon_selection','55000');
   SELECT * INTO v_coupon FROM public.coupons WHERE code=p_request->>'coupon_code' AND application_mode='code' FOR UPDATE;
   PERFORM private.rpc_require(FOUND,'coupon_unavailable');
 ELSIF v_automatic IS NOT NULL THEN
   SELECT * INTO v_coupon FROM public.coupons WHERE id=v_automatic AND application_mode='automatic' FOR UPDATE;
   PERFORM private.rpc_require(FOUND,'automatic_coupon_unavailable','55000');
 END IF;
 IF v_coupon.id IS NOT NULL THEN
   PERFORM private.rpc_require(v_policy->>'coupon_discount_basis'='billable_subtotal','policy_not_configured:pricing.coupon_discount_basis','55000');
   PERFORM private.rpc_require(v_coupon.is_active AND v_coupon.starts_at<=now() AND v_coupon.expires_at>now() AND v_subtotal>=v_coupon.minimum_subtotal_paise,'coupon_not_eligible');
   PERFORM private.rpc_require(v_coupon.stacking_policy='exclusive','unsupported_or_missing_coupon_stacking_policy','55000');
   SELECT count(*) INTO v_scope_count FROM public.coupon_scopes WHERE coupon_id=v_coupon.id;
   PERFORM private.rpc_require(v_scope_count>0,'coupon_scope_not_configured','55000');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_lines) l WHERE l->>'service_id' IS NOT NULL AND NOT EXISTS(
     SELECT 1 FROM public.coupon_scopes s WHERE s.coupon_id=v_coupon.id AND (s.branch_id IS NULL OR s.branch_id=v_branch.id) AND (s.service_id IS NULL OR s.service_id=(l->>'service_id')::uuid))),'coupon_scope_mismatch');
   IF v_coupon.first_order_only THEN
     PERFORM private.rpc_require(v_policy->>'first_order_eligibility'='verified_profile','policy_not_configured:pricing.first_order_eligibility','55000');
     PERFORM private.rpc_verified(v_customer);
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.orders WHERE customer_id=v_customer AND (processing_status<>'cancelled' OR (v_policy->>'cancelled_orders_consume_coupon')::boolean)),'first_order_coupon_not_eligible');
   END IF;
   SELECT count(*) INTO v_count FROM public.orders WHERE coupon_id=v_coupon.id AND (processing_status<>'cancelled' OR (v_policy->>'cancelled_orders_consume_coupon')::boolean);
   PERFORM private.rpc_require(v_coupon.total_use_limit IS NULL OR v_count<v_coupon.total_use_limit,'coupon_exhausted');
   SELECT count(*) INTO v_count FROM public.orders WHERE coupon_id=v_coupon.id AND customer_id=v_customer AND (processing_status<>'cancelled' OR (v_policy->>'cancelled_orders_consume_coupon')::boolean);
   PERFORM private.rpc_require(v_coupon.per_customer_limit IS NULL OR v_count<v_coupon.per_customer_limit,'customer_coupon_limit');
   v_discount=least(v_subtotal,coalesce(v_coupon.maximum_discount_paise,v_subtotal),CASE v_coupon.discount_type WHEN 'fixed' THEN v_coupon.discount_amount_paise ELSE round(v_subtotal::numeric*v_coupon.discount_rate_bps/10000)::bigint END);
   v_coupon_json=to_jsonb(v_coupon)-ARRAY['created_at','updated_at']||jsonb_build_object('discount_paise',v_discount);
 END IF;
 IF p_request->>'manual_discount_type' IS NOT NULL THEN
   PERFORM private.rpc_require(v_policy->>'manual_discount_basis'='billable_subtotal','policy_not_configured:pricing.manual_discount_basis','55000');
   PERFORM private.rpc_require(v_coupon.id IS NULL,'manual_and_coupon_discount_cannot_stack');
   PERFORM private.rpc_reason(p_request->>'manual_discount_reason');
   IF p_request->>'manual_discount_type'='fixed' THEN v_manual=(p_request->>'manual_discount_amount_paise')::bigint;
   ELSIF p_request->>'manual_discount_type'='percentage' THEN
     PERFORM private.rpc_require((p_request->>'manual_discount_rate_bps')::integer BETWEEN 1 AND 10000,'invalid_manual_discount_rate');
     v_manual=round(v_subtotal::numeric*(p_request->>'manual_discount_rate_bps')::integer/10000)::bigint;
   ELSE PERFORM private.rpc_require(false,'invalid_manual_discount_type'); END IF;
   PERFORM private.rpc_require(v_manual>0 AND v_manual<=v_subtotal,'invalid_manual_discount'); v_discount=v_manual;
 END IF;
 -- Allocate discount deterministically to lines before exclusive tax calculation.
 v_expected=0; v_count=0;
 FOR v_item IN SELECT value FROM jsonb_array_elements(v_lines) LOOP
   v_count=v_count+1;
   v_gross_seen=v_gross_seen+(v_item->>'amount_paise')::bigint;
   v_amount=CASE WHEN v_subtotal>0 THEN floor(v_gross_seen::numeric*v_discount/v_subtotal)::bigint-v_expected ELSE 0 END;
   v_expected=v_expected+v_amount;
   v_tax=v_tax+round(((v_item->>'amount_paise')::bigint-v_amount)::numeric*(v_item->>'tax_rate_bps')::integer/10000)::bigint;
 END LOOP;
 IF v_mode='doorstep' THEN
   IF p_request ? 'new_customer' AND p_request->>'address_id' IS NULL THEN
     PERFORM private.rpc_permission(v_branch.id,'customers','manage');
     PERFORM private.rpc_keys(p_request->'new_address',ARRAY['label','recipient_name','phone_e164','address_line','building','street','locality','city','state','postal_code','country_code','landmark','latitude','longitude']);
     v_address=jsonb_populate_record(NULL::public.customer_addresses,p_request->'new_address');
     PERFORM private.rpc_require(length(btrim(v_address.label))>0 AND length(btrim(v_address.recipient_name))>1 AND length(btrim(v_address.address_line))>4 AND length(btrim(v_address.locality))>1 AND v_address.city IS NOT NULL AND v_address.state IS NOT NULL AND v_address.postal_code IS NOT NULL AND v_address.country_code ~ '^[A-Z]{2}$' AND v_address.phone_e164 ~ '^\+[1-9][0-9]{7,14}$','complete_new_customer_address_required');
   ELSE
     SELECT * INTO v_address FROM public.customer_addresses WHERE id=(p_request->>'address_id')::uuid AND customer_id=v_customer AND archived_at IS NULL FOR SHARE;
     PERFORM private.rpc_require(FOUND,'saved_customer_address_required');
   END IF;
   PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.branch_service_areas a WHERE a.branch_id=v_branch.id AND a.is_active AND
     (v_address.postal_code=ANY(a.postal_codes) OR (a.boundary IS NOT NULL AND v_address.latitude IS NOT NULL AND v_address.longitude IS NOT NULL
       AND extensions.st_covers(a.boundary,extensions.st_setsrid(extensions.st_makepoint(v_address.longitude,v_address.latitude),4326)::extensions.geography)))), 'address_outside_service_area');
   v_address_json=to_jsonb(v_address)-ARRAY['created_by','updated_by','created_at','updated_at','archived_at'];
 ELSE v_address_json=NULL; END IF;
 SELECT * INTO v_slot FROM public.branch_booking_slots WHERE id=(p_request->>'booking_slot_id')::uuid AND branch_id=v_branch.id AND fulfillment_type=CASE v_mode WHEN 'doorstep' THEN 'pickup' ELSE 'counter_drop_off' END FOR UPDATE;
 PERFORM private.rpc_require(FOUND AND v_slot.is_active AND v_slot.cutoff_at>now() AND v_slot.starts_at>now(),'booking_slot_unavailable');
 PERFORM private.rpc_require(v_branch.booking_horizon_days IS NOT NULL,'policy_not_configured:branch.booking_horizon_days','55000');
 PERFORM private.rpc_require((v_slot.starts_at AT TIME ZONE v_branch.timezone)::date<=(now() AT TIME ZONE v_branch.timezone)::date+v_branch.booking_horizon_days,'booking_horizon_exceeded');
 PERFORM private.rpc_business_hours(v_branch,v_slot.starts_at,v_slot.ends_at);
 SELECT count(*) INTO v_count FROM public.order_fulfillments WHERE booking_slot_id=v_slot.id AND status NOT IN ('cancelled','rejected','failed','rescheduled');
 PERFORM private.rpc_require(v_count<v_slot.capacity,'booking_slot_full','23514');
 IF p_request->>'requested_ready_at' IS NOT NULL THEN
   PERFORM private.rpc_require((p_request->>'requested_ready_at')::timestamptz>=v_slot.ends_at+make_interval(mins=>v_max_turnaround),'ready_date_before_turnaround');
 END IF;
 -- Deprecated response alias remains for deployed callers; it is not a table column.
 SELECT coalesce(jsonb_agg(CASE WHEN x ? 'service_id' THEN x||jsonb_build_object('catalog_item_id',x->'service_id') ELSE x END),'[]'::jsonb) INTO v_lines FROM jsonb_array_elements(v_lines) x;
 RETURN jsonb_build_object('branch_id',v_branch.id,'customer_id',v_customer,'currency',v_settings.currency,'items',v_lines,'subtotal_paise',v_subtotal,'discount_paise',v_discount,'tax_paise',v_tax,'total_paise',v_subtotal-v_discount+v_tax,
  'coupon',v_coupon_json,'manual_discount_paise',v_manual,'address_snapshot',v_address_json,'booking_slot_id',v_slot.id,'scheduled_start',v_slot.starts_at,'scheduled_end',v_slot.ends_at,'earliest_ready_at',v_slot.ends_at+make_interval(mins=>v_max_turnaround));
END $function$;
CREATE OR REPLACE FUNCTION private.rpc_allow_due_handover(p_order_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_order public.orders%ROWTYPE; v_policy jsonb; v_limit bigint; v_due bigint;
BEGIN
 SELECT * INTO v_order FROM public.orders WHERE id=p_order_id;
 v_due=private.rpc_order_due(v_order.id);
 IF v_due>0 THEN
   SELECT payment_policy INTO v_policy FROM public.branches WHERE id=v_order.branch_id;
   PERFORM private.rpc_require(v_policy->>'allow_due_handover'='true','due_handover_not_authorized','55000');
   PERFORM private.rpc_reason(p_reason);
   SELECT credit_limit_paise INTO v_limit FROM public.customer_branches WHERE id=v_order.customer_branch_account_id;
   PERFORM private.rpc_require(v_limit IS NOT NULL,'policy_not_configured:customer_credit_limit','55000');
   PERFORM private.rpc_require(private.rpc_credit_exposure(v_order.customer_id,v_order.branch_id)+coalesce((SELECT sum(amount_paise) FROM public.customer_balance_entries WHERE customer_id=v_order.customer_id AND branch_id=v_order.branch_id AND balance_type='wallet_dues' AND currency=v_order.currency),0)<=v_limit,'credit_limit_exceeded','23514');
 END IF;
END $function$;
CREATE OR REPLACE FUNCTION private.rpc_authorize(p_operation text, p_request jsonb, p_actor uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_branch uuid; v_owner uuid; v_action text=p_request->>'action'; v_f public.order_fulfillments%ROWTYPE; v_o public.orders%ROWTYPE;
BEGIN
 CASE
 WHEN p_operation IN ('quote_order','place_order') THEN
   v_branch=(p_request->>'branch_id')::uuid; v_owner=coalesce((p_request->>'customer_id')::uuid,p_actor);
   IF p_request ? 'new_customer' THEN PERFORM private.rpc_permission(v_branch,'orders','manage');PERFORM private.rpc_permission(v_branch,'customers','manage'); END IF;
   IF v_owner IS DISTINCT FROM p_actor THEN PERFORM private.rpc_permission(v_branch,'orders','manage'); END IF;
 WHEN p_operation='lookup_customer_for_order' THEN PERFORM private.rpc_permission((p_request->>'branch_id')::uuid,'customers','view');
 WHEN p_operation IN ('assign_order_fulfillment','update_order_processing','finalize_order_invoice','record_order_payment','allocate_customer_wallet') THEN
   IF p_operation='record_order_payment' AND p_request->>'purpose'='wallet_top_up' THEN
     PERFORM private.rpc_permission((p_request->>'branch_id')::uuid,'wallet','manage');
     PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.customer_branches WHERE customer_id=(p_request->>'customer_id')::uuid AND branch_id=(p_request->>'branch_id')::uuid AND status='active'),'record_unavailable','42501');RETURN;
   END IF;
   SELECT * INTO v_o FROM public.orders WHERE id=(p_request->>'order_id')::uuid;
   PERFORM private.rpc_require(FOUND,'record_unavailable','42501'); v_branch=v_o.branch_id;
   IF p_operation='assign_order_fulfillment' THEN PERFORM private.rpc_permission(v_branch,'delivery','manage');
   ELSIF p_operation='update_order_processing' THEN
     IF NOT (v_action='cancel' AND v_o.customer_id=p_actor) THEN PERFORM private.rpc_permission(v_branch,'orders','manage'); END IF;
   ELSIF p_operation='finalize_order_invoice' THEN PERFORM private.rpc_permission(v_branch,'billing','manage');
   ELSIF p_operation='record_order_payment' THEN
     PERFORM private.rpc_permission(v_branch,'payments','manage');
     IF NOT private.has_permission(v_branch,'payments','manage','admin') AND NOT private.has_permission(v_branch,'payments','manage','crm') THEN
       SELECT * INTO v_f FROM public.order_fulfillments WHERE id=(p_request->>'fulfillment_id')::uuid AND order_id=v_o.id AND assigned_staff_id=p_actor;
       PERFORM private.rpc_require(FOUND AND private.can_access_fulfillment(v_f.id,'manage'),'assigned_collection_required','42501');
     END IF;
   ELSE
     IF v_o.customer_id=p_actor THEN PERFORM private.rpc_verified(p_actor); ELSE PERFORM private.rpc_permission(v_branch,'wallet','manage'); END IF;
   END IF;
 WHEN p_operation='update_order_fulfillment' THEN
   SELECT * INTO v_f FROM public.order_fulfillments WHERE id=(p_request->>'fulfillment_id')::uuid;
   PERFORM private.rpc_require(FOUND,'record_unavailable','42501');
   PERFORM private.rpc_permission(v_f.branch_id,'delivery','manage');
   IF NOT private.has_permission(v_f.branch_id,'delivery','manage','admin') AND NOT private.has_permission(v_f.branch_id,'delivery','manage','crm') THEN
     PERFORM private.rpc_require(v_f.assigned_staff_id=p_actor AND private.can_access_fulfillment(v_f.id,'manage'),'assignment_unavailable','42501');
   END IF;
 WHEN p_operation IN ('adjust_customer_wallet','settle_customer_wallet_dues') THEN
   v_branch=(p_request->>'branch_id')::uuid; v_owner=(p_request->>'customer_id')::uuid;
   PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.customer_branches WHERE customer_id=v_owner AND branch_id=v_branch AND status='active'),'record_unavailable','42501');
   IF p_operation='adjust_customer_wallet' THEN PERFORM private.rpc_permission(v_branch,'wallet','adjust');
   ELSIF v_owner=p_actor THEN PERFORM private.rpc_verified(p_actor);
   ELSE PERFORM private.rpc_permission(v_branch,'wallet','manage'); END IF;
 WHEN p_operation='submit_attendance_punch' THEN
   PERFORM private.rpc_require(private.is_active_staff(p_actor,(p_request->>'branch_id')::uuid),'active_staff_required','42501');
 WHEN p_operation='record_attendance_day' THEN PERFORM private.rpc_permission((p_request->>'branch_id')::uuid,'staff','manage');
 WHEN p_operation='review_leave_request' THEN
   SELECT branch_id,staff_id INTO v_branch,v_owner FROM public.leave_requests WHERE id=(p_request->>'leave_request_id')::uuid;
   PERFORM private.rpc_require(FOUND,'record_unavailable','42501');
   IF NOT (v_action='cancel' AND v_owner=p_actor) THEN PERFORM private.rpc_permission(v_branch,'staff','approve'); END IF;
 WHEN p_operation='review_salary_advance' THEN
   SELECT branch_id INTO v_branch FROM public.salary_advances WHERE id=(p_request->>'advance_id')::uuid;
   PERFORM private.rpc_require(FOUND,'record_unavailable','42501'); PERFORM private.rpc_permission(v_branch,'payroll',CASE WHEN v_action='disburse' THEN 'pay' ELSE 'approve' END);
 WHEN p_operation='publish_salary_statement' THEN PERFORM private.rpc_permission((p_request->>'branch_id')::uuid,'payroll','approve');
 WHEN p_operation='record_salary_payout' THEN
   SELECT branch_id INTO v_branch FROM public.salary_statements WHERE id=(p_request->>'salary_statement_id')::uuid;
   PERFORM private.rpc_require(FOUND,'record_unavailable','42501'); PERFORM private.rpc_permission(v_branch,'payroll','pay');
 WHEN p_operation='record_salary_advance_repayment' THEN
   SELECT branch_id INTO v_branch FROM public.salary_advances WHERE id=(p_request->>'advance_id')::uuid;
   PERFORM private.rpc_require(FOUND,'record_unavailable','42501'); PERFORM private.rpc_permission(v_branch,'payroll','pay');
 WHEN p_operation='submit_privacy_request' THEN PERFORM private.rpc_fresh_otp(p_actor);
 WHEN p_operation='review_privacy_request' THEN PERFORM private.rpc_permission(NULL,'privacy','approve');
 WHEN p_operation='save_access_role' THEN PERFORM private.rpc_permission(NULL,'permissions','manage_access'); PERFORM private.rpc_permission(NULL,'staff_accounts','manage_access');
 WHEN p_operation='record_inventory_movement' THEN
   SELECT branch_id INTO v_branch FROM public.inventory_items WHERE id=(p_request->>'inventory_item_id')::uuid;
   PERFORM private.rpc_require(FOUND,'record_unavailable','42501'); PERFORM private.rpc_permission(v_branch,'inventory','manage');
 WHEN p_operation='update_expense_status' THEN
   SELECT branch_id,requested_by INTO v_branch,v_owner FROM public.expenses WHERE id=(p_request->>'expense_id')::uuid;
   PERFORM private.rpc_require(FOUND,'record_unavailable','42501');
   IF v_action='submit' THEN PERFORM private.rpc_require(v_owner=p_actor,'requester_required','42501'); PERFORM private.rpc_permission(v_branch,'expenses','manage');
   ELSE PERFORM private.rpc_permission(v_branch,'expenses',CASE WHEN v_action='pay' THEN 'pay' ELSE 'approve' END); END IF;
 WHEN p_operation='generate_franchise_royalty_statement' THEN PERFORM private.rpc_permission((p_request->>'branch_id')::uuid,'franchise','approve');
 WHEN p_operation='record_franchise_royalty_receipt' THEN
   SELECT branch_id INTO v_branch FROM public.royalty_statements WHERE id=(p_request->>'statement_id')::uuid;
   PERFORM private.rpc_require(FOUND,'record_unavailable','42501'); PERFORM private.rpc_permission(v_branch,'franchise','pay');
 WHEN p_operation='reconcile_rider_receipt' THEN
   SELECT branch_id INTO v_branch FROM public.payments WHERE id=(p_request->>'payment_id')::uuid;
   PERFORM private.rpc_require(FOUND,'record_unavailable','42501'); PERFORM private.rpc_permission(v_branch,'payments','reconcile');
 WHEN p_operation='review_referral_reward' THEN
   SELECT branch_id INTO v_branch FROM public.referrals WHERE id=(p_request->>'referral_id')::uuid;
   PERFORM private.rpc_require(FOUND,'record_unavailable','42501'); PERFORM private.rpc_permission(v_branch,'offers','approve');
 WHEN p_operation='list_audit_events' THEN
   PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.role_assignments m WHERE m.profile_id=p_actor AND private.has_permission(m.branch_id,'audit',CASE WHEN p_request->>'action'='export' THEN 'export' ELSE 'view' END)),'permission_denied','42501');
 ELSE PERFORM private.rpc_require(false,'unknown_operation');
 END CASE;
END $function$;
CREATE OR REPLACE FUNCTION private.rpc_finance(p_operation text, p_request jsonb, p_actor uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_order public.orders%ROWTYPE;v_payment public.payments%ROWTYPE;v_referral public.referrals%ROWTYPE;
 v_rules jsonb;v_policy jsonb;v_method text=p_request->>'method';v_action text=p_request->>'action';v_reason text;v_id uuid;v_customer uuid;v_branch uuid;
 v_amount bigint=(p_request->>'amount_paise')::bigint;v_due bigint;v_total bigint;v_used bigint;v_available bigint;v_limit bigint;v_expires timestamptz;v_currency text;v_balance_type text;
BEGIN
 IF p_operation='record_order_payment' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['order_id','customer_id','branch_id','purpose','method','amount_paise','reference','fulfillment_id','is_deposit','expected_order_version']);
   PERFORM private.rpc_require(v_amount>0 AND v_method IN ('cash','upi','card','bank_transfer'),'invalid_receipt');
   IF p_request->>'purpose'='wallet_top_up' THEN
     v_customer=(p_request->>'customer_id')::uuid;v_branch=(p_request->>'branch_id')::uuid;
     PERFORM private.rpc_lock_customer(v_customer,v_branch);PERFORM private.rpc_wallet_rules(v_branch);
     SELECT currency INTO v_currency FROM public.organization_settings WHERE singleton;
     PERFORM private.rpc_require(v_currency IS NOT NULL,'policy_not_configured:organization','55000');
   ELSE
     PERFORM private.rpc_require(p_request->>'purpose'='order','invalid_payment_purpose');
     SELECT * INTO v_order FROM public.orders WHERE id=(p_request->>'order_id')::uuid;
     PERFORM private.rpc_lock_customer(v_order.customer_id,v_order.branch_id);
     SELECT * INTO v_order FROM public.orders WHERE id=v_order.id FOR UPDATE;
     PERFORM private.rpc_version((p_request->>'expected_order_version')::bigint,v_order.version);
     PERFORM private.rpc_require(v_order.processing_status<>'cancelled','cancelled_order_not_payable');
     PERFORM private.rpc_require((p_request->>'customer_id' IS NULL OR (p_request->>'customer_id')::uuid=v_order.customer_id) AND (p_request->>'branch_id' IS NULL OR (p_request->>'branch_id')::uuid=v_order.branch_id),'payment_context_mismatch');
     v_due=private.rpc_order_balance(v_order.id);
     PERFORM private.rpc_require(v_amount<=v_due,'payment_exceeds_order_balance','23514');
     PERFORM private.rpc_require(v_order.pricing_status='finalized' OR p_request->>'is_deposit'='true','estimated_payment_requires_deposit_acknowledgement');
     v_customer=v_order.customer_id;v_branch=v_order.branch_id;v_currency=v_order.currency;
   END IF;
   SELECT payment_policy INTO v_policy FROM public.branches WHERE id=v_branch AND is_active FOR SHARE;
   PERFORM private.rpc_require(v_policy->>(CASE v_method WHEN 'cash' THEN 'cash_enabled' ELSE 'online_enabled' END)='true','payment_method_not_configured_or_enabled','55000');
   IF p_request->>'fulfillment_id' IS NOT NULL THEN
     PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.order_fulfillments f WHERE f.id=(p_request->>'fulfillment_id')::uuid AND f.order_id=v_order.id AND f.type='delivery' AND f.status IN ('on_the_way','arrived','customer_handover') AND f.assigned_staff_id IS NOT NULL),'eligible_collection_route_required');
   END IF;
   IF v_method<>'cash' THEN PERFORM private.rpc_require(length(btrim(p_request->>'reference')) BETWEEN 3 AND 100,'external_reference_required'); END IF;
   INSERT INTO public.payments(customer_id,branch_id,order_id,fulfillment_id,purpose,method,status,amount_paise,currency,collected_by,recorded_by,collection_source,external_reference,normalized_external_reference,reference_scope,verified_at,idempotency_key)
   VALUES(v_customer,v_branch,v_order.id,(p_request->>'fulfillment_id')::uuid,p_request->>'purpose',v_method,CASE v_method WHEN 'cash' THEN 'succeeded' ELSE 'pending' END,v_amount,v_currency,
     CASE WHEN p_request->>'fulfillment_id' IS NOT NULL THEN (SELECT assigned_staff_id FROM public.order_fulfillments WHERE id=(p_request->>'fulfillment_id')::uuid) WHEN v_method='cash' THEN p_actor END,p_actor,
     CASE WHEN p_request->>'fulfillment_id' IS NOT NULL THEN 'rider' ELSE 'counter' END,
     p_request->>'reference',CASE WHEN p_request->>'reference' IS NOT NULL THEN regexp_replace(lower(btrim(p_request->>'reference')),'\s+','','g') END,v_branch::text||':'||v_method,
     CASE WHEN v_method='cash' THEN now() END,p_actor::text||':'||p_request_id::text) RETURNING * INTO v_payment;
   IF v_method='cash' THEN
     IF v_order.id IS NOT NULL THEN INSERT INTO public.payment_allocations(payment_id,order_id,amount_paise,allocation_type) VALUES(v_payment.id,v_order.id,v_amount,'payment');
     ELSE INSERT INTO public.customer_balance_entries(customer_id,branch_id,balance_type,entry_type,amount_paise,currency,payment_id,description,recorded_by,reason,idempotency_key)
       VALUES(v_customer,v_branch,'wallet','top_up',v_amount,v_currency,v_payment.id,'Cash wallet top-up',p_actor,'Authorized cash top-up',p_actor::text||':'||p_request_id::text); END IF;
   END IF;
   IF v_order.id IS NOT NULL THEN PERFORM private.rpc_event(v_order.id,(p_request->>'fulfillment_id')::uuid,p_actor,p_request_id,'payment_recorded',NULL,v_payment.status); END IF;
   RETURN jsonb_build_object('payment_id',v_payment.id,'status',v_payment.status,'amount_paise',v_amount,'settlement_blocked',v_method<>'cash','branch_id',v_branch);
 ELSIF p_operation='allocate_customer_wallet' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['order_id','action','amount_paise','expected_order_version','wallet_authorization_reference']);
   SELECT * INTO v_order FROM public.orders WHERE id=(p_request->>'order_id')::uuid;
   PERFORM private.rpc_lock_customer(v_order.customer_id,v_order.branch_id);
   SELECT * INTO v_order FROM public.orders WHERE id=v_order.id FOR UPDATE;
   PERFORM private.rpc_version((p_request->>'expected_order_version')::bigint,v_order.version);
   IF v_action='release' THEN
     UPDATE public.orders SET wallet_reserved_paise=0,wallet_reserved_until=NULL,wallet_authorization_reference=NULL WHERE id=v_order.id RETURNING * INTO v_order;
     RETURN jsonb_build_object('order_id',v_order.id,'version',v_order.version,'reserved_paise',0,'branch_id',v_order.branch_id);
   END IF;
   PERFORM private.rpc_require(v_order.processing_status<>'cancelled' AND v_amount>0,'invalid_wallet_operation');
   v_rules=private.rpc_wallet_rules(v_order.branch_id);v_policy=private.rpc_policy('wallet');
   IF v_rules->>'clear_dues_before_wallet'='true' THEN
     PERFORM private.rpc_require(coalesce((SELECT sum(amount_paise) FROM public.customer_balance_entries WHERE customer_id=v_order.customer_id AND branch_id=v_order.branch_id AND balance_type='wallet_dues' AND currency=v_order.currency),0)=0,'clear_wallet_dues_first');
   END IF;
   IF EXISTS(SELECT 1 FROM public.invoices WHERE order_id=v_order.id AND document_type='invoice' AND status='issued') THEN
     SELECT coalesce(sum(CASE document_type WHEN 'credit_note' THEN -total_paise ELSE total_paise END),0) INTO v_total FROM public.invoices WHERE order_id=v_order.id AND status='issued';
   ELSE SELECT coalesce(sum(amount_paise),0) INTO v_total FROM public.order_items WHERE order_id=v_order.id; END IF;
   PERFORM private.rpc_require(v_total>=(v_rules->>'wallet_minimum_order_paise')::bigint,'wallet_minimum_order_not_met');
   SELECT coalesce(sum(CASE WHEN p.purpose='order' AND p.method='wallet' THEN a.amount_paise WHEN p.purpose='refund' AND original.method='wallet' THEN -a.amount_paise ELSE 0 END),0)
     INTO v_used FROM public.payment_allocations a JOIN public.payments p ON p.id=a.payment_id LEFT JOIN public.payments original ON original.id=p.original_payment_id
     WHERE a.order_id=v_order.id AND p.status='succeeded';
   v_limit=greatest(floor(v_total::numeric*(v_rules->>'wallet_percent_bps')::integer/10000)::bigint-v_used,0);
   v_available=private.rpc_wallet_available(v_order.customer_id,v_order.branch_id,v_order.currency,v_order.id);
   PERFORM private.rpc_require(v_available>=(v_rules->>'wallet_minimum_balance_paise')::bigint AND v_amount<=least(v_limit,v_available,private.rpc_order_balance(v_order.id)),'wallet_limit_or_balance_exceeded','23514');
   IF v_action='reserve' THEN
     PERFORM private.rpc_require(v_order.customer_id=p_actor,'only_customer_can_authorize_wallet_reservation','42501');
     PERFORM private.rpc_require((v_policy->>'reservation_ttl_seconds')::integer BETWEEN 1 AND 3600,'policy_not_configured:wallet.reservation_ttl_seconds','55000');
     UPDATE public.orders SET wallet_limit_paise=v_limit,wallet_reserved_paise=v_amount,wallet_reserved_until=now()+make_interval(secs=>(v_policy->>'reservation_ttl_seconds')::integer),wallet_authorization_reference=gen_random_uuid()::text WHERE id=v_order.id RETURNING * INTO v_order;
     RETURN jsonb_build_object('order_id',v_order.id,'version',v_order.version,'reserved_paise',v_amount,'wallet_authorization_reference',v_order.wallet_authorization_reference,'expires_at',v_order.wallet_reserved_until,'branch_id',v_order.branch_id);
   END IF;
   PERFORM private.rpc_require(v_action='spend','invalid_wallet_action');
   PERFORM private.rpc_require(v_amount<=private.rpc_order_balance(v_order.id,true),'wallet_exceeds_invoice_due','23514');
   IF v_order.customer_id<>p_actor THEN
     PERFORM private.rpc_require(v_order.wallet_reserved_until>now() AND v_amount<=v_order.wallet_reserved_paise AND v_order.wallet_authorization_reference IS NOT NULL AND p_request->>'wallet_authorization_reference'=v_order.wallet_authorization_reference,'customer_wallet_approval_required','42501');
   END IF;
   INSERT INTO public.payments(customer_id,branch_id,order_id,purpose,method,status,amount_paise,currency,recorded_by,collection_source,verified_at,idempotency_key)
     VALUES(v_order.customer_id,v_order.branch_id,v_order.id,'order','wallet','succeeded',v_amount,v_order.currency,p_actor,'internal',now(),p_actor::text||':'||p_request_id::text) RETURNING id INTO v_id;
   UPDATE public.orders SET wallet_reserved_paise=0,wallet_reserved_until=NULL,wallet_authorization_reference=NULL WHERE id=v_order.id RETURNING * INTO v_order;
   PERFORM private.rpc_debit_wallet(v_order.customer_id,v_order.branch_id,v_order.currency,v_amount,v_order.id,v_id,p_actor,'Customer-authorized order payment',p_actor::text||':'||p_request_id::text);
   INSERT INTO public.payment_allocations(payment_id,order_id,amount_paise,allocation_type) VALUES(v_id,v_order.id,v_amount,'payment');
   PERFORM private.rpc_event(v_order.id,NULL,p_actor,p_request_id,'wallet_payment_recorded',NULL,'succeeded');
   RETURN jsonb_build_object('order_id',v_order.id,'payment_id',v_id,'amount_paise',v_amount,'version',v_order.version,'branch_id',v_order.branch_id);
 ELSIF p_operation='adjust_customer_wallet' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['customer_id','branch_id','balance_type','amount_paise','reason']);
   v_customer=(p_request->>'customer_id')::uuid;v_branch=(p_request->>'branch_id')::uuid;v_reason=private.rpc_reason(p_request->>'reason');v_balance_type=p_request->>'balance_type';
   PERFORM private.rpc_lock_customer(v_customer,v_branch);SELECT currency INTO v_currency FROM public.organization_settings WHERE singleton;
   PERFORM private.rpc_require(v_currency IS NOT NULL,'policy_not_configured:organization','55000');
   PERFORM private.rpc_require(v_amount<>0 AND v_balance_type IN ('wallet','wallet_dues'),'invalid_wallet_adjustment');
   IF v_balance_type='wallet' THEN
     PERFORM private.rpc_wallet_rules(v_branch);
     IF v_amount<0 THEN
       PERFORM private.rpc_debit_wallet(v_customer,v_branch,v_currency,-v_amount,NULL,NULL,p_actor,v_reason,p_actor::text||':'||p_request_id::text,'adjustment');
       RETURN jsonb_build_object('customer_id',v_customer,'branch_id',v_branch,'amount_paise',v_amount,'balance_type',v_balance_type);
     END IF;
   ELSE
     PERFORM private.rpc_require(v_amount>0,'dues_reduction_requires_settlement_or_source_reversal');
     SELECT credit_limit_paise INTO v_limit FROM public.customer_branches WHERE customer_id=v_customer AND branch_id=v_branch;
     PERFORM private.rpc_require(v_limit IS NOT NULL,'policy_not_configured:customer_credit_limit','55000');
     SELECT coalesce(sum(amount_paise),0) INTO v_total FROM public.customer_balance_entries WHERE customer_id=v_customer AND branch_id=v_branch AND balance_type='wallet_dues' AND currency=v_currency;
     PERFORM private.rpc_require(v_total+v_amount+private.rpc_credit_exposure(v_customer,v_branch)<=v_limit,'credit_limit_exceeded','23514');
   END IF;
   INSERT INTO public.customer_balance_entries(customer_id,branch_id,balance_type,entry_type,amount_paise,currency,description,recorded_by,reason,idempotency_key)
     VALUES(v_customer,v_branch,v_balance_type,CASE v_balance_type WHEN 'wallet_dues' THEN 'dues_charge' ELSE 'adjustment' END,v_amount,v_currency,'Authorized balance adjustment',p_actor,v_reason,p_actor::text||':'||p_request_id::text) RETURNING id INTO v_id;
   RETURN jsonb_build_object('entry_id',v_id,'customer_id',v_customer,'branch_id',v_branch,'balance_type',v_balance_type,'amount_paise',v_amount);
 ELSIF p_operation='settle_customer_wallet_dues' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['customer_id','branch_id','amount_paise']);
   v_customer=(p_request->>'customer_id')::uuid;v_branch=(p_request->>'branch_id')::uuid;PERFORM private.rpc_lock_customer(v_customer,v_branch);
   PERFORM private.rpc_wallet_rules(v_branch);v_policy=private.rpc_policy('wallet');
   PERFORM private.rpc_require(v_customer=p_actor OR v_policy->>'allow_staff_dues_settlement'='true','staff_dues_settlement_not_authorized','55000');
   SELECT currency INTO v_currency FROM public.organization_settings WHERE singleton;
   SELECT coalesce(sum(amount_paise),0) INTO v_due FROM public.customer_balance_entries WHERE customer_id=v_customer AND branch_id=v_branch AND balance_type='wallet_dues' AND currency=v_currency;
   PERFORM private.rpc_require(v_amount>0 AND v_amount<=v_due,'invalid_dues_settlement_amount');
   INSERT INTO public.payments(customer_id,branch_id,purpose,method,status,amount_paise,currency,recorded_by,collection_source,verified_at,idempotency_key)
     VALUES(v_customer,v_branch,'wallet_dues_settlement','wallet','succeeded',v_amount,v_currency,p_actor,'internal',now(),p_actor::text||':'||p_request_id::text) RETURNING id INTO v_id;
   PERFORM private.rpc_debit_wallet(v_customer,v_branch,v_currency,v_amount,NULL,v_id,p_actor,'Wallet dues settlement',p_actor::text||':'||p_request_id::text,'dues_settlement');
   INSERT INTO public.customer_balance_entries(customer_id,branch_id,balance_type,entry_type,amount_paise,currency,payment_id,description,recorded_by,reason,idempotency_key)
     VALUES(v_customer,v_branch,'wallet_dues','dues_settlement',-v_amount,v_currency,v_id,'Standalone wallet dues settled',p_actor,'Customer-authorized dues settlement',p_actor::text||':'||p_request_id::text||':dues');
   RETURN jsonb_build_object('payment_id',v_id,'customer_id',v_customer,'branch_id',v_branch,'amount_paise',v_amount,'remaining_dues_paise',v_due-v_amount);
 ELSIF p_operation='reconcile_rider_receipt' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['payment_id','reason']);v_reason=private.rpc_reason(p_request->>'reason');
   SELECT * INTO v_payment FROM public.payments WHERE id=(p_request->>'payment_id')::uuid;
   PERFORM private.rpc_lock_customer(v_payment.customer_id,v_payment.branch_id);
   SELECT * INTO v_payment FROM public.payments WHERE id=v_payment.id FOR UPDATE;
   PERFORM private.rpc_require(v_payment.status='succeeded' AND v_payment.collection_source='rider' AND v_payment.fulfillment_id IS NOT NULL AND v_payment.collected_by IS NOT NULL,'successful_rider_receipt_required');
   PERFORM private.rpc_require(v_payment.collected_by<>p_actor,'collector_cannot_reconcile_own_receipt','42501');
   PERFORM private.rpc_require(v_payment.reconciled_at IS NULL,'receipt_already_reconciled');
   UPDATE public.payments SET reconciled_by=p_actor,reconciled_at=now() WHERE id=v_payment.id;
   RETURN jsonb_build_object('payment_id',v_payment.id,'reconciled_at',now(),'branch_id',v_payment.branch_id);
 ELSIF p_operation='review_referral_reward' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['referral_id','action','qualifying_order_id','reason','expected_updated_at']);
   SELECT * INTO v_referral FROM public.referrals WHERE id=(p_request->>'referral_id')::uuid;
   PERFORM 1 FROM public.profiles WHERE id IN (v_referral.referrer_id,v_referral.referred_customer_id) ORDER BY id FOR UPDATE;
   SELECT * INTO v_referral FROM public.referrals WHERE id=v_referral.id FOR UPDATE;
   PERFORM private.rpc_require((p_request->>'expected_updated_at')::timestamptz=v_referral.updated_at,'stale_record_version','40001');
   PERFORM private.rpc_require(v_referral.status IN ('pending','qualified'),'referral_already_decided');v_reason=private.rpc_reason(p_request->>'reason');
   IF v_action='reject' THEN
     UPDATE public.referrals SET status='rejected',reviewed_by=p_actor,reviewed_at=now(),rejection_reason=v_reason,decision_note=v_reason WHERE id=v_referral.id;
     RETURN jsonb_build_object('referral_id',v_referral.id,'status','rejected','branch_id',v_referral.branch_id);
   END IF;
   PERFORM private.rpc_require(v_action='approve','invalid_referral_action');v_policy=private.rpc_policy('referrals');
   PERFORM private.rpc_require(v_policy->>'qualifying_order'='first_paid_completed_order' AND v_policy ?& ARRAY['minimum_order_total_paise','include_wallet_payments','reward_valid_days','reward_amount_paise'],'policy_not_configured:referrals','55000');
   SELECT * INTO v_order FROM public.orders WHERE id=(p_request->>'qualifying_order_id')::uuid AND customer_id=v_referral.referred_customer_id AND branch_id=v_referral.branch_id FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND v_order.processing_status='delivered' AND private.rpc_order_due(v_order.id)=0,'qualifying_paid_completed_order_required');
   SELECT sum(CASE document_type WHEN 'credit_note' THEN -total_paise ELSE total_paise END) INTO v_total FROM public.invoices WHERE order_id=v_order.id AND status='issued';
   PERFORM private.rpc_require(v_total>0 AND v_total>=(v_policy->>'minimum_order_total_paise')::bigint,'referral_order_minimum_not_met');
   PERFORM private.rpc_require(v_referral.expected_reward_paise=(v_policy->>'reward_amount_paise')::bigint,'referral_reward_policy_changed','55000');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.customer_id=v_order.customer_id AND o.processing_status='delivered' AND (o.created_at,o.id)<(v_order.created_at,v_order.id)
     AND EXISTS(SELECT 1 FROM public.invoices i WHERE i.order_id=o.id AND i.document_type='invoice' AND i.status='issued') AND private.rpc_order_due(o.id)=0),'earlier_qualifying_order_exists');
   IF v_policy->>'include_wallet_payments'='false' THEN
     SELECT coalesce(sum(CASE WHEN a.allocation_type='reversal' THEN -a.amount_paise ELSE a.amount_paise END),0) INTO v_amount FROM public.payment_allocations a JOIN public.payments p ON p.id=a.payment_id LEFT JOIN public.payments original ON original.id=p.original_payment_id WHERE a.order_id=v_order.id AND p.status='succeeded' AND (CASE WHEN p.purpose='refund' THEN original.method ELSE p.method END)<>'wallet';
     PERFORM private.rpc_require(v_amount>=v_total,'external_funding_required_for_referral');
   ELSE PERFORM private.rpc_require(v_policy->>'include_wallet_payments'='true','invalid_referral_funding_policy','55000'); END IF;
   PERFORM private.rpc_verified(v_referral.referrer_id);PERFORM private.rpc_verified(v_referral.referred_customer_id);
   SELECT referral_reward_destination INTO v_balance_type FROM public.organization_settings WHERE singleton;
   PERFORM private.rpc_require(v_balance_type IN ('wallet','referral_reward'),'policy_not_configured:referral_reward_destination','55000');
   IF v_balance_type='wallet' THEN PERFORM private.rpc_permission(v_referral.branch_id,'wallet','adjust'); END IF;
   IF v_policy->>'reward_valid_days' IS NOT NULL THEN
     PERFORM private.rpc_require((v_policy->>'reward_valid_days')::integer>0,'invalid_referral_expiry_policy','55000');v_expires=now()+make_interval(days=>(v_policy->>'reward_valid_days')::integer);
   END IF;
   INSERT INTO public.customer_balance_entries(customer_id,branch_id,balance_type,entry_type,amount_paise,currency,referral_id,expires_at,description,recorded_by,reason,idempotency_key)
     VALUES(v_referral.referrer_id,v_referral.branch_id,v_balance_type,'reward',v_referral.expected_reward_paise,v_order.currency,v_referral.id,v_expires,'Approved referral reward',p_actor,v_reason,p_actor::text||':'||p_request_id::text) RETURNING id INTO v_id;
   UPDATE public.referrals SET status='rewarded',qualifying_order_id=v_order.id,qualified_at=now(),rewarded_at=now(),reviewed_by=p_actor,reviewed_at=now(),decision_note=v_reason,reward_destination=v_balance_type,reward_credit_entry_id=v_id WHERE id=v_referral.id;
   RETURN jsonb_build_object('referral_id',v_referral.id,'entry_id',v_id,'status','rewarded','destination',v_balance_type,'amount_paise',v_referral.expected_reward_paise,'branch_id',v_referral.branch_id);
 END IF;
 PERFORM private.rpc_require(false,'unsupported_financial_operation');RETURN NULL;
END $function$;
CREATE OR REPLACE FUNCTION private.rpc_staff(p_operation text, p_request jsonb, p_actor uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_branch public.branches%ROWTYPE;v_att public.attendance_records%ROWTYPE;v_leave public.leave_requests%ROWTYPE;v_advance public.salary_advances%ROWTYPE;
 v_salary public.salary_statements%ROWTYPE;v_terms public.staff_terms%ROWTYPE;v_ent public.leave_entitlements%ROWTYPE;v_repayment public.salary_advance_repayments%ROWTYPE;
 v_policy jsonb;v_policy_type jsonb;v_action text=p_request->>'action';v_reason text;v_staff uuid;v_branch_id uuid;v_id uuid;
 v_date date;v_month date;v_end date;v_day date;v_day_status text;v_paid_holiday boolean;v_absence numeric=0;v_units numeric;v_leave_units numeric;v_leave_pay text;
 v_lat numeric;v_lon numeric;v_accuracy numeric;v_distance double precision;v_days numeric;v_used numeric;v_amount bigint;v_remaining bigint;v_emi bigint;
 v_absence_deduction bigint;v_advance_total bigint=0;v_snapshot jsonb;v_before jsonb;v_repayments jsonb='[]'::jsonb;v_delivered integer;
BEGIN
 IF p_operation='submit_attendance_punch' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['branch_id','action','latitude','longitude','accuracy_m']);
   v_branch_id=(p_request->>'branch_id')::uuid;v_staff=p_actor;v_policy=private.rpc_policy('attendance');
   SELECT * INTO v_branch FROM public.branches WHERE id=v_branch_id AND is_active FOR SHARE;PERFORM private.rpc_require(FOUND,'branch_unavailable');
   PERFORM 1 FROM public.profiles WHERE id=v_staff FOR UPDATE;
   v_lat=(p_request->>'latitude')::numeric;v_lon=(p_request->>'longitude')::numeric;v_accuracy=(p_request->>'accuracy_m')::numeric;
   PERFORM private.rpc_require(v_lat BETWEEN -90 AND 90 AND v_lon BETWEEN -180 AND 180 AND v_accuracy>=0,'invalid_punch_location');
   PERFORM private.rpc_require((v_policy->>'max_accuracy_m')::numeric>0 AND (v_policy->>'max_accuracy_m')::numeric<'Infinity'::numeric AND (v_policy->>'geofence_radius_m')::numeric>0 AND (v_policy->>'geofence_radius_m')::numeric<'Infinity'::numeric AND (v_policy->>'max_shift_hours')::numeric>0 AND (v_policy->>'max_shift_hours')::numeric<'Infinity'::numeric,'policy_not_configured:attendance','55000');
   PERFORM private.rpc_require(v_accuracy<=(v_policy->>'max_accuracy_m')::numeric,'punch_location_not_accurate');
   v_distance=6371008.8*acos(least(1::double precision,greatest(-1::double precision,sin(radians(v_branch.latitude::double precision))*sin(radians(v_lat::double precision))+cos(radians(v_branch.latitude::double precision))*cos(radians(v_lat::double precision))*cos(radians((v_lon-v_branch.longitude)::double precision)))));
   PERFORM private.rpc_require(v_distance<=(v_policy->>'geofence_radius_m')::numeric,'punch_outside_branch_geofence');
   v_date=(now() AT TIME ZONE v_branch.timezone)::date;
   IF v_action='in' THEN
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.attendance_records WHERE staff_id=v_staff AND punch_in_at IS NOT NULL AND punch_out_at IS NULL),'open_punch_exists','23514');
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.leave_requests WHERE staff_id=v_staff AND status='approved' AND v_date BETWEEN starts_on AND ends_on),'approved_leave_conflict');
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.attendance_records WHERE staff_id=v_staff AND attendance_date=v_date),'attendance_day_exists');
     INSERT INTO public.attendance_records(staff_id,branch_id,attendance_date,day_status,source,punch_in_at,punch_in_latitude,punch_in_longitude,punch_in_accuracy_m,punch_in_request_id,recorded_by)
       VALUES(v_staff,v_branch_id,v_date,'present','punch',now(),v_lat,v_lon,v_accuracy,p_request_id,p_actor) RETURNING * INTO v_att;
   ELSIF v_action='out' THEN
     SELECT * INTO v_att FROM public.attendance_records WHERE staff_id=v_staff AND punch_in_at IS NOT NULL AND punch_out_at IS NULL FOR UPDATE;
     PERFORM private.rpc_require(FOUND AND v_att.branch_id=v_branch_id,'matching_open_punch_required');
     PERFORM private.rpc_require(now()>v_att.punch_in_at AND now()-v_att.punch_in_at<=make_interval(secs=>((v_policy->>'max_shift_hours')::numeric*3600)::integer),'punch_requires_manual_review');
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.salary_statements WHERE staff_id=v_staff AND pay_month=date_trunc('month',v_att.attendance_date)::date AND status IN ('published','paid')),'payroll_period_locked','55000');
     UPDATE public.attendance_records SET punch_out_at=now(),punch_out_latitude=v_lat,punch_out_longitude=v_lon,punch_out_accuracy_m=v_accuracy,punch_out_request_id=p_request_id,recorded_by=p_actor WHERE id=v_att.id RETURNING * INTO v_att;
   ELSE PERFORM private.rpc_require(false,'invalid_punch_action'); END IF;
   RETURN jsonb_build_object('attendance_id',v_att.id,'attendance_date',v_att.attendance_date,'version',v_att.version,'branch_id',v_att.branch_id);
 ELSIF p_operation='record_attendance_day' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['staff_id','branch_id','attendance_date','day_status','punch_in_at','punch_out_at','reason','expected_version']);
   v_staff=(p_request->>'staff_id')::uuid;v_branch_id=(p_request->>'branch_id')::uuid;v_reason=private.rpc_reason(p_request->>'reason');
   PERFORM 1 FROM public.profiles WHERE id=v_staff FOR UPDATE;SELECT * INTO v_branch FROM public.branches WHERE id=v_branch_id FOR SHARE;
   PERFORM private.rpc_require(private.is_active_staff(v_staff,v_branch_id),'active_branch_staff_required');
   v_date=(p_request->>'attendance_date')::date;v_day_status=p_request->>'day_status';
   PERFORM private.rpc_require(isfinite(v_date) AND v_date<=(now() AT TIME ZONE v_branch.timezone)::date AND v_day_status IN ('present','absent','half_day','leave'),'invalid_attendance_day');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.salary_statements WHERE staff_id=v_staff AND pay_month=date_trunc('month',v_date)::date AND status IN ('published','paid')),'payroll_period_locked','55000');
   PERFORM private.rpc_require((v_day_status='leave')=EXISTS(SELECT 1 FROM public.leave_requests WHERE staff_id=v_staff AND status='approved' AND v_date BETWEEN starts_on AND ends_on),'approved_leave_attendance_conflict');
   IF v_day_status IN ('present','half_day') THEN
     PERFORM private.rpc_require((p_request->>'punch_in_at')::timestamptz<(p_request->>'punch_out_at')::timestamptz AND ((p_request->>'punch_in_at')::timestamptz AT TIME ZONE v_branch.timezone)::date=v_date AND (p_request->>'punch_out_at')::timestamptz<=now(),'valid_completed_manual_shift_required');
   ELSE PERFORM private.rpc_require(p_request->>'punch_in_at' IS NULL AND p_request->>'punch_out_at' IS NULL,'absent_leave_days_cannot_invent_punches'); END IF;
   SELECT * INTO v_att FROM public.attendance_records WHERE staff_id=v_staff AND attendance_date=v_date FOR UPDATE;
   IF FOUND THEN
     PERFORM private.rpc_version((p_request->>'expected_version')::bigint,v_att.version);
     v_before=jsonb_build_object('day_status',v_att.day_status,'punch_in_at',v_att.punch_in_at,'punch_out_at',v_att.punch_out_at);
     PERFORM private.rpc_require(v_att.branch_id=v_branch_id,'attendance_branch_mismatch');
     UPDATE public.attendance_records SET day_status=v_day_status,source='manual',punch_in_at=CASE WHEN v_day_status IN ('present','half_day') THEN (p_request->>'punch_in_at')::timestamptz ELSE punch_in_at END,punch_out_at=CASE WHEN v_day_status IN ('present','half_day') THEN (p_request->>'punch_out_at')::timestamptz ELSE punch_out_at END,recorded_by=p_actor,correction_reason=v_reason WHERE id=v_att.id RETURNING * INTO v_att;
   ELSE
     PERFORM private.rpc_require(p_request->>'expected_version' IS NULL,'attendance_record_missing','40001');
     INSERT INTO public.attendance_records(staff_id,branch_id,attendance_date,day_status,source,punch_in_at,punch_out_at,recorded_by,correction_reason)
       VALUES(v_staff,v_branch_id,v_date,v_day_status,'manual',(p_request->>'punch_in_at')::timestamptz,(p_request->>'punch_out_at')::timestamptz,p_actor,v_reason) RETURNING * INTO v_att;
   END IF;
   INSERT INTO private.audit_events(actor_id,action,entity_type,entity_id,branch_id,module,reason,before_snapshot,after_snapshot,request_id)
     VALUES(p_actor,'attendance_corrected','attendance_records',v_att.id,v_branch_id,'staff',v_reason,v_before,jsonb_build_object('day_status',v_att.day_status,'punch_in_at',v_att.punch_in_at,'punch_out_at',v_att.punch_out_at),p_request_id);
   RETURN jsonb_build_object('attendance_id',v_att.id,'version',v_att.version,'branch_id',v_branch_id);
 ELSIF p_operation='review_leave_request' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['leave_request_id','action','reason','expected_updated_at']);
   SELECT * INTO v_leave FROM public.leave_requests WHERE id=(p_request->>'leave_request_id')::uuid;
   PERFORM 1 FROM public.profiles WHERE id=v_leave.staff_id FOR UPDATE;
   SELECT * INTO v_leave FROM public.leave_requests WHERE id=v_leave.id FOR UPDATE;
   PERFORM private.rpc_require((p_request->>'expected_updated_at')::timestamptz=v_leave.updated_at,'stale_record_version','40001');v_reason=private.rpc_reason(p_request->>'reason');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.salary_statements s WHERE s.staff_id=v_leave.staff_id AND s.status IN ('published','paid') AND s.pay_month<=v_leave.ends_on AND (s.pay_month+interval '1 month')::date>v_leave.starts_on),'payroll_period_locked','55000');
   IF v_action='cancel' THEN
     PERFORM private.rpc_require(v_leave.status IN ('pending','approved'),'leave_not_cancellable');
     IF v_leave.staff_id=p_actor THEN PERFORM private.rpc_require(v_leave.status='pending','approved_leave_requires_staff_approval','42501'); END IF;
     UPDATE public.leave_requests SET status='cancelled',cancelled_by=p_actor,cancelled_at=now(),cancellation_reason=v_reason WHERE id=v_leave.id;
   ELSE
     PERFORM private.rpc_require(v_leave.status='pending' AND v_action IN ('approve','reject'),'invalid_leave_decision');
     PERFORM private.rpc_require(v_leave.staff_id<>p_actor,'self_approval_not_allowed','42501');
     IF v_action='approve' THEN
       v_policy=private.rpc_policy('leave');v_policy_type=v_policy->'types'->v_leave.leave_type;
       PERFORM private.rpc_require(v_policy->>'year_basis'='calendar' AND v_policy->>'count_mode'='calendar_days' AND v_policy ? 'allow_half_day' AND v_policy_type->>'pay_treatment'=v_leave.pay_treatment,'policy_not_configured:leave','55000');
       PERFORM private.rpc_require(extract(year FROM v_leave.starts_on)=extract(year FROM v_leave.ends_on),'split_leave_at_entitlement_year');
       v_days=v_leave.ends_on-v_leave.starts_on+1;
       PERFORM private.rpc_require(v_leave.requested_days=v_days OR (v_policy->>'allow_half_day'='true' AND v_days=1 AND v_leave.requested_days=0.5),'leave_day_count_mismatch');
       PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.attendance_records WHERE staff_id=v_leave.staff_id AND attendance_date BETWEEN v_leave.starts_on AND v_leave.ends_on AND day_status IN ('present','half_day')),'present_attendance_conflicts_with_leave');
       IF v_leave.pay_treatment='paid' THEN
         SELECT * INTO v_ent FROM public.leave_entitlements WHERE staff_id=v_leave.staff_id AND branch_id=v_leave.branch_id AND leave_type=v_leave.leave_type AND year=extract(year FROM v_leave.starts_on)::integer FOR UPDATE;
         PERFORM private.rpc_require(FOUND,'leave_entitlement_not_configured','55000');
         SELECT coalesce(sum(requested_days),0) INTO v_used FROM public.leave_requests WHERE staff_id=v_leave.staff_id AND leave_type=v_leave.leave_type AND pay_treatment='paid' AND status='approved' AND extract(year FROM starts_on)=v_ent.year;
         PERFORM private.rpc_require(v_used+v_leave.requested_days<=v_ent.allowance_days+v_ent.carry_forward_days+v_ent.adjustment_days,'leave_entitlement_exceeded','23514');
       END IF;
     END IF;
     UPDATE public.leave_requests SET status=CASE v_action WHEN 'approve' THEN 'approved' ELSE 'rejected' END,reviewed_by=p_actor,reviewed_at=now(),decision_reason=v_reason WHERE id=v_leave.id;
   END IF;
   RETURN jsonb_build_object('leave_request_id',v_leave.id,'status',CASE v_action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'cancelled' END,'branch_id',v_leave.branch_id);
 ELSIF p_operation='review_salary_advance' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['advance_id','action','approved_amount_paise','reason','disbursement_reference','expected_updated_at']);
   SELECT * INTO v_advance FROM public.salary_advances WHERE id=(p_request->>'advance_id')::uuid;
   PERFORM 1 FROM public.profiles WHERE id=v_advance.staff_id FOR UPDATE;SELECT * INTO v_advance FROM public.salary_advances WHERE id=v_advance.id FOR UPDATE;
   PERFORM private.rpc_require((p_request->>'expected_updated_at')::timestamptz=v_advance.updated_at,'stale_record_version','40001');v_reason=private.rpc_reason(p_request->>'reason');
   PERFORM private.rpc_require(v_advance.staff_id<>p_actor,'self_approval_or_disbursement_not_allowed','42501');
   IF v_action='approve' THEN
     v_policy=private.rpc_policy('advances');v_amount=(p_request->>'approved_amount_paise')::bigint;
     PERFORM private.rpc_require((v_policy->>'maximum_amount_paise')::bigint>0 AND jsonb_typeof(v_policy->'repayment_month_options')='array' AND v_policy->>'interest_bps'='0','policy_not_configured:advances','55000');
     PERFORM private.rpc_require(v_advance.status='pending' AND v_amount>0 AND v_amount<=least(v_advance.requested_amount_paise,(v_policy->>'maximum_amount_paise')::bigint)
       AND EXISTS(SELECT 1 FROM jsonb_array_elements(v_policy->'repayment_month_options') n WHERE n::text=v_advance.repayment_months::text),'advance_not_eligible_for_approval');
     UPDATE public.salary_advances SET status='approved',approved_amount_paise=v_amount,reviewed_by=p_actor,reviewed_at=now(),decision_reason=v_reason WHERE id=v_advance.id;
   ELSIF v_action='reject' THEN
     PERFORM private.rpc_require(v_advance.status='pending','advance_already_decided');UPDATE public.salary_advances SET status='rejected',reviewed_by=p_actor,reviewed_at=now(),decision_reason=v_reason WHERE id=v_advance.id;
   ELSIF v_action='disburse' THEN
     PERFORM private.rpc_require(v_advance.status='approved','approved_advance_required');PERFORM private.rpc_require(length(btrim(p_request->>'disbursement_reference')) BETWEEN 3 AND 120,'actual_disbursement_reference_required');
     UPDATE public.salary_advances SET status='disbursed',disbursed_at=now(),disbursement_reference=btrim(p_request->>'disbursement_reference') WHERE id=v_advance.id;
   ELSE PERFORM private.rpc_require(false,'invalid_advance_action'); END IF;
   RETURN jsonb_build_object('advance_id',v_advance.id,'status',CASE v_action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'disbursed' END,'branch_id',v_advance.branch_id,'bank_transfer_performed',false);
 ELSIF p_operation='publish_salary_statement' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['staff_id','branch_id','pay_month','incentives_paise','attendance_bonus_paise','allowance_paise','pf_deduction_paise','manual_deduction_paise','reason','expected_updated_at']);
   v_staff=(p_request->>'staff_id')::uuid;v_branch_id=(p_request->>'branch_id')::uuid;v_month=(p_request->>'pay_month')::date;v_end=(v_month+interval '1 month')::date;
   PERFORM private.rpc_require(extract(day FROM v_month)=1,'pay_month_must_start_on_first');v_reason=private.rpc_reason(p_request->>'reason');v_policy=private.rpc_policy('payroll');
   PERFORM private.rpc_require(v_policy->>'absence_basis'='calendar_days' AND v_policy->>'rounding'='half_up_paise' AND v_policy->>'mid_month_terms'='reject' AND v_policy->>'unrecorded_days' IN ('ignore','reject')
      AND v_policy ?& ARRAY['paid_holiday_overrides_unpaid_leave','allow_current_month'] AND v_policy->>'advance_repayment'='equal_installments' AND v_policy->>'advance_first_deduction'='month_after_disbursement','policy_not_configured:payroll','55000');
   PERFORM private.rpc_require(private.rpc_policy('advances')->>'interest_bps'='0','unsupported_advance_interest_policy','55000');
   SELECT * INTO v_branch FROM public.branches WHERE id=v_branch_id FOR SHARE;
   PERFORM private.rpc_require(v_month<date_trunc('month',now() AT TIME ZONE v_branch.timezone)::date OR (v_policy->>'allow_current_month'='true' AND v_month=date_trunc('month',now() AT TIME ZONE v_branch.timezone)::date),'payroll_month_not_closed');
   PERFORM 1 FROM public.profiles WHERE id=v_staff FOR UPDATE;
   PERFORM private.rpc_require(private.is_active_staff(v_staff,v_branch_id),'active_branch_staff_required');
   PERFORM pg_advisory_xact_lock(hashtextextended('payroll:'||v_staff::text||':'||v_month::text,0));
   SELECT * INTO v_salary FROM public.salary_statements WHERE staff_id=v_staff AND pay_month=v_month FOR UPDATE;
   IF FOUND THEN PERFORM private.rpc_require(v_salary.status='draft' AND v_salary.branch_id=v_branch_id AND (p_request->>'expected_updated_at')::timestamptz=v_salary.updated_at,'salary_already_published_or_stale','40001'); END IF;
   SELECT * INTO v_terms FROM public.staff_terms WHERE staff_id=v_staff AND branch_id=v_branch_id AND employment_status='active' AND joined_on<=v_month
     AND effective_from<=(v_month::timestamp AT TIME ZONE v_branch.timezone) AND (effective_until IS NULL OR effective_until>=(v_end::timestamp AT TIME ZONE v_branch.timezone)) FOR SHARE;
   PERFORM private.rpc_require(FOUND AND v_terms.base_salary_paise IS NOT NULL,'full_month_employment_terms_required','55000');
   PERFORM 1 FROM public.attendance_records WHERE staff_id=v_staff AND attendance_date>=v_month AND attendance_date<v_end ORDER BY id FOR SHARE;
   PERFORM 1 FROM public.leave_requests WHERE staff_id=v_staff AND starts_on<v_end AND ends_on>=v_month ORDER BY id FOR SHARE;
   FOR v_day IN SELECT generate_series(v_month::timestamp,(v_end-1)::timestamp,interval '1 day')::date LOOP
     SELECT day_status INTO v_day_status FROM public.attendance_records WHERE staff_id=v_staff AND branch_id=v_branch_id AND attendance_date=v_day;
     SELECT pay_treatment,CASE WHEN starts_on=ends_on THEN requested_days ELSE 1 END INTO v_leave_pay,v_leave_units FROM public.leave_requests WHERE staff_id=v_staff AND status='approved' AND v_day BETWEEN starts_on AND ends_on;
     SELECT is_paid INTO v_paid_holiday FROM public.company_holidays WHERE holiday_date=v_day AND (branch_id IS NULL OR branch_id=v_branch_id) ORDER BY branch_id NULLS LAST LIMIT 1;
     v_units=CASE v_day_status WHEN 'absent' THEN 1 WHEN 'half_day' THEN 0.5 ELSE 0 END;
     IF v_leave_pay='unpaid' THEN v_units=greatest(v_units,v_leave_units); END IF;
     IF coalesce(v_paid_holiday,false) AND v_policy->>'paid_holiday_overrides_unpaid_leave'='true' THEN v_units=0; END IF;
     IF v_day_status IS NULL AND v_leave_pay IS NULL AND v_paid_holiday IS NULL THEN PERFORM private.rpc_require(v_policy->>'unrecorded_days'='ignore','payroll_attendance_incomplete','55000'); END IF;
     v_absence=v_absence+v_units;
   END LOOP;
   v_absence_deduction=round(v_terms.base_salary_paise::numeric*v_absence/(v_end-v_month))::bigint;
   v_snapshot=jsonb_build_object('policy',v_policy,'policy_source','organization_settings.business_policies.payroll','absence_days',v_absence,'calendar_days',v_end-v_month,'reason',v_reason,'employment_terms_id',v_terms.id);
   v_id=coalesce(v_salary.id,gen_random_uuid());
   FOR v_advance IN SELECT * FROM public.salary_advances WHERE staff_id=v_staff AND branch_id=v_branch_id AND status='disbursed' AND date_trunc('month',disbursed_at AT TIME ZONE v_branch.timezone)::date<v_month ORDER BY id FOR UPDATE LOOP
     SELECT v_advance.approved_amount_paise-coalesce(sum(CASE WHEN reverses_repayment_id IS NULL THEN amount_paise ELSE -amount_paise END),0) INTO v_remaining FROM public.salary_advance_repayments WHERE advance_id=v_advance.id;
     v_emi=least(v_remaining,ceil(v_advance.approved_amount_paise::numeric/v_advance.repayment_months)::bigint);
     IF v_emi>0 THEN v_advance_total=v_advance_total+v_emi;v_repayments=v_repayments||jsonb_build_array(jsonb_build_object('advance_id',v_advance.id,'amount_paise',v_emi)); END IF;
   END LOOP;
   PERFORM private.rpc_require((p_request->>'incentives_paise')::bigint>=0 AND (p_request->>'attendance_bonus_paise')::bigint>=0 AND (p_request->>'allowance_paise')::bigint>=0 AND (p_request->>'pf_deduction_paise')::bigint>=0 AND (p_request->>'manual_deduction_paise')::bigint>=0,'explicit_nonnegative_payroll_components_required');
   SELECT count(DISTINCT order_id) INTO v_delivered FROM public.order_fulfillments WHERE assigned_staff_id=v_staff AND branch_id=v_branch_id AND type='delivery' AND status='completed' AND completed_at>=(v_month::timestamp AT TIME ZONE v_branch.timezone) AND completed_at<(v_end::timestamp AT TIME ZONE v_branch.timezone);
   IF v_salary.id IS NULL THEN
     INSERT INTO public.salary_statements(id,staff_id,branch_id,employment_terms_id,pay_month,base_pay_paise,incentives_paise,attendance_bonus_paise,pf_deduction_paise,advance_deduction_paise,allowance_paise,manual_deduction_paise,absence_deduction_paise,delivered_order_count,calculation_snapshot)
       VALUES(v_id,v_staff,v_branch_id,v_terms.id,v_month,v_terms.base_salary_paise,(p_request->>'incentives_paise')::bigint,(p_request->>'attendance_bonus_paise')::bigint,(p_request->>'pf_deduction_paise')::bigint,v_advance_total,(p_request->>'allowance_paise')::bigint,(p_request->>'manual_deduction_paise')::bigint,v_absence_deduction,v_delivered,v_snapshot);
   ELSE
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.salary_advance_repayments WHERE salary_statement_id=v_id),'draft_has_existing_advance_deductions','55000');
     UPDATE public.salary_statements SET employment_terms_id=v_terms.id,base_pay_paise=v_terms.base_salary_paise,incentives_paise=(p_request->>'incentives_paise')::bigint,attendance_bonus_paise=(p_request->>'attendance_bonus_paise')::bigint,pf_deduction_paise=(p_request->>'pf_deduction_paise')::bigint,advance_deduction_paise=v_advance_total,allowance_paise=(p_request->>'allowance_paise')::bigint,manual_deduction_paise=(p_request->>'manual_deduction_paise')::bigint,absence_deduction_paise=v_absence_deduction,delivered_order_count=v_delivered,calculation_snapshot=v_snapshot WHERE id=v_id;
   END IF;
   FOR v_policy_type IN SELECT value FROM jsonb_array_elements(v_repayments) LOOP
     INSERT INTO public.salary_advance_repayments(advance_id,staff_id,branch_id,salary_statement_id,amount_paise,repaid_at,method,reference)
       VALUES((v_policy_type->>'advance_id')::uuid,v_staff,v_branch_id,v_id,(v_policy_type->>'amount_paise')::bigint,now(),'payroll',v_id::text);
     UPDATE public.salary_advances a SET status='settled' WHERE a.id=(v_policy_type->>'advance_id')::uuid AND a.approved_amount_paise=(SELECT coalesce(sum(CASE WHEN reverses_repayment_id IS NULL THEN amount_paise ELSE -amount_paise END),0) FROM public.salary_advance_repayments WHERE advance_id=a.id);
   END LOOP;
   UPDATE public.salary_statements SET status='published',published_by=p_actor,published_at=now() WHERE id=v_id RETURNING * INTO v_salary;
   RETURN jsonb_build_object('salary_statement_id',v_id,'status','published','net_pay_paise',v_salary.net_pay_paise,'advance_deduction_paise',v_advance_total,'absence_deduction_paise',v_absence_deduction,'branch_id',v_branch_id);
 ELSIF p_operation='record_salary_payout' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['salary_statement_id','method','reference','reason','expected_updated_at']);
   SELECT * INTO v_salary FROM public.salary_statements WHERE id=(p_request->>'salary_statement_id')::uuid;
   PERFORM 1 FROM public.profiles WHERE id=v_salary.staff_id FOR UPDATE;SELECT * INTO v_salary FROM public.salary_statements WHERE id=v_salary.id FOR UPDATE;
   PERFORM private.rpc_require(v_salary.status='published' AND (p_request->>'expected_updated_at')::timestamptz=v_salary.updated_at,'published_salary_required_or_stale','40001');
   PERFORM private.rpc_require(v_salary.net_pay_paise>0,'zero_net_salary_requires_approved_accounting_treatment','55000');
   PERFORM private.rpc_require(p_request->>'method' IN ('cash','upi','bank_transfer') AND length(btrim(p_request->>'reference')) BETWEEN 3 AND 120,'actual_salary_payment_reference_required');v_reason=private.rpc_reason(p_request->>'reason');
   UPDATE public.salary_statements SET status='paid',credited_at=now(),paid_by=p_actor,payment_reference=btrim(p_request->>'reference') WHERE id=v_salary.id;
   INSERT INTO public.expenses(branch_id,title,category,amount_paise,expense_date,payee_name,description,status,requested_by,reviewed_by,reviewed_at,paid_by,paid_at,payment_method,payment_reference,salary_statement_id)
     VALUES(v_salary.branch_id,'Salary '||v_salary.pay_month::text,'salary',v_salary.net_pay_paise,current_date,(SELECT full_name FROM public.profiles WHERE id=v_salary.staff_id),v_reason,'paid',p_actor,p_actor,now(),p_actor,now(),p_request->>'method',btrim(p_request->>'reference'),v_salary.id) RETURNING id INTO v_id;
   RETURN jsonb_build_object('salary_statement_id',v_salary.id,'expense_id',v_id,'status','paid','amount_paise',v_salary.net_pay_paise,'branch_id',v_salary.branch_id,'bank_transfer_performed',false);
 ELSIF p_operation='record_salary_advance_repayment' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['advance_id','action','amount_paise','method','reference','reason','repayment_id','expected_updated_at']);
   SELECT * INTO v_advance FROM public.salary_advances WHERE id=(p_request->>'advance_id')::uuid;
   PERFORM 1 FROM public.profiles WHERE id=v_advance.staff_id FOR UPDATE;SELECT * INTO v_advance FROM public.salary_advances WHERE id=v_advance.id FOR UPDATE;
   PERFORM private.rpc_require((p_request->>'expected_updated_at')::timestamptz=v_advance.updated_at,'stale_record_version','40001');v_reason=private.rpc_reason(p_request->>'reason');
   PERFORM private.rpc_require(v_advance.status IN ('disbursed','settled'),'disbursed_advance_required');
   IF v_action='reverse' THEN
     SELECT * INTO v_repayment FROM public.salary_advance_repayments WHERE id=(p_request->>'repayment_id')::uuid AND advance_id=v_advance.id FOR UPDATE;
     PERFORM private.rpc_require(FOUND AND v_repayment.salary_statement_id IS NULL AND v_repayment.reverses_repayment_id IS NULL,'standalone_repayment_required_for_reversal');
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.salary_advance_repayments WHERE reverses_repayment_id=v_repayment.id),'repayment_already_reversed');
     INSERT INTO public.salary_advance_repayments(advance_id,staff_id,branch_id,amount_paise,repaid_at,method,reference,reverses_repayment_id)
       VALUES(v_advance.id,v_advance.staff_id,v_advance.branch_id,v_repayment.amount_paise,now(),'reversal',v_reason,v_repayment.id) RETURNING id INTO v_id;
   ELSE
     PERFORM private.rpc_require(v_action='record' AND p_request->>'method' IN ('cash','bank_transfer') AND length(btrim(p_request->>'reference')) BETWEEN 3 AND 120,'invalid_advance_repayment');v_amount=(p_request->>'amount_paise')::bigint;
     SELECT v_advance.approved_amount_paise-coalesce(sum(CASE WHEN reverses_repayment_id IS NULL THEN amount_paise ELSE -amount_paise END),0) INTO v_remaining FROM public.salary_advance_repayments WHERE advance_id=v_advance.id;
     PERFORM private.rpc_require(v_amount>0 AND v_amount<=v_remaining,'repayment_exceeds_remaining_advance','23514');
     INSERT INTO public.salary_advance_repayments(advance_id,staff_id,branch_id,amount_paise,repaid_at,method,reference)
       VALUES(v_advance.id,v_advance.staff_id,v_advance.branch_id,v_amount,now(),p_request->>'method',btrim(p_request->>'reference')) RETURNING id INTO v_id;
   END IF;
   SELECT v_advance.approved_amount_paise-coalesce(sum(CASE WHEN reverses_repayment_id IS NULL THEN amount_paise ELSE -amount_paise END),0) INTO v_remaining FROM public.salary_advance_repayments WHERE advance_id=v_advance.id;
   UPDATE public.salary_advances SET status=CASE WHEN v_remaining=0 THEN 'settled' ELSE 'disbursed' END WHERE id=v_advance.id;
   RETURN jsonb_build_object('repayment_id',v_id,'advance_id',v_advance.id,'remaining_paise',v_remaining,'branch_id',v_advance.branch_id);
 END IF;
 PERFORM private.rpc_require(false,'unsupported_staff_operation');RETURN NULL;
END $function$;
CREATE OR REPLACE FUNCTION private.rpc_orders(p_operation text, p_request jsonb, p_actor uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_order public.orders%ROWTYPE; v_f public.order_fulfillments%ROWTYPE; v_slot public.branch_booking_slots%ROWTYPE; v_branch public.branches%ROWTYPE;
 v_customer public.profiles%ROWTYPE; v_terms public.staff_terms%ROWTYPE; v_account uuid; v_id uuid; v_quote jsonb; v_item jsonb; v_old text; v_new text;
 v_action text=p_request->>'action'; v_reason text; v_customer_id uuid; v_staff uuid; v_count integer; v_policy jsonb; v_line public.order_items%ROWTYPE;
 v_sub bigint=0; v_discount bigint=0; v_tax bigint=0; v_amount bigint; v_quantity numeric; v_position integer; v_discount_used bigint=0;v_gross_seen bigint=0; v_number text;
 v_quote_request jsonb;v_new_address public.customer_addresses%ROWTYPE;v_address_id uuid;v_lines jsonb='[]'::jsonb; v_invoice public.invoices%ROWTYPE; v_settings public.organization_settings%ROWTYPE; v_contact jsonb; v_source text;
BEGIN
 IF p_operation='quote_order' THEN RETURN private.rpc_quote(p_request,p_actor);
 ELSIF p_operation='lookup_customer_for_order' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['branch_id','phone_e164']);
   PERFORM private.rpc_require(p_request->>'phone_e164' ~ '^\+[1-9][0-9]{7,14}$','invalid_phone');
   SELECT count(*) INTO v_count FROM public.profiles p JOIN public.customer_branches a ON a.customer_id=p.id
     WHERE a.branch_id=(p_request->>'branch_id')::uuid AND p.phone_e164=p_request->>'phone_e164' AND p.status='active' AND a.status='active';
   PERFORM private.rpc_require(v_count<=1,'ambiguous_customer_contact','23514');
   SELECT jsonb_build_object('customer_id',p.id,'full_name',p.full_name,'phone_e164',p.phone_e164,'email',p.email,'branch_id',a.branch_id,'segment',a.segment)
     INTO v_quote FROM public.profiles p JOIN public.customer_branches a ON a.customer_id=p.id
     WHERE a.branch_id=(p_request->>'branch_id')::uuid AND p.phone_e164=p_request->>'phone_e164' AND p.status='active' AND a.status='active';
   RETURN jsonb_build_object('customer',v_quote);
 ELSIF p_operation='place_order' THEN
   SELECT * INTO v_branch FROM public.branches WHERE id=(p_request->>'branch_id')::uuid FOR SHARE;
   PERFORM private.rpc_require(FOUND AND v_branch.is_active,'branch_unavailable','55000');
   v_quote_request=p_request;
   IF p_request ? 'new_customer' THEN
     PERFORM private.rpc_require(p_request->>'customer_id' IS NULL AND p_request->'contact' IS NULL,'new_customer_cannot_override_existing_customer');
     PERFORM private.rpc_keys(p_request->'new_customer',ARRAY['full_name','phone_e164','email']);
     PERFORM private.rpc_require(length(btrim(p_request->'new_customer'->>'full_name')) BETWEEN 2 AND 160 AND p_request->'new_customer'->>'phone_e164' ~ '^\+[1-9][0-9]{7,14}$','complete_new_customer_contact_required');
     PERFORM pg_advisory_xact_lock(hashtextextended('customer-contact:'||v_branch.id::text||':'||(p_request->'new_customer'->>'phone_e164'),0));
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.profiles p JOIN public.customer_branches a ON a.customer_id=p.id WHERE a.branch_id=v_branch.id AND p.phone_e164=p_request->'new_customer'->>'phone_e164' AND p.status='active'),'existing_customer_requires_customer_id');
     INSERT INTO public.profiles(full_name,phone_e164,email) VALUES(btrim(p_request->'new_customer'->>'full_name'),p_request->'new_customer'->>'phone_e164',p_request->'new_customer'->>'email') RETURNING id INTO v_customer_id;
     v_quote_request=(p_request-ARRAY['new_customer','new_address'])||jsonb_build_object('customer_id',v_customer_id);
     IF p_request->>'handover_mode'='doorstep' THEN
       PERFORM private.rpc_keys(p_request->'new_address',ARRAY['label','recipient_name','phone_e164','address_line','building','street','locality','city','state','postal_code','country_code','landmark','latitude','longitude']);
       v_new_address=jsonb_populate_record(NULL::public.customer_addresses,p_request->'new_address');
       INSERT INTO public.customer_addresses(customer_id,label,recipient_name,phone_e164,address_line,building,street,locality,city,state,postal_code,country_code,landmark,latitude,longitude,is_default,created_by,updated_by)
       VALUES(v_customer_id,v_new_address.label,v_new_address.recipient_name,v_new_address.phone_e164,v_new_address.address_line,coalesce(v_new_address.building,''),coalesce(v_new_address.street,''),v_new_address.locality,v_new_address.city,v_new_address.state,v_new_address.postal_code,v_new_address.country_code,v_new_address.landmark,v_new_address.latitude,v_new_address.longitude,true,p_actor,p_actor) RETURNING id INTO v_address_id;
       v_quote_request=v_quote_request||jsonb_build_object('address_id',v_address_id);
     END IF;
   ELSE v_customer_id=coalesce((p_request->>'customer_id')::uuid,p_actor); END IF;
   PERFORM 1 FROM public.profiles WHERE id=v_customer_id AND status='active' AND merged_into_profile_id IS NULL FOR UPDATE;
   PERFORM private.rpc_require(FOUND,'customer_unavailable','42501');
   INSERT INTO public.customer_branches(customer_id,branch_id,joined_on,created_by)
     VALUES(v_customer_id,v_branch.id,(now() AT TIME ZONE v_branch.timezone)::date,p_actor) ON CONFLICT(customer_id,branch_id) DO NOTHING;
   PERFORM private.rpc_lock_customer(v_customer_id,v_branch.id);
   v_quote=private.rpc_quote(v_quote_request,p_actor);
   SELECT id INTO v_account FROM public.customer_branches WHERE customer_id=v_customer_id AND branch_id=v_branch.id;
   SELECT * INTO v_customer FROM public.profiles WHERE id=v_customer_id;
   v_contact=p_request->'contact';
   IF v_contact IS NOT NULL THEN
     PERFORM private.rpc_keys(v_contact,ARRAY['full_name','phone_e164','email']);
     PERFORM private.rpc_require(v_customer_id=p_actor AND length(btrim(v_contact->>'full_name')) BETWEEN 2 AND 160 AND v_contact->>'phone_e164' ~ '^\+[1-9][0-9]{7,14}$','invalid_customer_contact');
   ELSE v_contact=jsonb_build_object('full_name',v_customer.full_name,'phone_e164',v_customer.phone_e164,'email',v_customer.email); END IF;
   PERFORM private.rpc_require(length(btrim(v_contact->>'full_name'))>=2 AND v_contact->>'phone_e164' ~ '^\+[1-9][0-9]{7,14}$','customer_contact_required');
   PERFORM private.rpc_require((p_request->>'bag_count')::integer BETWEEN 1 AND 1000,'invalid_bag_count');
   v_source=p_request->>'source_application'; PERFORM private.rpc_require(v_source IN ('customer','partner','website','admin','crm'),'source_application_required');
   v_id=gen_random_uuid();
   INSERT INTO public.orders(id,order_number,customer_id,branch_id,customer_branch_account_id,created_by,source_application,handover_mode,customer_snapshot,pickup_address_snapshot,delivery_address_snapshot,branch_snapshot,instructions,expected_ready_at,requested_ready_at,coupon_id,coupon_snapshot,currency,bag_count,manual_discount_type,manual_discount_amount_paise,manual_discount_rate_bps,manual_discount_reason,manual_discount_authorized_by)
   VALUES(v_id,'ZP-'||replace(v_id::text,'-',''),v_customer_id,v_branch.id,v_account,p_actor,v_source,p_request->>'handover_mode',v_contact,
     v_quote->'address_snapshot',v_quote->'address_snapshot',jsonb_build_object('id',v_branch.id,'code',v_branch.code,'name',v_branch.name,'address',v_branch.address,'phone_e164',v_branch.phone_e164,'gstin',v_branch.gstin),coalesce(p_request->>'instructions',''),
     coalesce((p_request->>'requested_ready_at')::timestamptz,(v_quote->>'earliest_ready_at')::timestamptz),(p_request->>'requested_ready_at')::timestamptz,(v_quote->'coupon'->>'id')::uuid,v_quote->'coupon',v_quote->>'currency',(p_request->>'bag_count')::integer,
     p_request->>'manual_discount_type',(p_request->>'manual_discount_amount_paise')::bigint,(p_request->>'manual_discount_rate_bps')::integer,p_request->>'manual_discount_reason',CASE WHEN p_request->>'manual_discount_type' IS NOT NULL THEN p_actor END);
   FOR v_item IN SELECT value FROM jsonb_array_elements(v_quote->'items') LOOP
     INSERT INTO public.order_items(order_id,service_id,line_type,description,service_code_snapshot,billing_unit,estimated_quantity,unit_price_paise,tax_rate_bps,amount_paise,position,minimum_quantity_snapshot)
     VALUES(v_id,(v_item->>'service_id')::uuid,v_item->>'line_type',v_item->>'description',v_item->>'code',v_item->>'billing_unit',(v_item->>'quantity')::numeric,(v_item->>'unit_price_paise')::bigint,(v_item->>'tax_rate_bps')::integer,(v_item->>'amount_paise')::bigint,(v_item->>'position')::integer,coalesce((v_item->>'minimum_quantity_snapshot')::numeric,0));
   END LOOP;
   SELECT coalesce(max(position),0)+1 INTO v_position FROM public.order_items WHERE order_id=v_id;
   IF (v_quote->>'discount_paise')::bigint>0 THEN
     INSERT INTO public.order_items(order_id,line_type,description,estimated_quantity,unit_price_paise,tax_rate_bps,amount_paise,position) VALUES(v_id,'discount','Order discount',1,0,0,-(v_quote->>'discount_paise')::bigint,v_position);v_position=v_position+1;
   END IF;
   IF (v_quote->>'tax_paise')::bigint>0 THEN
     INSERT INTO public.order_items(order_id,line_type,description,estimated_quantity,unit_price_paise,tax_rate_bps,amount_paise,position) VALUES(v_id,'tax','Tax',1,0,0,(v_quote->>'tax_paise')::bigint,v_position);
   END IF;
   INSERT INTO public.order_fulfillments(order_id,branch_id,type,attempt_number,booking_slot_id,scheduled_start,scheduled_end)
     VALUES(v_id,v_branch.id,CASE p_request->>'handover_mode' WHEN 'doorstep' THEN 'pickup' ELSE 'counter_drop_off' END,1,(v_quote->>'booking_slot_id')::uuid,(v_quote->>'scheduled_start')::timestamptz,(v_quote->>'scheduled_end')::timestamptz);
   PERFORM private.rpc_event(v_id,NULL,p_actor,p_request_id,'order_placed',NULL,'placed');
   RETURN jsonb_build_object('order_id',v_id,'order_number','ZP-'||replace(v_id::text,'-',''),'version',1,'total_paise',(v_quote->>'total_paise')::bigint);
 ELSIF p_operation='assign_order_fulfillment' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['order_id','fulfillment_id','type','booking_slot_id','assigned_staff_id','expected_order_version','expected_version','expected_assignment_version','reason']);
   SELECT * INTO v_order FROM public.orders WHERE id=(p_request->>'order_id')::uuid;
   PERFORM private.rpc_lock_customer(v_order.customer_id,v_order.branch_id);
   SELECT * INTO v_order FROM public.orders WHERE id=v_order.id FOR UPDATE;
   PERFORM private.rpc_version((p_request->>'expected_order_version')::bigint,v_order.version);
   SELECT * INTO v_branch FROM public.branches WHERE id=v_order.branch_id FOR SHARE;
   PERFORM private.rpc_require(v_branch.is_active AND v_order.handover_mode='doorstep' AND v_order.processing_status<>'cancelled','order_not_assignable');
   v_new=p_request->>'type';v_staff=(p_request->>'assigned_staff_id')::uuid;
   PERFORM 1 FROM public.profiles WHERE id=v_staff FOR UPDATE;
   SELECT * INTO v_terms FROM public.staff_terms WHERE staff_id=v_staff AND branch_id=v_order.branch_id AND employment_status='active' AND effective_from<=now() AND (effective_until IS NULL OR effective_until>now()) FOR SHARE;
   PERFORM private.rpc_require(FOUND AND v_terms.rider_availability='available' AND v_terms.rider_capacity IS NOT NULL AND private.is_active_staff(v_staff,v_order.branch_id),'rider_unavailable');
   PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.role_assignments m JOIN public.role_permissions g ON g.role_id=m.role_id WHERE m.profile_id=v_staff AND m.branch_id=v_order.branch_id AND m.is_active AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now()) AND g.workspace='partner' AND g.module='delivery' AND g.action='manage'),'rider_delivery_permission_required');
   PERFORM private.rpc_require((v_new='pickup' AND v_order.processing_status IN ('placed','confirmed','scheduled')) OR (v_new='delivery' AND v_order.processing_status IN ('ready','out_for_delivery')),'invalid_assignment_stage');
   SELECT * INTO v_f FROM public.order_fulfillments WHERE id=(p_request->>'fulfillment_id')::uuid AND order_id=v_order.id AND type=v_new FOR UPDATE;
   IF p_request->>'fulfillment_id' IS NOT NULL THEN
     PERFORM private.rpc_require(FOUND AND v_f.status IN ('pending','accepted') AND v_f.customer_handover_at IS NULL,'fulfillment_not_reassignable');
     PERFORM private.rpc_version((p_request->>'expected_version')::bigint,v_f.version);
     PERFORM private.rpc_require((p_request->>'expected_assignment_version')::bigint=v_f.assignment_version,'stale_assignment_version','40001');
   ELSE PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.order_fulfillments WHERE order_id=v_order.id AND type=v_new AND status IN ('pending','accepted','on_the_way','arrived','customer_handover')),'active_fulfillment_exists','23514'); END IF;
   SELECT * INTO v_slot FROM public.branch_booking_slots WHERE id=(p_request->>'booking_slot_id')::uuid AND branch_id=v_order.branch_id AND fulfillment_type=v_new FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND v_slot.is_active AND v_slot.cutoff_at>now() AND v_slot.starts_at>now(),'dispatch_slot_unavailable');
   PERFORM private.rpc_require(v_branch.dispatch_horizon_days IS NOT NULL,'policy_not_configured:branch.dispatch_horizon_days','55000');
   PERFORM private.rpc_require((v_slot.starts_at AT TIME ZONE v_branch.timezone)::date<=(now() AT TIME ZONE v_branch.timezone)::date+v_branch.dispatch_horizon_days,'dispatch_horizon_exceeded');
   PERFORM private.rpc_business_hours(v_branch,v_slot.starts_at,v_slot.ends_at);
   SELECT count(*) INTO v_count FROM public.order_fulfillments WHERE assigned_staff_id=v_staff AND status IN ('pending','accepted','on_the_way','arrived','customer_handover') AND id IS DISTINCT FROM v_f.id;
   PERFORM private.rpc_require(v_count<v_terms.rider_capacity,'rider_capacity_exceeded','23514');
   SELECT count(*) INTO v_count FROM public.order_fulfillments WHERE booking_slot_id=v_slot.id AND status NOT IN ('cancelled','rejected','failed','rescheduled') AND id IS DISTINCT FROM v_f.id;
   PERFORM private.rpc_require(v_count<v_slot.capacity,'dispatch_slot_full','23514');
   IF v_f.id IS NULL THEN
     INSERT INTO public.order_fulfillments(order_id,branch_id,type,attempt_number,booking_slot_id,scheduled_start,scheduled_end,assigned_staff_id)
       VALUES(v_order.id,v_order.branch_id,v_new,(SELECT coalesce(max(attempt_number),0)+1 FROM public.order_fulfillments WHERE order_id=v_order.id AND type=v_new),v_slot.id,v_slot.starts_at,v_slot.ends_at,v_staff) RETURNING * INTO v_f;
   ELSE
     v_reason=private.rpc_reason(p_request->>'reason');
     UPDATE public.order_fulfillments SET assigned_staff_id=v_staff,assignment_version=assignment_version+1,status='pending',rider_response_status='pending',responded_at=NULL,response_reason=NULL,accepted_at=NULL,arrived_at=NULL,booking_slot_id=v_slot.id,scheduled_start=v_slot.starts_at,scheduled_end=v_slot.ends_at WHERE id=v_f.id RETURNING * INTO v_f;
   END IF;
   PERFORM private.rpc_event(v_order.id,v_f.id,p_actor,p_request_id,'fulfillment_assigned',NULL,'pending',jsonb_build_object('scheduled_start',v_slot.starts_at));
   RETURN jsonb_build_object('fulfillment_id',v_f.id,'version',v_f.version,'assignment_version',v_f.assignment_version,'branch_id',v_order.branch_id);
 ELSIF p_operation='update_order_fulfillment' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['fulfillment_id','action','expected_version','expected_assignment_version','reason','booking_slot_id','confirmed_bag_count','confirmed_garment_count','confirmed_items','evidence_attachment_id']);
   SELECT o.* INTO v_order FROM public.orders o JOIN public.order_fulfillments f ON f.order_id=o.id WHERE f.id=(p_request->>'fulfillment_id')::uuid;
   PERFORM private.rpc_lock_customer(v_order.customer_id,v_order.branch_id);
   SELECT * INTO v_order FROM public.orders WHERE id=v_order.id FOR UPDATE;
   SELECT * INTO v_f FROM public.order_fulfillments WHERE id=(p_request->>'fulfillment_id')::uuid FOR UPDATE;
   PERFORM private.rpc_authorize(p_operation,p_request,p_actor);
   PERFORM private.rpc_version((p_request->>'expected_version')::bigint,v_f.version);
   PERFORM private.rpc_require((p_request->>'expected_assignment_version')::bigint=v_f.assignment_version,'stale_assignment_version','40001');
   PERFORM private.rpc_require(v_f.type IN ('pickup','delivery') AND v_order.processing_status<>'cancelled' AND v_f.completed_at IS NULL,'fulfillment_unavailable');
   v_old=v_f.status;
   CASE v_action
   WHEN 'accept' THEN
     PERFORM private.rpc_require(v_f.status='pending' AND v_f.assigned_staff_id IS NOT NULL,'accept_requires_pending_assignment');
     UPDATE public.order_fulfillments SET status='accepted',rider_response_status='accepted',responded_at=now(),accepted_at=now() WHERE id=v_f.id;
   WHEN 'reject' THEN
     v_reason=private.rpc_reason(p_request->>'reason');PERFORM private.rpc_require(v_f.status='pending','reject_requires_pending_assignment');
     UPDATE public.order_fulfillments SET status='rejected',rider_response_status='rejected',responded_at=now(),response_reason=v_reason,outcome_reason=v_reason WHERE id=v_f.id;
   WHEN 'start' THEN
     PERFORM private.rpc_require(v_f.status='accepted' AND v_f.scheduled_start<=now(),'route_not_ready_to_start');
     UPDATE public.order_fulfillments SET status='on_the_way' WHERE id=v_f.id;
     IF v_f.type='delivery' THEN PERFORM private.rpc_require(v_order.processing_status IN ('ready','out_for_delivery'),'delivery_requires_ready_order'); UPDATE public.orders SET processing_status='out_for_delivery' WHERE id=v_order.id; END IF;
   WHEN 'arrive' THEN
     PERFORM private.rpc_require(v_f.status='on_the_way','arrival_requires_started_route');UPDATE public.order_fulfillments SET status='arrived',arrived_at=now() WHERE id=v_f.id;
   WHEN 'fail' THEN
     v_reason=private.rpc_reason(p_request->>'reason');PERFORM private.rpc_require(v_f.status IN ('pending','accepted','on_the_way','arrived') AND v_f.customer_handover_at IS NULL,'verified_handover_cannot_fail');
     UPDATE public.order_fulfillments SET status='failed',outcome_reason=v_reason WHERE id=v_f.id;
   WHEN 'reschedule' THEN
     v_reason=private.rpc_reason(p_request->>'reason');PERFORM private.rpc_require(v_f.status IN ('pending','accepted','on_the_way','arrived') AND v_f.customer_handover_at IS NULL,'verified_handover_cannot_reschedule');
     SELECT * INTO v_branch FROM public.branches WHERE id=v_order.branch_id FOR SHARE;
     SELECT * INTO v_slot FROM public.branch_booking_slots WHERE id=(p_request->>'booking_slot_id')::uuid AND branch_id=v_order.branch_id AND fulfillment_type=v_f.type FOR UPDATE;
     PERFORM private.rpc_require(FOUND AND v_slot.is_active AND v_slot.starts_at>now() AND v_slot.cutoff_at>now(),'reschedule_slot_unavailable');
     PERFORM private.rpc_require(v_branch.dispatch_horizon_days IS NOT NULL AND (v_slot.starts_at AT TIME ZONE v_branch.timezone)::date<=(now() AT TIME ZONE v_branch.timezone)::date+v_branch.dispatch_horizon_days,'dispatch_horizon_unavailable','55000');
     PERFORM private.rpc_business_hours(v_branch,v_slot.starts_at,v_slot.ends_at);
     SELECT count(*) INTO v_count FROM public.order_fulfillments WHERE booking_slot_id=v_slot.id AND status NOT IN ('cancelled','rejected','failed','rescheduled') AND id<>v_f.id;
     PERFORM private.rpc_require(v_count<v_slot.capacity,'reschedule_slot_full','23514');
     UPDATE public.order_fulfillments SET status='rescheduled',outcome_reason=v_reason WHERE id=v_f.id;
     INSERT INTO public.order_fulfillments(order_id,branch_id,type,attempt_number,booking_slot_id,scheduled_start,scheduled_end,replaces_fulfillment_id)
       VALUES(v_order.id,v_order.branch_id,v_f.type,(SELECT max(attempt_number)+1 FROM public.order_fulfillments WHERE order_id=v_order.id AND type=v_f.type),v_slot.id,v_slot.starts_at,v_slot.ends_at,v_f.id) RETURNING id INTO v_id;
   WHEN 'confirm_handover' THEN
     PERFORM private.rpc_require(v_f.status='arrived' AND v_f.assigned_staff_id IS NOT NULL,'arrival_required');
     PERFORM private.rpc_require((p_request->>'confirmed_bag_count')::integer=v_order.bag_count AND (p_request->>'confirmed_garment_count')::integer>=0,'item_counts_required');
     PERFORM private.rpc_require(jsonb_typeof(p_request->'confirmed_items')='array' AND jsonb_array_length(p_request->'confirmed_items')>0,'confirmed_items_required');
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_request->'confirmed_items') x GROUP BY x->>'order_item_id' HAVING count(*)<>1),'duplicate_confirmed_item');
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_request->'confirmed_items') x WHERE jsonb_typeof(x)<>'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(x) k WHERE k NOT IN ('order_item_id','quantity'))),'invalid_confirmed_item');
     PERFORM 1 FROM public.order_items WHERE order_id=v_order.id ORDER BY id FOR SHARE;
     PERFORM private.rpc_require(NOT EXISTS(
       SELECT 1 FROM public.order_items i FULL JOIN jsonb_array_elements(p_request->'confirmed_items') x ON (x->>'order_item_id')::uuid=i.id
       WHERE (i.order_id=v_order.id AND i.line_type IN ('service','garment','add_on','packaging')) OR x IS NOT NULL
       GROUP BY i.id,i.order_id,i.line_type,i.actual_quantity,i.estimated_quantity,x
       HAVING i.id IS NULL OR i.order_id<>v_order.id OR i.line_type NOT IN ('service','garment','add_on','packaging') OR x IS NULL
         OR (x->>'quantity')::numeric IS DISTINCT FROM coalesce(i.actual_quantity,i.estimated_quantity)
     ),'item_confirmation_must_match_current_order');
     PERFORM private.rpc_require((p_request->>'confirmed_garment_count')::integer=(SELECT coalesce(sum(garment_count),0) FROM public.order_items WHERE order_id=v_order.id),'garment_count_mismatch');
     PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.order_attachments a JOIN storage.objects s ON s.bucket_id='order-evidence' AND s.name=a.storage_path
       WHERE a.id=(p_request->>'evidence_attachment_id')::uuid AND a.fulfillment_id=v_f.id AND a.order_id=v_order.id AND a.uploaded_by=v_f.assigned_staff_id
         AND a.source='camera' AND a.captured_at IS NOT NULL AND a.captured_at>=v_f.accepted_at AND a.captured_at<=now()
         AND a.purpose=CASE v_f.type WHEN 'pickup' THEN 'pickup_photo' ELSE 'order_evidence' END
         AND a.status='approved' AND a.verified_at IS NOT NULL),'approved_camera_evidence_required','55000');
     IF v_f.type='delivery' THEN PERFORM private.rpc_allow_due_handover(v_order.id,p_request->>'reason'); END IF;
     UPDATE public.order_fulfillments SET status='customer_handover',customer_handover_at=now(),
       confirmed_bag_count=(p_request->>'confirmed_bag_count')::integer,confirmed_garment_count=(p_request->>'confirmed_garment_count')::integer,
       confirmation_snapshot=jsonb_build_object('method','photo_and_item_confirmation','items',p_request->'confirmed_items','evidence_attachment_id',p_request->>'evidence_attachment_id','confirmed_by',p_actor,'assignment_version',v_f.assignment_version)
       WHERE id=v_f.id;
   WHEN 'branch_receive' THEN
     PERFORM private.rpc_require(v_f.type='pickup' AND v_f.status='customer_handover' AND v_f.customer_handover_at IS NOT NULL,'confirmed_pickup_handover_required','55000');
     PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.order_attachments a JOIN storage.objects s ON s.bucket_id='order-evidence' AND s.name=a.storage_path WHERE a.fulfillment_id=v_f.id AND a.purpose='pickup_photo' AND a.source='camera' AND a.status='approved' AND a.verified_at IS NOT NULL),'verified_pickup_photo_required','55000');
     UPDATE public.order_fulfillments SET status='completed',branch_received_at=now(),completed_at=now() WHERE id=v_f.id;
     UPDATE public.orders SET processing_status='received' WHERE id=v_order.id;
   WHEN 'complete' THEN
     PERFORM private.rpc_require(v_f.type='delivery' AND v_f.status='customer_handover' AND v_f.customer_handover_at IS NOT NULL,'confirmed_customer_handover_required','55000');
     PERFORM private.rpc_allow_due_handover(v_order.id,p_request->>'reason');
     UPDATE public.order_fulfillments SET status='completed',completed_at=now() WHERE id=v_f.id;
     UPDATE public.orders SET processing_status='delivered' WHERE id=v_order.id;
   ELSE PERFORM private.rpc_require(false,'invalid_fulfillment_action'); END CASE;
   SELECT * INTO v_f FROM public.order_fulfillments WHERE id=v_f.id;
   PERFORM private.rpc_event(v_order.id,v_f.id,p_actor,p_request_id,'fulfillment_'||v_action,v_old,v_f.status,jsonb_build_object('replacement_id',v_id));
   RETURN jsonb_build_object('fulfillment_id',v_f.id,'status',v_f.status,'version',v_f.version,'assignment_version',v_f.assignment_version,'replacement_id',v_id,'branch_id',v_order.branch_id);
 ELSIF p_operation='update_order_processing' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['order_id','action','expected_version','reason','counter_handover_confirmed']);
   SELECT * INTO v_order FROM public.orders WHERE id=(p_request->>'order_id')::uuid;
   PERFORM private.rpc_lock_customer(v_order.customer_id,v_order.branch_id);
   SELECT * INTO v_order FROM public.orders WHERE id=v_order.id FOR UPDATE;
   PERFORM private.rpc_version((p_request->>'expected_version')::bigint,v_order.version);v_old=v_order.processing_status;
   CASE v_action
   WHEN 'confirm' THEN PERFORM private.rpc_require(v_old='placed','invalid_processing_transition');v_new='confirmed';
   WHEN 'receive' THEN
     PERFORM private.rpc_require(v_order.handover_mode='counter' AND v_old IN ('placed','confirmed'),'counter_receipt_required');v_new='received';
     UPDATE public.order_fulfillments SET status='completed',completed_at=now() WHERE order_id=v_order.id AND type='counter_drop_off' AND status='pending';
   WHEN 'start_cleaning' THEN PERFORM private.rpc_require(v_old='received','invalid_processing_transition');v_new='cleaning';
   WHEN 'quality_check' THEN PERFORM private.rpc_require(v_old='cleaning','invalid_processing_transition');v_new='quality_check';
   WHEN 'ready' THEN PERFORM private.rpc_require(v_old='quality_check','invalid_processing_transition');v_new='ready';
   WHEN 'dispatch' THEN
     PERFORM private.rpc_require(v_order.handover_mode='doorstep' AND v_old='ready' AND EXISTS(SELECT 1 FROM public.order_fulfillments WHERE order_id=v_order.id AND type='delivery' AND status IN ('on_the_way','arrived','customer_handover')),'active_delivery_required');v_new='out_for_delivery';
   WHEN 'complete_counter' THEN
     PERFORM private.rpc_require(v_order.handover_mode='counter' AND v_old='ready' AND p_request->>'counter_handover_confirmed'='true','counter_handover_confirmation_required');
     PERFORM private.rpc_allow_due_handover(v_order.id,p_request->>'reason');v_new='delivered';
     INSERT INTO public.order_fulfillments(order_id,branch_id,type,attempt_number,scheduled_start,scheduled_end,status,completed_at)
       VALUES(v_order.id,v_order.branch_id,'counter_collection',1,now(),now()+interval '1 second','completed',now());
   WHEN 'cancel' THEN
     v_reason=private.rpc_reason(p_request->>'reason');SELECT cancellation_refund_policy INTO v_policy FROM public.organization_settings WHERE singleton;
     PERFORM private.rpc_require(jsonb_typeof(v_policy)='object' AND jsonb_typeof(v_policy->'allowed_statuses')='array','policy_not_configured:cancellation','55000');
     PERFORM private.rpc_require(v_policy->>'refund_mode'='manual','automatic_refund_service_not_available','55000');
     PERFORM private.rpc_require(v_old IN ('placed','confirmed','scheduled') AND v_policy->'allowed_statuses' ? v_old AND NOT EXISTS(SELECT 1 FROM public.order_fulfillments WHERE order_id=v_order.id AND customer_handover_at IS NOT NULL),'order_cannot_be_cancelled');
     FOR v_invoice IN SELECT * FROM public.invoices WHERE order_id=v_order.id AND status='issued' AND document_type='invoice' ORDER BY id FOR UPDATE LOOP
       IF v_invoice.total_paise>coalesce((SELECT sum(total_paise) FROM public.invoices WHERE related_invoice_id=v_invoice.id AND status='issued' AND document_type='credit_note'),0) THEN PERFORM private.rpc_full_credit_note(v_invoice.id,p_actor,v_reason); END IF;
     END LOOP;
     UPDATE public.invoices SET status='void',voided_at=now(),voided_by=p_actor,void_reason=v_reason WHERE order_id=v_order.id AND status='draft';
     UPDATE public.order_fulfillments SET status='cancelled',outcome_reason=v_reason WHERE order_id=v_order.id AND status IN ('pending','accepted','on_the_way','arrived');
     UPDATE public.orders SET cancelled_at=now(),cancellation_reason=v_reason,wallet_reserved_paise=0,wallet_reserved_until=NULL WHERE id=v_order.id;v_new='cancelled';
   ELSE PERFORM private.rpc_require(false,'invalid_processing_action'); END CASE;
   UPDATE public.orders SET processing_status=v_new WHERE id=v_order.id RETURNING * INTO v_order;
   PERFORM private.rpc_event(v_order.id,NULL,p_actor,p_request_id,'processing_'||v_action,v_old,v_new);
   RETURN jsonb_build_object('order_id',v_order.id,'status',v_new,'version',v_order.version,'branch_id',v_order.branch_id,'refund_handling',CASE WHEN v_action='cancel' THEN 'separate_manual_refund_required_if_paid' END);
 ELSIF p_operation='finalize_order_invoice' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['order_id','action','expected_version','quantities','reason','invoice_id']);
   SELECT * INTO v_order FROM public.orders WHERE id=(p_request->>'order_id')::uuid;
   PERFORM private.rpc_lock_customer(v_order.customer_id,v_order.branch_id);
   SELECT * INTO v_order FROM public.orders WHERE id=v_order.id FOR UPDATE;
   PERFORM private.rpc_version((p_request->>'expected_version')::bigint,v_order.version);
   IF v_action='full_credit_note' THEN
     PERFORM private.rpc_permission(v_order.branch_id,'payments','refund');v_reason=private.rpc_reason(p_request->>'reason');
     PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.invoices WHERE id=(p_request->>'invoice_id')::uuid AND order_id=v_order.id),'invoice_unavailable','42501');
     v_id=private.rpc_full_credit_note((p_request->>'invoice_id')::uuid,p_actor,v_reason);
     RETURN jsonb_build_object('invoice_id',v_id,'order_id',v_order.id,'document_type','credit_note','branch_id',v_order.branch_id);
   END IF;
   PERFORM private.rpc_require(v_action='issue' AND v_order.processing_status<>'cancelled' AND v_order.pricing_status<>'finalized','invoice_already_finalized');
   v_policy=private.rpc_policy('invoicing');PERFORM private.rpc_require(v_policy->>'tax_mode'='exclusive' AND v_policy->>'rounding'='half_up_paise','unsupported_or_missing_invoice_policy','55000');
   SELECT * INTO v_settings FROM public.organization_settings WHERE singleton FOR SHARE; SELECT * INTO v_branch FROM public.branches WHERE id=v_order.branch_id FOR SHARE;
   PERFORM private.rpc_require(v_policy ? 'require_gstin' AND (v_policy->>'require_gstin'='false' OR v_branch.gstin IS NOT NULL),'invoice_legal_details_not_configured','55000');
   PERFORM private.rpc_require(jsonb_typeof(p_request->'quantities')='array','confirmed_quantities_required');
   PERFORM private.rpc_require((SELECT count(*)=count(DISTINCT x->>'order_item_id') FROM jsonb_array_elements(p_request->'quantities') x),'duplicate_confirmed_item');
   PERFORM private.rpc_require((SELECT count(*) FROM jsonb_array_elements(p_request->'quantities'))=(SELECT count(*) FROM public.order_items WHERE order_id=v_order.id AND line_type IN ('service','garment','add_on','packaging','adjustment')),'all_billable_quantities_required');
   FOR v_item IN SELECT value FROM jsonb_array_elements(p_request->'quantities') LOOP
     PERFORM private.rpc_keys(v_item,ARRAY['order_item_id','actual_quantity']);
     SELECT * INTO v_line FROM public.order_items WHERE id=(v_item->>'order_item_id')::uuid AND order_id=v_order.id AND line_type IN ('service','garment','add_on','packaging','adjustment') FOR UPDATE;
     PERFORM private.rpc_require(FOUND,'order_line_unavailable');v_quantity=(v_item->>'actual_quantity')::numeric;
     PERFORM private.rpc_require(v_quantity>0 AND v_quantity=round(v_quantity,3) AND (v_line.billing_unit='kg' OR v_quantity=trunc(v_quantity)),'invalid_confirmed_quantity');
     PERFORM private.rpc_require(v_quantity>=v_line.minimum_quantity_snapshot,'quantity_below_agreed_minimum');
     IF v_line.line_type IN ('packaging','adjustment') THEN PERFORM private.rpc_require(v_quantity=v_line.estimated_quantity,'fixed_order_charge_quantity_cannot_change'); END IF;
     v_amount=round(v_quantity*v_line.unit_price_paise)::bigint;
     UPDATE public.order_items SET actual_quantity=v_quantity,amount_paise=v_amount WHERE id=v_line.id;
     v_sub=v_sub+v_amount;
   END LOOP;
   IF v_order.coupon_id IS NOT NULL THEN
     PERFORM private.rpc_require(v_sub>=(v_order.coupon_snapshot->>'minimum_subtotal_paise')::bigint,'final_coupon_minimum_not_met');
     v_discount=least(v_sub,coalesce((v_order.coupon_snapshot->>'maximum_discount_paise')::bigint,v_sub),CASE v_order.coupon_snapshot->>'discount_type' WHEN 'fixed' THEN (v_order.coupon_snapshot->>'discount_amount_paise')::bigint ELSE round(v_sub::numeric*(v_order.coupon_snapshot->>'discount_rate_bps')::integer/10000)::bigint END);
   ELSIF v_order.manual_discount_type IS NOT NULL THEN
     v_discount=CASE v_order.manual_discount_type WHEN 'fixed' THEN v_order.manual_discount_amount_paise ELSE round(v_sub::numeric*v_order.manual_discount_rate_bps/10000)::bigint END;
     PERFORM private.rpc_require(v_discount<=v_sub,'discount_exceeds_final_subtotal');
   END IF;
   SELECT count(*) INTO v_count FROM public.order_items WHERE order_id=v_order.id AND line_type IN ('service','garment','add_on','packaging','adjustment');v_position=0;
   FOR v_line IN SELECT * FROM public.order_items WHERE order_id=v_order.id AND line_type IN ('service','garment','add_on','packaging','adjustment') ORDER BY position LOOP
     v_position=v_position+1;v_gross_seen=v_gross_seen+v_line.amount_paise;v_amount=CASE WHEN v_sub>0 THEN floor(v_gross_seen::numeric*v_discount/v_sub)::bigint-v_discount_used ELSE 0 END;v_discount_used=v_discount_used+v_amount;
     v_tax=v_tax+round((v_line.amount_paise-v_amount)::numeric*v_line.tax_rate_bps/10000)::bigint;
     v_lines=v_lines||jsonb_build_array(jsonb_build_object('order_item_id',v_line.id,'description',v_line.description,'code',v_line.service_code_snapshot,'quantity',v_line.actual_quantity,'unit',v_line.billing_unit,'unit_price_paise',v_line.unit_price_paise,'amount_paise',v_line.amount_paise,'discount_paise',v_amount,'tax_rate_bps',v_line.tax_rate_bps,'tax_paise',round((v_line.amount_paise-v_amount)::numeric*v_line.tax_rate_bps/10000)::bigint));
   END LOOP;
   UPDATE public.order_items SET amount_paise=-v_discount WHERE order_id=v_order.id AND line_type='discount';
   UPDATE public.order_items SET amount_paise=v_tax WHERE order_id=v_order.id AND line_type='tax';
   SELECT coalesce(max(position),0)+1 INTO v_position FROM public.order_items WHERE order_id=v_order.id;
   IF v_tax>0 AND NOT EXISTS(SELECT 1 FROM public.order_items WHERE order_id=v_order.id AND line_type='tax') THEN INSERT INTO public.order_items(order_id,line_type,description,estimated_quantity,unit_price_paise,tax_rate_bps,amount_paise,position) VALUES(v_order.id,'tax','Tax',1,0,0,v_tax,v_position); END IF;
   v_number=private.rpc_invoice_number(v_order.branch_id,'invoice');
   INSERT INTO public.invoices(order_id,document_type,document_number,revision,status,issued_at,issued_by,subtotal_paise,discount_paise,tax_paise,total_paise,currency,seller_snapshot,buyer_snapshot,lines_snapshot,document_footer_snapshot)
     VALUES(v_order.id,'invoice',v_number,1,'issued',now(),p_actor,v_sub,v_discount,v_tax,v_sub-v_discount+v_tax,v_order.currency,v_order.branch_snapshot,v_order.customer_snapshot,v_lines,v_settings.invoice_footer_note) RETURNING id INTO v_id;
   UPDATE public.orders SET pricing_status='finalized' WHERE id=v_order.id RETURNING * INTO v_order;
   PERFORM private.rpc_event(v_order.id,NULL,p_actor,p_request_id,'invoice_issued',NULL,'issued');
   RETURN jsonb_build_object('invoice_id',v_id,'document_number',v_number,'order_id',v_order.id,'total_paise',v_sub-v_discount+v_tax,'version',v_order.version,'branch_id',v_order.branch_id);
 END IF;
 PERFORM private.rpc_require(false,'unsupported_order_operation');RETURN NULL;
END $function$;
CREATE OR REPLACE FUNCTION private.rpc_admin(p_operation text, p_request jsonb, p_actor uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_role public.roles%ROWTYPE;v_item public.inventory_items%ROWTYPE;v_movement public.inventory_movements%ROWTYPE;v_expense public.expenses%ROWTYPE;
 v_statement public.royalty_statements%ROWTYPE;v_receipt public.royalty_receipts%ROWTYPE;v_privacy public.privacy_requests%ROWTYPE;v_branch public.branches%ROWTYPE;
 v_policy jsonb;v_grant jsonb;v_grants jsonb;v_action text=p_request->>'action';v_reason text;v_id uuid;v_status text;v_quantity numeric;v_current numeric;v_delta numeric;
 v_month date;v_end date;v_start_at timestamptz;v_end_at timestamptz;v_receipts bigint;v_refunds bigint;v_base bigint;v_amount bigint;v_paid bigint;v_result jsonb;v_count integer;
BEGIN
 IF p_operation='save_access_role' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['role_id','code','name','description','status','permissions','reason','expected_updated_at']);v_reason=private.rpc_reason(p_request->>'reason');
   PERFORM pg_advisory_xact_lock(hashtextextended('access_role_administration',0));
   PERFORM private.rpc_require(p_request->>'code' ~ '^[a-z][a-z0-9_]*$' AND length(btrim(p_request->>'name')) BETWEEN 2 AND 80 AND p_request->>'status' IN ('active','inactive'),'invalid_role');
   v_grants=p_request->'permissions';PERFORM private.rpc_require(jsonb_typeof(v_grants)='array' AND jsonb_array_length(v_grants)<=500,'invalid_permission_list');
   PERFORM private.rpc_require((SELECT count(*)=count(DISTINCT value) FROM jsonb_array_elements(v_grants)),'duplicate_permission');
   FOR v_grant IN SELECT value FROM jsonb_array_elements(v_grants) LOOP
     PERFORM private.rpc_keys(v_grant,ARRAY['workspace','module','action']);
     PERFORM private.rpc_require(v_grant->>'workspace' IN ('admin','crm','partner'),'invalid_permission_workspace');
     PERFORM private.rpc_permission(NULL,v_grant->>'module',v_grant->>'action',v_grant->>'workspace');
   END LOOP;
   IF p_request->>'role_id' IS NOT NULL THEN
     SELECT * INTO v_role FROM public.roles WHERE id=(p_request->>'role_id')::uuid FOR UPDATE;
     PERFORM private.rpc_require(FOUND AND NOT v_role.is_system_protected,'protected_or_unavailable_role','42501');
     PERFORM private.rpc_require(v_role.code=p_request->>'code' AND (p_request->>'expected_updated_at')::timestamptz=v_role.updated_at,'role_code_changed_or_stale','40001');
     UPDATE public.roles SET name=btrim(p_request->>'name'),description=coalesce(p_request->>'description',''),status=p_request->>'status' WHERE id=v_role.id;
     DELETE FROM public.role_permissions WHERE role_id=v_role.id;v_id=v_role.id;
   ELSE
     INSERT INTO public.roles(code,name,description,status,created_by) VALUES(p_request->>'code',btrim(p_request->>'name'),coalesce(p_request->>'description',''),p_request->>'status',p_actor) RETURNING id INTO v_id;
   END IF;
   FOR v_grant IN SELECT value FROM jsonb_array_elements(v_grants) LOOP
     INSERT INTO public.role_permissions(role_id,workspace,module,action) VALUES(v_id,v_grant->>'workspace',v_grant->>'module',v_grant->>'action');
   END LOOP;
   RETURN jsonb_build_object('role_id',v_id,'status',p_request->>'status','permission_count',jsonb_array_length(v_grants));
 ELSIF p_operation='record_inventory_movement' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['inventory_item_id','movement_type','quantity','expected_quantity','reason','reverses_movement_id']);
   v_reason=private.rpc_reason(p_request->>'reason');SELECT * INTO v_item FROM public.inventory_items WHERE id=(p_request->>'inventory_item_id')::uuid FOR UPDATE;
   PERFORM private.rpc_require(v_item.status='active','inventory_item_inactive');SELECT coalesce(sum(quantity_delta),0) INTO v_current FROM public.inventory_movements WHERE inventory_item_id=v_item.id;
   PERFORM private.rpc_require((p_request->>'expected_quantity')::numeric=v_current,'stale_stock_quantity','40001');v_quantity=(p_request->>'quantity')::numeric;v_status=p_request->>'movement_type';
   PERFORM private.rpc_require(v_status IN ('opening','receipt','consumption','count','reversal'),'invalid_stock_movement');
   IF v_status='reversal' THEN
     SELECT * INTO v_movement FROM public.inventory_movements WHERE id=(p_request->>'reverses_movement_id')::uuid AND inventory_item_id=v_item.id FOR UPDATE;
     PERFORM private.rpc_require(FOUND AND v_movement.reverses_movement_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.inventory_movements WHERE reverses_movement_id=v_movement.id),'movement_not_reversible');v_delta=-v_movement.quantity_delta;
   ELSE
     PERFORM private.rpc_require(v_quantity>=0 AND v_quantity<'Infinity'::numeric AND v_quantity=round(v_quantity,3) AND (v_item.unit<>'piece' OR v_quantity=trunc(v_quantity)),'invalid_stock_quantity');
     IF v_status='opening' THEN PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.inventory_movements WHERE inventory_item_id=v_item.id),'stock_already_opened'); END IF;
     v_delta=CASE v_status WHEN 'consumption' THEN -v_quantity WHEN 'count' THEN v_quantity-v_current ELSE v_quantity END;
   END IF;
   PERFORM private.rpc_require(v_current+v_delta>=0,'stock_would_be_negative','23514');
   IF v_delta=0 THEN RETURN jsonb_build_object('inventory_item_id',v_item.id,'quantity',v_current,'no_change',true,'branch_id',v_item.branch_id); END IF;
   INSERT INTO public.inventory_movements(inventory_item_id,movement_type,quantity_delta,counted_quantity,reason,recorded_by,reverses_movement_id,request_id)
     VALUES(v_item.id,v_status,v_delta,CASE WHEN v_status='count' THEN v_quantity END,v_reason,p_actor,v_movement.id,p_request_id) RETURNING id INTO v_id;
   RETURN jsonb_build_object('movement_id',v_id,'inventory_item_id',v_item.id,'quantity',v_current+v_delta,'branch_id',v_item.branch_id);
 ELSIF p_operation='update_expense_status' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['expense_id','action','expected_version','reason','method','reference']);v_reason=private.rpc_reason(p_request->>'reason');
   SELECT * INTO v_expense FROM public.expenses WHERE id=(p_request->>'expense_id')::uuid FOR UPDATE;
   PERFORM private.rpc_version((p_request->>'expected_version')::bigint,v_expense.version);
   PERFORM private.rpc_require(v_expense.salary_statement_id IS NULL,'salary_expense_requires_salary_payout_rpc');
   IF v_action='submit' THEN
     PERFORM private.rpc_require(v_expense.status IN ('draft','rejected'),'expense_not_submittable');
     UPDATE public.expenses SET status='pending',reviewed_by=NULL,reviewed_at=NULL,decision_reason=NULL WHERE id=v_expense.id;
   ELSIF v_action IN ('approve','reject') THEN
     PERFORM private.rpc_require(v_expense.status='pending' AND v_expense.requested_by<>p_actor,'expense_requires_independent_pending_review','42501');
     UPDATE public.expenses SET status=CASE v_action WHEN 'approve' THEN 'approved' ELSE 'rejected' END,reviewed_by=p_actor,reviewed_at=now(),decision_reason=v_reason WHERE id=v_expense.id;
   ELSIF v_action='pay' THEN
     PERFORM private.rpc_require(v_expense.status='approved','approved_expense_required');
     PERFORM private.rpc_require(p_request->>'method' IN ('cash','upi','card','bank_transfer') AND length(btrim(p_request->>'reference')) BETWEEN 3 AND 120,'actual_expense_payment_reference_required');
     UPDATE public.expenses SET status='paid',paid_by=p_actor,paid_at=now(),payment_method=p_request->>'method',payment_reference=btrim(p_request->>'reference') WHERE id=v_expense.id;
   ELSE PERFORM private.rpc_require(false,'invalid_expense_action'); END IF;
   SELECT * INTO v_expense FROM public.expenses WHERE id=v_expense.id;
   RETURN jsonb_build_object('expense_id',v_expense.id,'status',v_expense.status,'version',v_expense.version,'branch_id',v_expense.branch_id,'bank_transfer_performed',false);
 ELSIF p_operation='generate_franchise_royalty_statement' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['branch_id','period_month','reason']);v_reason=private.rpc_reason(p_request->>'reason');v_policy=private.rpc_policy('franchise');
   PERFORM private.rpc_require(v_policy->>'basis'='order_receipts_less_refunds' AND v_policy ? 'include_wallet_receipts' AND v_policy->>'receipt_period'='verified_at' AND v_policy->>'refund_period'='verified_at' AND v_policy->>'negative_base'='floor_zero' AND v_policy->>'rounding'='half_up_paise','policy_not_configured:franchise','55000');
   SELECT * INTO v_branch FROM public.branches WHERE id=(p_request->>'branch_id')::uuid FOR UPDATE;
   PERFORM private.rpc_require(v_branch.ownership_type='franchise' AND v_branch.royalty_rate_bps IS NOT NULL,'franchise_terms_not_configured','55000');
   v_month=(p_request->>'period_month')::date;v_end=(v_month+interval '1 month')::date;
   PERFORM private.rpc_require(extract(day FROM v_month)=1 AND v_end<=date_trunc('month',now() AT TIME ZONE v_branch.timezone)::date,'closed_royalty_month_required');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.royalty_statements WHERE branch_id=v_branch.id AND period_month=v_month),'royalty_statement_already_exists');
   v_start_at=v_month::timestamp AT TIME ZONE v_branch.timezone;v_end_at=v_end::timestamp AT TIME ZONE v_branch.timezone;
   SELECT coalesce(sum(amount_paise),0) INTO v_receipts FROM public.payments WHERE branch_id=v_branch.id AND purpose='order' AND status='succeeded' AND verified_at>=v_start_at AND verified_at<v_end_at
     AND (v_policy->>'include_wallet_receipts'='true' OR (v_policy->>'include_wallet_receipts'='false' AND method<>'wallet'));
   SELECT coalesce(sum(p.amount_paise),0) INTO v_refunds FROM public.payments p JOIN public.payments original ON original.id=p.original_payment_id
     WHERE p.branch_id=v_branch.id AND p.purpose='refund' AND p.status='succeeded' AND p.verified_at>=v_start_at AND p.verified_at<v_end_at
       AND (v_policy->>'include_wallet_receipts'='true' OR (v_policy->>'include_wallet_receipts'='false' AND original.method<>'wallet'));
   PERFORM private.rpc_require(v_policy->>'include_wallet_receipts' IN ('true','false'),'invalid_royalty_funding_policy','55000');
   v_base=greatest(v_receipts-v_refunds,0);v_amount=round(v_base::numeric*v_branch.royalty_rate_bps/10000)::bigint;
   INSERT INTO public.royalty_statements(branch_id,period_month,period_start,period_end,receipt_total_paise,refund_total_paise,assessment_base_paise,royalty_rate_bps,amount_due_paise,calculation_snapshot,generated_by,generated_at,status)
     VALUES(v_branch.id,v_month,v_start_at,v_end_at,v_receipts,v_refunds,v_base,v_branch.royalty_rate_bps,v_amount,jsonb_build_object('policy',v_policy,'reason',v_reason,'currency',(SELECT currency FROM public.organization_settings WHERE singleton),'period_timezone',v_branch.timezone),p_actor,now(),'issued') RETURNING id INTO v_id;
   RETURN jsonb_build_object('statement_id',v_id,'assessment_base_paise',v_base,'amount_due_paise',v_amount,'branch_id',v_branch.id);
 ELSIF p_operation='record_franchise_royalty_receipt' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['statement_id','action','amount_paise','method','reference','reason','receipt_id']);v_reason=private.rpc_reason(p_request->>'reason');
   SELECT * INTO v_statement FROM public.royalty_statements WHERE id=(p_request->>'statement_id')::uuid FOR UPDATE;
   PERFORM private.rpc_require(v_statement.status='issued','issued_royalty_statement_required');
   SELECT coalesce(sum(CASE WHEN reverses_receipt_id IS NULL THEN amount_paise ELSE -amount_paise END),0) INTO v_paid FROM public.royalty_receipts WHERE statement_id=v_statement.id;
   IF v_action='reverse' THEN
     SELECT * INTO v_receipt FROM public.royalty_receipts WHERE id=(p_request->>'receipt_id')::uuid AND statement_id=v_statement.id FOR UPDATE;
     PERFORM private.rpc_require(FOUND AND v_receipt.reverses_receipt_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.royalty_receipts WHERE reverses_receipt_id=v_receipt.id),'royalty_receipt_not_reversible');
     v_amount=v_receipt.amount_paise;v_status='reversal';
   ELSE
     PERFORM private.rpc_require(v_action='record' AND p_request->>'method' IN ('cash','upi','bank_transfer'),'invalid_royalty_receipt_action');
     v_amount=(p_request->>'amount_paise')::bigint;v_status=p_request->>'method';
     PERFORM private.rpc_require(v_amount>0 AND v_amount<=v_statement.amount_due_paise-v_paid,'royalty_receipt_exceeds_outstanding','23514');
   END IF;
   PERFORM private.rpc_require(length(btrim(p_request->>'reference')) BETWEEN 3 AND 120,'royalty_reference_required');
   INSERT INTO public.royalty_receipts(statement_id,amount_paise,received_at,method,reference,recorded_by,reverses_receipt_id,request_id)
     VALUES(v_statement.id,v_amount,now(),v_status,btrim(p_request->>'reference'),p_actor,v_receipt.id,p_request_id) RETURNING id INTO v_id;
   RETURN jsonb_build_object('receipt_id',v_id,'statement_id',v_statement.id,'remaining_paise',v_statement.amount_due_paise-v_paid+CASE v_action WHEN 'reverse' THEN v_amount ELSE -v_amount END,'branch_id',v_statement.branch_id,'bank_transfer_performed',false);
 ELSIF p_operation='submit_privacy_request' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['request_type']);PERFORM private.rpc_require(p_request->>'request_type'='account_deletion','unsupported_privacy_request');
   PERFORM 1 FROM public.profiles WHERE id=p_actor FOR UPDATE;
   SELECT * INTO v_privacy FROM public.privacy_requests WHERE profile_id=p_actor AND request_type='account_deletion' AND status IN ('requested','acknowledged','approved','processing') FOR UPDATE;
   IF NOT FOUND THEN
     INSERT INTO public.privacy_requests(profile_id,request_type,status,identity_verified_at,requested_at) VALUES(p_actor,'account_deletion','requested',now(),now()) RETURNING * INTO v_privacy;
   END IF;
   RETURN jsonb_build_object('privacy_request_id',v_privacy.id,'status',v_privacy.status,'deletion_performed',false);
 ELSIF p_operation='review_privacy_request' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['privacy_request_id','action','reason','expected_updated_at']);v_reason=private.rpc_reason(p_request->>'reason');
   SELECT * INTO v_privacy FROM public.privacy_requests WHERE id=(p_request->>'privacy_request_id')::uuid FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND (p_request->>'expected_updated_at')::timestamptz=v_privacy.updated_at,'privacy_request_unavailable_or_stale','40001');
   PERFORM private.rpc_require(v_privacy.profile_id<>p_actor,'independent_privacy_review_required','42501');
   PERFORM private.rpc_require(v_privacy.status IN ('requested','acknowledged'),'privacy_request_already_decided');
   IF v_action='acknowledge' THEN UPDATE public.privacy_requests SET status='acknowledged',acknowledged_by=p_actor,acknowledged_at=now(),decision_note=v_reason WHERE id=v_privacy.id;v_status='acknowledged';
   ELSIF v_action IN ('approve','decline') THEN
     IF v_action='approve' THEN
       v_policy=private.rpc_policy('privacy');PERFORM private.rpc_require(v_policy->>'processing_mode'='manual_review','policy_not_configured:privacy.processing_mode','55000');
       PERFORM private.rpc_require(v_privacy.identity_verified_at IS NOT NULL,'verified_privacy_request_required');v_status='approved';
       INSERT INTO private.integration_jobs(kind,deduplication_key,aggregate_type,aggregate_id,payload)
         VALUES('process_account_deletion','account-deletion:'||v_privacy.id::text,'privacy_request',v_privacy.id,jsonb_build_object('privacy_request_id',v_privacy.id));
     ELSE v_status='declined'; END IF;
     UPDATE public.privacy_requests SET status=v_status,reviewed_by=p_actor,decision_reason=v_reason,decision_note=v_reason WHERE id=v_privacy.id;
   ELSE PERFORM private.rpc_require(false,'invalid_privacy_review_action'); END IF;
   RETURN jsonb_build_object('privacy_request_id',v_privacy.id,'status',v_status,'deletion_performed',false,'worker_required',v_status='approved');
 ELSIF p_operation='list_audit_events' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['branch_id','module','action','before_at','before_id','from_at','to_at','limit']);
   v_count=coalesce((p_request->>'limit')::integer,100);PERFORM private.rpc_require(v_count BETWEEN 1 AND 500 AND (p_request->>'before_at' IS NULL)=(p_request->>'before_id' IS NULL),'invalid_audit_page');
   PERFORM private.rpc_require(p_request->>'action' IS NULL OR p_request->>'action' IN ('view','export'),'invalid_audit_action');
   SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.occurred_at DESC,a.id DESC),'[]') INTO v_result FROM (
     SELECT e.id,e.occurred_at,e.actor_id,e.branch_id,e.module,e.action,e.entity_type,e.entity_id,e.changed_fields,e.before_snapshot,e.after_snapshot,e.reason,e.is_simulation FROM private.audit_events e
     WHERE (p_request->>'branch_id' IS NULL OR e.branch_id=(p_request->>'branch_id')::uuid) AND (p_request->>'module' IS NULL OR e.module=p_request->>'module')
       AND (p_request->>'from_at' IS NULL OR e.occurred_at>=(p_request->>'from_at')::timestamptz) AND (p_request->>'to_at' IS NULL OR e.occurred_at<(p_request->>'to_at')::timestamptz)
       AND (p_request->>'before_at' IS NULL OR (e.occurred_at,e.id)<((p_request->>'before_at')::timestamptz,(p_request->>'before_id')::uuid))
       AND private.has_permission(e.branch_id,'audit',CASE WHEN p_request->>'action'='export' THEN 'export' ELSE 'view' END)
       AND private.has_permission(e.branch_id,CASE
         WHEN e.module IN ('profiles','customer_addresses','customer_branch_accounts','customer_branches') THEN 'customers'
         WHEN e.module IN ('staff_memberships','role_assignments','access_roles','roles','access_role_permissions','role_permissions') THEN 'permissions'
         WHEN e.module IN ('salary_statements','salary_advances','salary_advance_repayments','staff_employment_terms','staff_terms') THEN 'payroll'
         WHEN e.module='staff_documents' THEN 'kyc' WHEN e.module IN ('attendance_records','leave_requests','leave_entitlements','company_holidays') THEN 'staff'
         WHEN e.module IN ('customer_balance_entries') THEN 'wallet' WHEN e.module IN ('payments','payment_allocations') THEN 'payments'
         WHEN e.module IN ('inventory_items','inventory_movements') THEN 'inventory' WHEN e.module IN ('franchise_royalty_statements','royalty_statements','franchise_royalty_receipts','royalty_receipts') THEN 'franchise'
         WHEN e.module IN ('privacy_requests','consent_events') THEN 'privacy' WHEN e.module IN ('support_tickets','support_messages','order_reviews') THEN 'service_desk'
         WHEN e.module IN ('coupons','coupon_scopes','referrals') THEN 'offers' WHEN e.module IN ('services','catalog_items','branch_catalog_prices') THEN 'catalog'
         WHEN e.module IN ('branches','cities','branch_service_areas') THEN 'branches' WHEN e.module='content_pages' THEN 'content' WHEN e.module='organization_settings' THEN 'settings'
         WHEN e.module IN ('work_tasks','tasks') THEN 'tasks' WHEN e.module IN ('orders','order_items','order_events','order_attachments','order_fulfillments','branch_booking_slots','invoices') THEN 'orders'
         ELSE e.module END,CASE WHEN p_request->>'action'='export' THEN 'export' ELSE 'view' END)
     ORDER BY e.occurred_at DESC,e.id DESC LIMIT v_count
   ) a;
   RETURN jsonb_build_object('events',v_result,'has_more',jsonb_array_length(v_result)=v_count);
 END IF;
 PERFORM private.rpc_require(false,'unsupported_administrative_operation');RETURN NULL;
END $function$;
CREATE OR REPLACE FUNCTION private.rpc_lock_customer(p_customer_id uuid, p_branch_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
 PERFORM 1 FROM public.profiles p WHERE p.id=p_customer_id AND p.status='active' AND p.merged_into_profile_id IS NULL FOR UPDATE;
 PERFORM private.rpc_require(FOUND,'record_unavailable','42501');
 PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.privacy_requests r WHERE r.profile_id=p_customer_id AND r.status='processing'),'account_deletion_in_progress','55000');
 PERFORM 1 FROM public.customer_branches a WHERE a.customer_id=p_customer_id AND a.branch_id=p_branch_id AND a.status='active' FOR UPDATE;
 PERFORM private.rpc_require(FOUND,'customer_branch_unavailable','42501');
END $function$;
CREATE OR REPLACE FUNCTION private.edge_backend_operation(p_operation text, p_request jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_input jsonb=p_request->'input'; v_claims jsonb=p_request->'claims'; v_previous_claims text=current_setting('request.jwt.claims',true);
 v_actor uuid; v_auth uuid; v_branch uuid; v_target public.profiles%ROWTYPE; v_role public.roles%ROWTYPE; v_permission record;
 v_membership public.role_assignments%ROWTYPE; v_job private.integration_jobs%ROWTYPE; v_payment public.payments%ROWTYPE; v_original public.payments%ROWTYPE;
 v_order public.orders%ROWTYPE; v_privacy public.privacy_requests%ROWTYPE; v_notification public.notifications%ROWTYPE;
 v_policy jsonb; v_result jsonb; v_data jsonb; v_hash text; v_key text; v_request_id uuid; v_id uuid; v_lease uuid;
 v_amount bigint; v_remaining bigint; v_reversal record; v_method text; v_provider text; v_event text; v_action text;
 v_old_status text;
BEGIN
 PERFORM private.rpc_require(auth.role()='service_role','service_only','42501');
 PERFORM private.rpc_require(jsonb_typeof(p_request)='object' AND octet_length(p_request::text)<=65536,'invalid_request');
 PERFORM private.rpc_require(p_operation=ANY(ARRAY['manage_staff_access','prepare_payment_session','finish_payment_session','prepare_payment_refund','finish_payment_refund','apply_payment_event','claim_notification','finish_notification','prepare_account_deletion','finish_account_deletion']),'unknown_edge_operation');
 IF p_operation IN ('manage_staff_access','prepare_payment_session','prepare_payment_refund') THEN
   PERFORM private.rpc_require(jsonb_typeof(v_claims)='object' AND v_claims->>'role'='authenticated' AND NOT coalesce((v_claims->>'is_anonymous')::boolean,false),'user_session_required','42501');
   v_auth=(v_claims->>'sub')::uuid;
   PERFORM 1 FROM auth.users WHERE id=v_auth AND deleted_at IS NULL AND (banned_until IS NULL OR banned_until<=now()) FOR SHARE;
   PERFORM private.rpc_require(FOUND,'active_auth_user_required','42501');
   PERFORM 1 FROM auth.sessions WHERE id=(v_claims->>'session_id')::uuid AND user_id=v_auth AND (not_after IS NULL OR not_after>now()) FOR SHARE;
   PERFORM private.rpc_require(FOUND,'active_auth_session_required','42501');
   PERFORM private.rpc_require((v_claims->>'exp')::bigint>extract(epoch FROM now()),'expired_session','42501');
   PERFORM set_config('request.jwt.claims',v_claims::text,true);
   v_actor=private.current_profile_id(); PERFORM private.rpc_require(v_actor IS NOT NULL,'active_profile_required','42501');
   PERFORM private.rpc_verified(v_actor);
   v_request_id=(p_request->>'request_id')::uuid; PERFORM private.rpc_require(v_request_id IS NOT NULL,'request_id_required');
   v_hash=encode(extensions.digest(convert_to(v_input::text,'UTF8'),'sha256'),'hex');
   v_key='edge:'||p_operation||':'||v_auth::text||':'||v_request_id::text;
   PERFORM pg_advisory_xact_lock(hashtextextended(v_key,0));
 END IF;

 IF p_operation='manage_staff_access' THEN
   PERFORM private.rpc_keys(v_input,ARRAY['action','profile_id','branch_id','role_id','reason','expected_updated_at','ends_at']);
   v_action=v_input->>'action'; v_branch=(v_input->>'branch_id')::uuid;
   PERFORM private.rpc_require(v_action IN ('grant','revoke'),'unsupported_access_action');
   PERFORM private.rpc_require(v_branch IS NOT NULL,'global_protected_access_requires_separate_bootstrap','55000');
   PERFORM private.rpc_permission(v_branch,'staff_accounts','manage_access');
   PERFORM pg_advisory_xact_lock(hashtextextended('staff-access-management',0));
   SELECT * INTO v_target FROM public.profiles WHERE id=(v_input->>'profile_id')::uuid FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND v_target.id<>v_actor AND v_target.status='active' AND v_target.identity_status='verified' AND v_target.auth_user_id IS NOT NULL,'eligible_independent_staff_profile_required','42501');
   PERFORM 1 FROM auth.users WHERE id=v_target.auth_user_id AND deleted_at IS NULL AND (banned_until IS NULL OR banned_until<=now()) AND (email_confirmed_at IS NOT NULL OR phone_confirmed_at IS NOT NULL) FOR SHARE;
   PERFORM private.rpc_require(FOUND,'verified_staff_auth_user_required','42501');
   IF v_branch IS NOT NULL THEN PERFORM 1 FROM public.branches WHERE id=v_branch AND is_active FOR SHARE; PERFORM private.rpc_require(FOUND,'active_branch_required'); END IF;
   SELECT * INTO v_role FROM public.roles WHERE id=(v_input->>'role_id')::uuid FOR SHARE;
   PERFORM private.rpc_require(FOUND AND v_role.status='active' AND NOT v_role.is_system_protected,'protected_or_inactive_role','42501');
   FOR v_permission IN SELECT * FROM public.role_permissions WHERE role_id=v_role.id ORDER BY id FOR SHARE LOOP
     PERFORM private.rpc_permission(v_branch,v_permission.module,v_permission.action,v_permission.workspace);
   END LOOP;
   SELECT * INTO v_job FROM private.integration_jobs WHERE deduplication_key=v_key FOR UPDATE;
   IF FOUND THEN PERFORM private.rpc_require(v_job.request_hash=v_hash,'idempotency_payload_mismatch','23514');v_result=v_job.result_reference;
   ELSE
     SELECT * INTO v_membership FROM public.role_assignments WHERE profile_id=v_target.id AND branch_id IS NOT DISTINCT FROM v_branch AND role_id=v_role.id FOR UPDATE;
     IF FOUND THEN
       PERFORM private.rpc_require((v_input->>'expected_updated_at')::timestamptz=v_membership.updated_at,'stale_membership','40001');
       IF v_action='revoke' THEN UPDATE public.role_assignments SET is_active=false WHERE id=v_membership.id;
       ELSE
         PERFORM private.rpc_require(v_input->>'ends_at' IS NULL OR (v_input->>'ends_at')::timestamptz>now(),'invalid_membership_end');
         UPDATE public.role_assignments SET is_active=true,starts_at=now(),ends_at=(v_input->>'ends_at')::timestamptz,granted_by=v_actor WHERE id=v_membership.id;
       END IF;
       v_id=v_membership.id;
     ELSE
       PERFORM private.rpc_require(v_action='grant' AND v_input->>'expected_updated_at' IS NULL,'membership_unavailable');
       PERFORM private.rpc_require(v_input->>'ends_at' IS NULL OR (v_input->>'ends_at')::timestamptz>now(),'invalid_membership_end');
       INSERT INTO public.role_assignments(profile_id,branch_id,role_id,granted_by,ends_at) VALUES(v_target.id,v_branch,v_role.id,v_actor,(v_input->>'ends_at')::timestamptz) RETURNING id INTO v_id;
     END IF;
     PERFORM private.rpc_reason(v_input->>'reason');
     SELECT jsonb_build_object('membership_id',id,'is_active',is_active,'updated_at',updated_at) INTO v_result FROM public.role_assignments WHERE id=v_id;
     INSERT INTO private.integration_jobs(kind,deduplication_key,aggregate_type,aggregate_id,request_hash,result_reference,status,completed_at)
       VALUES('manage_staff_access',v_key,'staff_membership',v_id,v_hash,v_result,'completed',now());
     INSERT INTO private.audit_events(actor_id,action,entity_type,entity_id,branch_id,request_id,module,reason,redacted_details)
       VALUES(v_actor,'staff_access_'||v_action,'staff_membership',v_id,v_branch,v_request_id,'staff_accounts',v_input->>'reason',jsonb_build_object('profile_id',v_target.id,'role_id',v_role.id));
   END IF;

 ELSIF p_operation IN ('prepare_payment_session','prepare_payment_refund') THEN
   IF p_operation='prepare_payment_session' THEN
     PERFORM private.rpc_keys(v_input,ARRAY['order_id','method']);
     SELECT * INTO v_order FROM public.orders WHERE id=(v_input->>'order_id')::uuid;
     PERFORM private.rpc_require(FOUND,'order_unavailable','42501');
     IF v_order.customer_id<>v_actor THEN PERFORM private.rpc_permission(v_order.branch_id,'payments','manage'); END IF;
   ELSE
     PERFORM private.rpc_keys(v_input,ARRAY['payment_id','amount_paise','reason']);
     SELECT * INTO v_original FROM public.payments WHERE id=(v_input->>'payment_id')::uuid;
     PERFORM private.rpc_require(FOUND,'payment_unavailable','42501');
     PERFORM private.rpc_permission(v_original.branch_id,'payments','refund');
     SELECT * INTO v_order FROM public.orders WHERE id=v_original.order_id;
   END IF;
   v_policy=private.rpc_policy('payments'); v_provider=v_policy->>'provider';
   PERFORM private.rpc_require(v_provider ~ '^[a-z][a-z0-9_]{1,63}$','payment_provider_not_configured','55000');
   SELECT * INTO v_job FROM private.integration_jobs WHERE deduplication_key=v_key FOR UPDATE;
   IF FOUND THEN
     PERFORM private.rpc_require(v_job.request_hash=v_hash AND v_job.provider=v_provider,'idempotency_payload_or_provider_mismatch','23514');
     IF v_job.status='completed' THEN v_result=jsonb_build_object('completed',true,'result',v_job.result_reference);
     ELSE
       PERFORM private.rpc_require(v_job.status IN ('pending','failed') OR (v_job.status='processing' AND v_job.locked_until<now()),'operation_in_progress','40001');
       v_lease=gen_random_uuid(); UPDATE private.integration_jobs SET status='processing',attempts=attempts+1,locked_until=now()+interval '90 seconds',lease_token=v_lease WHERE id=v_job.id;
       SELECT * INTO v_payment FROM public.payments WHERE id=v_job.aggregate_id;
       PERFORM private.rpc_require(v_payment.status='pending','payment_not_pending');
       v_result=jsonb_build_object('completed',false,'job_id',v_job.id,'lease_token',v_lease,'payment',to_jsonb(v_payment));
     END IF;
   ELSE
     IF p_operation='prepare_payment_session' THEN
       PERFORM private.rpc_lock_customer(v_order.customer_id,v_order.branch_id);
       SELECT * INTO v_order FROM public.orders WHERE id=v_order.id FOR UPDATE;
       PERFORM private.rpc_require(v_order.processing_status<>'cancelled' AND v_order.pricing_status='finalized','finalized_live_order_required');
       PERFORM private.rpc_require(v_policy->>'session_amount_mode'='full_due','session_amount_policy_not_configured','55000');
       PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.branches WHERE id=v_order.branch_id AND is_active AND payment_policy->>'online_enabled'='true'),'online_payments_disabled','55000');
       v_method=v_input->>'method';
       PERFORM private.rpc_require(v_method IN ('upi','card','bank_transfer') AND v_policy->'allowed_methods' ? v_method,'payment_method_not_configured','55000');
       v_amount=private.rpc_order_due(v_order.id);PERFORM private.rpc_require(v_amount>0,'nothing_due');
       PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.payments WHERE order_id=v_order.id AND purpose='order' AND collection_source='gateway' AND status='pending'),'pending_gateway_payment_exists','40001');
       INSERT INTO public.payments(customer_id,branch_id,order_id,purpose,method,amount_paise,currency,provider,collection_source,recorded_by,idempotency_key)
         VALUES(v_order.customer_id,v_order.branch_id,v_order.id,'order',v_method,v_amount,v_order.currency,v_provider,'gateway',v_actor,v_key) RETURNING * INTO v_payment;
     ELSE
       PERFORM private.rpc_lock_customer(v_original.customer_id,v_original.branch_id);
       PERFORM 1 FROM public.orders WHERE id=v_original.order_id FOR UPDATE;
       SELECT * INTO v_original FROM public.payments WHERE id=v_original.id FOR UPDATE;
       PERFORM private.rpc_require(v_original.status='succeeded' AND v_original.collection_source='gateway' AND v_original.purpose='order' AND v_original.provider=v_provider AND v_original.provider_payment_id IS NOT NULL,'eligible_gateway_payment_required');
       PERFORM private.rpc_require(v_policy->>'refund_mode'='manual_approved' AND v_policy->>'refund_destination'='original_method','refund_policy_not_configured','55000');
       v_amount=(v_input->>'amount_paise')::bigint;PERFORM private.rpc_require(v_amount>0,'positive_refund_required');PERFORM private.rpc_reason(v_input->>'reason');
       SELECT v_original.amount_paise-coalesce(sum(amount_paise),0) INTO v_remaining FROM public.payments WHERE original_payment_id=v_original.id AND status IN ('pending','succeeded');
       PERFORM private.rpc_require(v_amount<=v_remaining,'refund_exceeds_unreserved_amount','23514');
       PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.invoices WHERE order_id=v_order.id AND document_type='credit_note' AND status='issued'),'issued_credit_note_required','55000');
       SELECT coalesce(sum(total_paise),0)-coalesce((SELECT sum(amount_paise) FROM public.payments WHERE order_id=v_order.id AND purpose='refund' AND status IN ('pending','succeeded')),0)
         INTO v_remaining FROM public.invoices WHERE order_id=v_order.id AND document_type='credit_note' AND status='issued';
       PERFORM private.rpc_require(v_amount<=v_remaining,'refund_exceeds_credit_note','23514');
       INSERT INTO public.payments(customer_id,branch_id,order_id,purpose,method,amount_paise,currency,provider,collection_source,recorded_by,idempotency_key,original_payment_id,refund_destination,reason)
         VALUES(v_original.customer_id,v_original.branch_id,v_original.order_id,'refund',v_original.method,v_amount,v_original.currency,v_provider,'gateway',v_actor,v_key,v_original.id,'original_method',v_input->>'reason') RETURNING * INTO v_payment;
     END IF;
     v_lease=gen_random_uuid();
     INSERT INTO private.integration_jobs(kind,provider,deduplication_key,aggregate_type,aggregate_id,payload,request_hash,status,attempts,locked_until,lease_token)
       VALUES(p_operation,v_provider,v_key,'payment',v_payment.id,jsonb_build_object('actor_id',v_actor,'request_id',v_request_id),v_hash,'processing',1,now()+interval '90 seconds',v_lease) RETURNING * INTO v_job;
     v_result=jsonb_build_object('completed',false,'job_id',v_job.id,'lease_token',v_lease,'payment',to_jsonb(v_payment));
   END IF;
   IF v_original.id IS NOT NULL THEN v_result=v_result||jsonb_build_object('original_provider_payment_id',v_original.provider_payment_id); END IF;

 ELSIF p_operation IN ('finish_payment_session','finish_payment_refund') THEN
   SELECT * INTO v_job FROM private.integration_jobs WHERE id=(p_request->>'job_id')::uuid FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND v_job.kind=CASE p_operation WHEN 'finish_payment_session' THEN 'prepare_payment_session' ELSE 'prepare_payment_refund' END,'job_unavailable');
   PERFORM private.rpc_require(v_job.lease_token=(p_request->>'lease_token')::uuid AND v_job.status='processing','stale_job_lease','40001');
   SELECT * INTO v_payment FROM public.payments WHERE id=v_job.aggregate_id FOR UPDATE;
   v_data=p_request->'result';
   IF p_operation='finish_payment_session' THEN
     PERFORM private.rpc_require(length(v_data->>'provider_order_id') BETWEEN 1 AND 200 AND length(v_data->>'checkout_url') BETWEEN 1 AND 2048,'invalid_provider_session');
     PERFORM private.rpc_require(v_payment.provider_order_id IS NULL OR v_payment.provider_order_id=v_data->>'provider_order_id','provider_order_conflict','23514');
     UPDATE public.payments SET provider_order_id=v_data->>'provider_order_id' WHERE id=v_payment.id;
     v_result=jsonb_build_object('payment_id',v_payment.id,'provider_order_id',v_data->>'provider_order_id','checkout_url',v_data->>'checkout_url','status',v_payment.status);
   ELSE
     PERFORM private.rpc_require(length(v_data->>'provider_refund_id') BETWEEN 1 AND 200,'invalid_provider_refund');
     UPDATE public.payments SET provider_refund_id=v_data->>'provider_refund_id' WHERE id=v_payment.id;
     v_result=jsonb_build_object('payment_id',v_payment.id,'provider_refund_id',v_data->>'provider_refund_id','status','pending');
   END IF;
   UPDATE private.integration_jobs SET status='completed',result_reference=v_result,completed_at=now(),locked_until=NULL WHERE id=v_job.id;
   INSERT INTO private.audit_events(actor_id,action,entity_type,entity_id,branch_id,request_id,module,redacted_details)
     VALUES((v_job.payload->>'actor_id')::uuid,p_operation,'payment',v_payment.id,v_payment.branch_id,(v_job.payload->>'request_id')::uuid,'payments',jsonb_build_object('provider',v_job.provider));

 ELSIF p_operation='apply_payment_event' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['provider','event_id','body_hash','event']);
   v_provider=p_request->>'provider';v_event=p_request->>'event_id';v_data=p_request->'event';
   PERFORM private.rpc_require(length(v_event) BETWEEN 1 AND 200 AND p_request->>'body_hash' ~ '^[0-9a-f]{64}$','invalid_event_identity');
   v_key='webhook:'||v_provider||':'||v_event;
   PERFORM pg_advisory_xact_lock(hashtextextended(v_key,0));
   SELECT * INTO v_job FROM private.integration_jobs WHERE provider=v_provider AND external_event_id=v_event FOR UPDATE;
   IF FOUND THEN
     PERFORM private.rpc_require(v_job.request_hash=p_request->>'body_hash','webhook_replay_payload_mismatch','23514');
     RETURN v_job.result_reference;
   END IF;
   PERFORM private.rpc_keys(v_data,ARRAY['payment_id','provider_order_id','provider_payment_id','provider_refund_id','type','amount_paise','currency']);
   SELECT * INTO v_payment FROM public.payments WHERE id=(v_data->>'payment_id')::uuid AND provider=v_provider;
   PERFORM private.rpc_require(FOUND,'payment_not_found');
   PERFORM private.rpc_lock_customer(v_payment.customer_id,v_payment.branch_id);
   PERFORM 1 FROM public.orders WHERE id=v_payment.order_id FOR UPDATE;
   IF v_payment.original_payment_id IS NOT NULL THEN PERFORM 1 FROM public.payments WHERE id=v_payment.original_payment_id FOR UPDATE; END IF;
   SELECT * INTO v_payment FROM public.payments WHERE id=v_payment.id FOR UPDATE;
   PERFORM private.rpc_require((v_data->>'amount_paise')::bigint=v_payment.amount_paise AND v_data->>'currency'=v_payment.currency,'provider_amount_or_currency_mismatch','23514');
   v_action=v_data->>'type'; v_old_status=v_payment.status;
   IF v_payment.purpose='refund' THEN
     PERFORM private.rpc_require(v_action IN ('refund_succeeded','refund_failed') AND v_payment.provider_refund_id=v_data->>'provider_refund_id','refund_event_mismatch');
   ELSE
     PERFORM private.rpc_require(v_payment.purpose='order' AND v_payment.collection_source='gateway' AND v_action IN ('payment_succeeded','payment_failed') AND v_payment.provider_order_id=v_data->>'provider_order_id','payment_event_mismatch');
     PERFORM private.rpc_require(length(v_data->>'provider_payment_id') BETWEEN 1 AND 200,'provider_payment_id_required');
   END IF;
   IF v_payment.status='pending' THEN
     IF v_action IN ('payment_succeeded','refund_succeeded') THEN
       IF v_payment.purpose='order' THEN
         PERFORM private.rpc_require(private.rpc_order_due(v_payment.order_id)>=v_payment.amount_paise AND EXISTS(SELECT 1 FROM public.orders WHERE id=v_payment.order_id AND processing_status<>'cancelled'),'payment_requires_finance_review','55000');
       END IF;
       UPDATE public.payments SET status='succeeded',verified_at=now(),settled_at=now(),provider_payment_id=CASE WHEN purpose='order' THEN v_data->>'provider_payment_id' ELSE provider_payment_id END WHERE id=v_payment.id;
       IF v_payment.purpose='order' THEN
         INSERT INTO public.payment_allocations(payment_id,order_id,amount_paise,allocation_type) VALUES(v_payment.id,v_payment.order_id,v_payment.amount_paise,'payment');
       ELSE
         v_remaining=v_payment.amount_paise;
         FOR v_reversal IN SELECT a.*,a.amount_paise-coalesce((SELECT sum(amount_paise) FROM public.payment_allocations WHERE reverses_allocation_id=a.id),0) AS available
           FROM public.payment_allocations a WHERE a.payment_id=v_payment.original_payment_id AND a.allocation_type='payment' ORDER BY a.id FOR UPDATE
         LOOP
           v_amount=least(v_remaining,v_reversal.available);
           IF v_amount>0 THEN INSERT INTO public.payment_allocations(payment_id,order_id,amount_paise,allocation_type,reverses_allocation_id) VALUES(v_payment.id,v_payment.order_id,v_amount,'reversal',v_reversal.id);v_remaining=v_remaining-v_amount;END IF;
           EXIT WHEN v_remaining=0;
         END LOOP;
         PERFORM private.rpc_require(v_remaining=0,'refund_allocation_review_required','55000');
       END IF;
     ELSE UPDATE public.payments SET status='failed',failure_reason='verified_provider_failure' WHERE id=v_payment.id;
     END IF;
   ELSE
     PERFORM private.rpc_require((v_payment.status='succeeded' AND v_action IN ('payment_succeeded','refund_succeeded')) OR (v_payment.status='failed' AND v_action IN ('payment_failed','refund_failed')),'conflicting_terminal_payment_event','23514');
     IF v_payment.purpose='order' AND v_payment.status='succeeded' THEN PERFORM private.rpc_require(v_payment.provider_payment_id=v_data->>'provider_payment_id','provider_payment_conflict','23514');END IF;
   END IF;
   v_result=jsonb_build_object('payment_id',v_payment.id,'processed',true);
   INSERT INTO private.integration_jobs(kind,provider,external_event_id,deduplication_key,aggregate_type,aggregate_id,request_hash,status,result_reference,completed_at)
     VALUES('payment_webhook',v_provider,v_event,v_key,'payment',v_payment.id,p_request->>'body_hash','completed',v_result,now());
   INSERT INTO private.audit_events(action,entity_type,entity_id,branch_id,module,redacted_details) VALUES('verified_'||v_action,'payment',v_payment.id,v_payment.branch_id,'payments',jsonb_build_object('provider',v_provider,'previous_status',v_old_status));

 ELSIF p_operation='claim_notification' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['job_id']);
   SELECT * INTO v_job FROM private.integration_jobs WHERE id=(p_request->>'job_id')::uuid AND kind='dispatch_notification' FOR UPDATE;
   PERFORM private.rpc_require(FOUND,'notification_job_unavailable');
   IF v_job.status='completed' THEN RETURN jsonb_build_object('completed',true,'result',v_job.result_reference); END IF;
   PERFORM private.rpc_require((v_job.status IN ('pending','failed') AND v_job.next_attempt_at<=now()) OR (v_job.status='processing' AND v_job.locked_until<now()),'notification_job_busy','40001');
   SELECT * INTO v_notification FROM public.notifications WHERE id=v_job.aggregate_id FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND EXISTS(SELECT 1 FROM public.profiles WHERE id=v_notification.recipient_id AND status='active'),'notification_recipient_unavailable');
   SELECT to_jsonb(p) INTO v_policy FROM public.user_preferences p WHERE profile_id=v_notification.recipient_id;
   PERFORM private.rpc_require(v_policy IS NOT NULL,'notification_preferences_required','55000');
   PERFORM private.rpc_require(v_notification.category IN ('order_update','assignment_update') AND v_policy->>'order_updates'='true','notification_channel_policy_not_configured','55000');
   PERFORM private.rpc_require(v_policy->>'push'='true','push_not_opted_in','55000');
   SELECT jsonb_agg(jsonb_build_object('device_id',id,'provider',push_provider,'token',push_token)) INTO v_data FROM public.notification_devices
     WHERE profile_id=v_notification.recipient_id AND permission_status='granted' AND revoked_at IS NULL;
   PERFORM private.rpc_require(v_data IS NOT NULL,'no_opted_in_push_devices','55000');
   v_lease=gen_random_uuid();UPDATE private.integration_jobs SET status='processing',attempts=attempts+1,locked_until=now()+interval '90 seconds',lease_token=v_lease WHERE id=v_job.id;
   v_result=jsonb_build_object('completed',false,'job_id',v_job.id,'lease_token',v_lease,'notification',jsonb_build_object('id',v_notification.id,'title',v_notification.title,'body',v_notification.body,'data',v_notification.data),'devices',v_data);

 ELSIF p_operation='finish_notification' THEN
   SELECT * INTO v_job FROM private.integration_jobs WHERE id=(p_request->>'job_id')::uuid AND kind='dispatch_notification' FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND v_job.lease_token=(p_request->>'lease_token')::uuid AND v_job.status='processing','stale_notification_lease','40001');
   v_data=p_request->'result';
   PERFORM private.rpc_require(v_data->>'accepted'='true' AND v_data->>'notification_id'=v_job.aggregate_id::text AND length(v_data->>'receipt_id') BETWEEN 1 AND 200,'verified_dispatch_receipt_required');
   UPDATE public.notifications SET delivery_state=delivery_state||jsonb_build_object('push',jsonb_build_object('status','accepted','receipt_id',v_data->>'receipt_id','accepted_at',now())) WHERE id=v_job.aggregate_id;
   v_result=jsonb_build_object('notification_id',v_job.aggregate_id,'accepted',true);
   UPDATE private.integration_jobs SET status='completed',completed_at=now(),locked_until=NULL,result_reference=v_result WHERE id=v_job.id;
   INSERT INTO private.audit_events(action,entity_type,entity_id,module) VALUES('notification_dispatched','notification',v_job.aggregate_id,'service_desk');

 ELSIF p_operation='prepare_account_deletion' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['job_id','policy_version']);
   SELECT * INTO v_job FROM private.integration_jobs WHERE id=(p_request->>'job_id')::uuid AND kind='process_account_deletion' FOR UPDATE;
   PERFORM private.rpc_require(FOUND,'deletion_job_unavailable');
   IF v_job.status='completed' THEN RETURN jsonb_build_object('completed',true,'result',v_job.result_reference); END IF;
   v_policy=private.rpc_policy('privacy');
   PERFORM private.rpc_require(v_policy->>'deletion_policy_version'=p_request->>'policy_version' AND length(v_policy->>'deletion_policy_version') BETWEEN 1 AND 100 AND v_policy->>'deletion_executor'='approved_adapter_v1','approved_retention_policy_required','55000');
   PERFORM private.rpc_require((v_job.status IN ('pending','failed') AND v_job.next_attempt_at<=now()) OR (v_job.status='processing' AND v_job.locked_until<now()),'deletion_job_busy','40001');
   SELECT * INTO v_privacy FROM public.privacy_requests WHERE id=v_job.aggregate_id FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND v_privacy.status IN ('approved','processing') AND v_privacy.reviewed_by IS NOT NULL AND v_privacy.identity_verified_at IS NOT NULL,'approved_verified_privacy_request_required');
   SELECT * INTO v_target FROM public.profiles WHERE id=v_privacy.profile_id FOR UPDATE;
   IF v_job.payload ? 'auth_user_id' THEN
     PERFORM private.rpc_require(v_job.payload->>'profile_id'=v_target.id::text AND v_job.payload->>'policy_version'=p_request->>'policy_version'
       AND v_privacy.status='processing' AND (v_target.auth_user_id IS NULL OR v_target.auth_user_id=(v_job.payload->>'auth_user_id')::uuid),'deletion_identity_or_policy_changed','55000');
   ELSE PERFORM private.rpc_require(v_target.auth_user_id IS NOT NULL AND v_target.status='active','active_deletion_subject_required'); END IF;
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.role_assignments WHERE profile_id=v_target.id AND is_active AND starts_at<=now() AND (ends_at IS NULL OR ends_at>now())),'active_staff_requires_access_review','55000');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.orders WHERE customer_id=v_target.id AND processing_status NOT IN ('delivered','cancelled')),'open_orders_require_review','55000');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.payments WHERE customer_id=v_target.id AND status='pending'),'pending_payments_require_review','55000');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.customer_balance_entries WHERE customer_id=v_target.id GROUP BY branch_id,balance_type,currency HAVING sum(amount_paise)<>0),'balances_require_review','55000');
   v_lease=gen_random_uuid();UPDATE private.integration_jobs SET status='processing',attempts=attempts+1,locked_until=now()+interval '90 seconds',lease_token=v_lease,
     payload=payload||jsonb_build_object('auth_user_id',coalesce((v_job.payload->>'auth_user_id')::uuid,v_target.auth_user_id),'profile_id',v_target.id,'policy_version',p_request->>'policy_version') WHERE id=v_job.id;
   UPDATE public.privacy_requests SET status='processing' WHERE id=v_privacy.id;
   v_result=jsonb_build_object('completed',false,'job_id',v_job.id,'lease_token',v_lease,'privacy_request_id',v_privacy.id,'profile_id',v_target.id,'auth_user_id',coalesce((v_job.payload->>'auth_user_id')::uuid,v_target.auth_user_id),'policy_version',p_request->>'policy_version');

 ELSIF p_operation='finish_account_deletion' THEN
   SELECT * INTO v_job FROM private.integration_jobs WHERE id=(p_request->>'job_id')::uuid AND kind='process_account_deletion' FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND v_job.lease_token=(p_request->>'lease_token')::uuid AND v_job.status='processing','stale_deletion_lease','40001');
   SELECT * INTO v_privacy FROM public.privacy_requests WHERE id=v_job.aggregate_id FOR UPDATE;
   v_data=p_request->'result';v_policy=private.rpc_policy('privacy');
   PERFORM private.rpc_require(v_data->>'policy_version'=v_policy->>'deletion_policy_version' AND v_data->>'policy_version'=v_job.payload->>'policy_version'
     AND v_data->>'auth_user_id'=v_job.payload->>'auth_user_id' AND v_job.payload->>'profile_id'=v_privacy.profile_id::text
     AND v_data->>'privacy_request_id'=v_privacy.id::text AND v_data->>'completed'='true' AND jsonb_typeof(v_data->'retention_summary')='object','retention_executor_confirmation_required');
   SELECT * INTO v_target FROM public.profiles WHERE id=v_privacy.profile_id FOR UPDATE;
   PERFORM private.rpc_require(v_target.auth_user_id IS NULL AND v_target.status='anonymized' AND v_target.identity_status='anonymized' AND v_target.anonymized_at IS NOT NULL,'identity_cleanup_not_verified','55000');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM auth.users WHERE id=(v_data->>'auth_user_id')::uuid),'auth_deletion_not_verified','55000');
   UPDATE public.privacy_requests SET status='completed',retention_summary=v_data->'retention_summary',completed_at=now() WHERE id=v_privacy.id;
   v_result=jsonb_build_object('privacy_request_id',v_privacy.id,'completed',true);
   UPDATE private.integration_jobs SET status='completed',completed_at=now(),locked_until=NULL,result_reference=v_result WHERE id=v_job.id;
   INSERT INTO private.audit_events(action,entity_type,entity_id,module,redacted_details) VALUES('account_deletion_completed','privacy_request',v_privacy.id,'privacy',jsonb_build_object('policy_version',v_data->>'policy_version'));
 END IF;
 IF p_operation IN ('manage_staff_access','prepare_payment_session','prepare_payment_refund') THEN PERFORM set_config('request.jwt.claims',coalesce(v_previous_claims,''),true); END IF;
 RETURN v_result;
END $function$;
CREATE OR REPLACE FUNCTION public.admin_session()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT coalesce((
    SELECT jsonb_build_object('allowed',true,'profile_id',p.id,'name',p.full_name,'email',p.email)
    FROM public.profiles p JOIN auth.users u ON u.id=p.auth_user_id
    WHERE p.id=private.current_profile_id() AND lower(u.email)='admin@gmail.com'
      AND lower(p.email)='admin@gmail.com' AND u.email_confirmed_at IS NOT NULL
      AND NOT coalesce(u.is_anonymous,false) AND (u.banned_until IS NULL OR u.banned_until<now())
      AND private.has_permission(NULL::uuid,'permissions','manage_access','admin')
      AND EXISTS(SELECT 1 FROM public.role_assignments m JOIN public.roles r ON r.id=m.role_id
        WHERE m.profile_id=p.id AND m.branch_id IS NULL AND m.is_active AND m.starts_at<=now()
          AND (m.ends_at IS NULL OR m.ends_at>now()) AND r.code='super_admin' AND r.is_system_protected AND r.status='active')
  ), jsonb_build_object('allowed',false))
$function$;
CREATE FUNCTION private.profile_user_type(p_profile uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $function$
 SELECT CASE WHEN EXISTS(SELECT 1 FROM public.role_assignments a JOIN public.roles r ON r.id=a.role_id WHERE a.profile_id=p_profile AND a.branch_id IS NULL AND r.is_system_protected AND r.code='super_admin') THEN 'super_admin'
 WHEN EXISTS(SELECT 1 FROM public.role_assignments WHERE profile_id=p_profile) OR EXISTS(SELECT 1 FROM public.staff_terms WHERE staff_id=p_profile) THEN 'staff' ELSE 'customer' END
$function$;
CREATE FUNCTION private.set_profile_user_type() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $function$
BEGIN NEW.user_type=private.profile_user_type(NEW.id); RETURN NEW; END $function$;
CREATE FUNCTION private.refresh_profile_user_types() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $function$
DECLARE old_data jsonb; new_data jsonb;
BEGIN
 old_data=CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
 new_data=CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) ELSE '{}'::jsonb END;
 IF TG_TABLE_NAME='roles' THEN
  UPDATE public.profiles p SET user_type=private.profile_user_type(p.id) WHERE EXISTS(SELECT 1 FROM public.role_assignments a WHERE a.profile_id=p.id AND a.role_id IN ((old_data->>'id')::uuid,(new_data->>'id')::uuid)) AND p.user_type IS DISTINCT FROM private.profile_user_type(p.id);
 ELSE
  UPDATE public.profiles p SET user_type=private.profile_user_type(p.id) WHERE p.id IN (coalesce((old_data->>'profile_id')::uuid,(old_data->>'staff_id')::uuid),coalesce((new_data->>'profile_id')::uuid,(new_data->>'staff_id')::uuid)) AND p.user_type IS DISTINCT FROM private.profile_user_type(p.id);
 END IF;
 RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION private.profile_user_type(uuid),private.set_profile_user_type(),private.refresh_profile_user_types() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER set_profile_user_type BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.set_profile_user_type();
CREATE TRIGGER refresh_profile_user_types AFTER INSERT OR UPDATE OR DELETE ON public.role_assignments FOR EACH ROW EXECUTE FUNCTION private.refresh_profile_user_types();
CREATE TRIGGER refresh_profile_user_types AFTER INSERT OR UPDATE OR DELETE ON public.staff_terms FOR EACH ROW EXECUTE FUNCTION private.refresh_profile_user_types();
CREATE TRIGGER refresh_profile_user_types AFTER UPDATE OF code,is_system_protected ON public.roles FOR EACH ROW EXECUTE FUNCTION private.refresh_profile_user_types();
UPDATE public.profiles p SET user_type=private.profile_user_type(p.id),identity_status=CASE WHEN EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p.auth_user_id AND lower(u.email)='admin@gmail.com' AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<now())) AND p.identity_status='unverified' THEN 'verified' ELSE p.identity_status END
 WHERE p.user_type IS DISTINCT FROM private.profile_user_type(p.id) OR (p.identity_status='unverified' AND EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p.auth_user_id AND lower(u.email)='admin@gmail.com' AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<now())));
-- Source scans of Admin, website and both Flutter lib trees found no consumers;
-- pg_depend found only self dependencies; retiring with RESTRICT still fails closed.
DROP VIEW public.branch_catalog_prices RESTRICT;
DROP VIEW public.catalog_items RESTRICT;
NOTIFY pgrst,'reload schema';
