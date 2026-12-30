-- Replace handover OTP with camera evidence and item confirmation; Auth/login OTP is untouched.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
LOCK TABLE private.handover_challenges IN ACCESS EXCLUSIVE MODE;
DO $preflight$ BEGIN
 IF EXISTS(SELECT 1 FROM private.handover_challenges) THEN RAISE EXCEPTION 'Handover OTP history exists: preserve and review before removal'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private') AND p.prosrc ILIKE '%handover_challenges%' AND p.proname<>'rpc_orders') THEN RAISE EXCEPTION 'Unexpected OTP dependency'; END IF;
END $preflight$;
ALTER TABLE public.order_fulfillments RENAME COLUMN customer_verified_at TO customer_handover_at;
COMMENT ON COLUMN public.order_fulfillments.customer_handover_at IS 'Immutable customer handover completion time. New handovers require approved camera evidence and explicit item confirmation; historical values are preserved.';
CREATE OR REPLACE FUNCTION private.validate_record_relationships() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE row_data jsonb=to_jsonb(NEW); old_data jsonb; branch uuid; customer uuid; original public.payments%ROWTYPE;
  related public.customer_balance_entries%ROWTYPE; order_row public.orders%ROWTYPE; f public.order_fulfillments%ROWTYPE;
BEGIN
  IF TG_OP='UPDATE' THEN
    old_data=to_jsonb(OLD);
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Record identity is immutable' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_TABLE_NAME='staff_memberships' THEN
    IF NEW.branch_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.access_roles r WHERE r.id=NEW.role_id AND r.is_system_protected) THEN
      RAISE EXCEPTION 'Only protected system roles can have global membership' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='access_roles' AND TG_OP='UPDATE' THEN
    IF OLD.is_system_protected AND NEW IS DISTINCT FROM OLD THEN
      RAISE EXCEPTION 'Protected system role cannot be edited' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='access_role_permissions' AND TG_OP='UPDATE' THEN
    IF EXISTS(SELECT 1 FROM public.access_roles r WHERE r.id=OLD.role_id AND r.is_system_protected) THEN
      RAISE EXCEPTION 'Protected system grants cannot be edited' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='catalog_items' AND row_data->>'parent_id' IS NOT NULL THEN
    IF EXISTS(WITH RECURSIVE parents AS (
      SELECT c.id,c.parent_id FROM public.catalog_items c WHERE c.id=NEW.parent_id
      UNION SELECT c.id,c.parent_id FROM public.catalog_items c JOIN parents p ON c.id=p.parent_id
    ) SELECT 1 FROM parents WHERE id=NEW.id) THEN
      RAISE EXCEPTION 'Catalog hierarchy cannot contain a cycle' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='branch_catalog_prices' THEN
    IF EXISTS(SELECT 1 FROM public.catalog_items c WHERE c.id=NEW.catalog_item_id AND c.kind='category') THEN
      RAISE EXCEPTION 'Categories are not billable catalog items' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='order_items' THEN
    SELECT * INTO order_row FROM public.orders WHERE id=NEW.order_id;
    IF order_row.pricing_status='finalized' THEN
      RAISE EXCEPTION 'Finalized order lines require a financial correction' USING ERRCODE='23514';
    END IF;
    IF NEW.price_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.branch_catalog_prices p
      WHERE p.id=NEW.price_id AND p.branch_id=order_row.branch_id AND p.catalog_item_id=NEW.catalog_item_id) THEN
      RAISE EXCEPTION 'Order price must match its branch and catalog item' USING ERRCODE='23514';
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
  ELSIF TG_TABLE_NAME='work_tasks' THEN
    IF NEW.customer_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.customer_branch_accounts a WHERE a.customer_id=NEW.customer_id AND a.branch_id=NEW.branch_id) THEN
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
END $$;
CREATE OR REPLACE FUNCTION private.protect_record_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
  ELSIF TG_TABLE_NAME='access_roles' AND (j->>'is_system_protected')::boolean THEN
    RAISE EXCEPTION 'Protected role cannot be deleted' USING ERRCODE='23514';
  END IF;
  RETURN OLD;
END $$;
CREATE OR REPLACE FUNCTION private.rpc_orders(p_operation text,p_request jsonb,p_actor uuid,p_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE v_order public.orders%ROWTYPE; v_f public.order_fulfillments%ROWTYPE; v_slot public.branch_booking_slots%ROWTYPE; v_branch public.branches%ROWTYPE;
 v_customer public.profiles%ROWTYPE; v_terms public.staff_employment_terms%ROWTYPE; v_account uuid; v_id uuid; v_quote jsonb; v_item jsonb; v_old text; v_new text;
 v_action text=p_request->>'action'; v_reason text; v_customer_id uuid; v_staff uuid; v_count integer; v_policy jsonb; v_line public.order_items%ROWTYPE;
 v_sub bigint=0; v_discount bigint=0; v_tax bigint=0; v_amount bigint; v_quantity numeric; v_position integer; v_discount_used bigint=0;v_gross_seen bigint=0; v_number text;
 v_quote_request jsonb;v_new_address public.customer_addresses%ROWTYPE;v_address_id uuid;v_lines jsonb='[]'::jsonb; v_invoice public.invoices%ROWTYPE; v_settings public.organization_settings%ROWTYPE; v_contact jsonb; v_source text;
BEGIN
 IF p_operation='quote_order' THEN RETURN private.rpc_quote(p_request,p_actor);
 ELSIF p_operation='lookup_customer_for_order' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['branch_id','phone_e164']);
   PERFORM private.rpc_require(p_request->>'phone_e164' ~ '^\+[1-9][0-9]{7,14}$','invalid_phone');
   SELECT count(*) INTO v_count FROM public.profiles p JOIN public.customer_branch_accounts a ON a.customer_id=p.id
     WHERE a.branch_id=(p_request->>'branch_id')::uuid AND p.phone_e164=p_request->>'phone_e164' AND p.status='active' AND a.status='active';
   PERFORM private.rpc_require(v_count<=1,'ambiguous_customer_contact','23514');
   SELECT jsonb_build_object('customer_id',p.id,'full_name',p.full_name,'phone_e164',p.phone_e164,'email',p.email,'branch_id',a.branch_id,'segment',a.segment)
     INTO v_quote FROM public.profiles p JOIN public.customer_branch_accounts a ON a.customer_id=p.id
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
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.profiles p JOIN public.customer_branch_accounts a ON a.customer_id=p.id WHERE a.branch_id=v_branch.id AND p.phone_e164=p_request->'new_customer'->>'phone_e164' AND p.status='active'),'existing_customer_requires_customer_id');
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
   INSERT INTO public.customer_branch_accounts(customer_id,branch_id,joined_on,created_by)
     VALUES(v_customer_id,v_branch.id,(now() AT TIME ZONE v_branch.timezone)::date,p_actor) ON CONFLICT(customer_id,branch_id) DO NOTHING;
   PERFORM private.rpc_lock_customer(v_customer_id,v_branch.id);
   v_quote=private.rpc_quote(v_quote_request,p_actor);
   SELECT id INTO v_account FROM public.customer_branch_accounts WHERE customer_id=v_customer_id AND branch_id=v_branch.id;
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
     INSERT INTO public.order_items(order_id,catalog_item_id,price_id,line_type,description,catalog_code_snapshot,billing_unit,estimated_quantity,unit_price_paise,tax_rate_bps,amount_paise,position)
     VALUES(v_id,(v_item->>'catalog_item_id')::uuid,(v_item->>'price_id')::uuid,v_item->>'line_type',v_item->>'description',v_item->>'code',v_item->>'billing_unit',(v_item->>'quantity')::numeric,(v_item->>'unit_price_paise')::bigint,(v_item->>'tax_rate_bps')::integer,(v_item->>'amount_paise')::bigint,(v_item->>'position')::integer);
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
   SELECT * INTO v_terms FROM public.staff_employment_terms WHERE staff_id=v_staff AND branch_id=v_order.branch_id AND employment_status='active' AND effective_from<=now() AND (effective_until IS NULL OR effective_until>now()) FOR SHARE;
   PERFORM private.rpc_require(FOUND AND v_terms.rider_availability='available' AND v_terms.rider_capacity IS NOT NULL AND private.is_active_staff(v_staff,v_order.branch_id),'rider_unavailable');
   PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.staff_memberships m JOIN public.access_role_permissions g ON g.role_id=m.role_id WHERE m.profile_id=v_staff AND m.branch_id=v_order.branch_id AND m.is_active AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now()) AND g.workspace='partner' AND g.module='delivery' AND g.action='manage'),'rider_delivery_permission_required');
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
     IF v_line.price_id IS NOT NULL THEN PERFORM private.rpc_require(v_quantity>=(SELECT minimum_quantity FROM public.branch_catalog_prices WHERE id=v_line.price_id),'quantity_below_agreed_minimum'); END IF;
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
     v_lines=v_lines||jsonb_build_array(jsonb_build_object('order_item_id',v_line.id,'description',v_line.description,'code',v_line.catalog_code_snapshot,'quantity',v_line.actual_quantity,'unit',v_line.billing_unit,'unit_price_paise',v_line.unit_price_paise,'amount_paise',v_line.amount_paise,'discount_paise',v_amount,'tax_rate_bps',v_line.tax_rate_bps,'tax_paise',round((v_line.amount_paise-v_amount)::numeric*v_line.tax_rate_bps/10000)::bigint));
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
END $$;
DO $dependencies$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private') AND p.prosrc ILIKE '%handover_challenges%') THEN RAISE EXCEPTION 'Remaining OTP function dependency'; END IF;
END $dependencies$;
-- RESTRICT deliberately refuses unknown catalog dependencies. The table is verified empty above.
DROP TABLE private.handover_challenges RESTRICT;
COMMIT;
