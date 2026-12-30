-- Read existing bookings only. No account, booking, role, or existing RLS changes.
-- Scope is derived from the authenticated identity, never from frontend branch IDs.
CREATE OR REPLACE FUNCTION private.workspace_can_read_order(p_branch uuid, p_workspace text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN p_workspace='admin' THEN
   coalesce((public.admin_session()->>'allowed')::boolean,false)
 WHEN p_workspace='crm' THEN EXISTS (
   SELECT 1 FROM jsonb_array_elements(coalesce(public.crm_session()->'grants','[]'::jsonb)) g
   WHERE g->>'branchId'=p_branch::text AND g->>'module'='orders'
     AND g->>'action' IN ('view','manage'))
 ELSE false END
$$;
REVOKE ALL ON FUNCTION private.workspace_can_read_order(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.workspace_can_read_order(uuid,text) TO authenticated;

-- Orders viewers need balances, not unrestricted invoices or payment records.
-- This helper returns only aggregates for an explicitly authorized booking.
CREATE OR REPLACE FUNCTION private.workspace_order_amounts(p_order uuid,p_workspace text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_branch uuid; v_invoice public.invoices%ROWTYPE; v_paid bigint; v_net bigint;
 v_refunded bigint; v_paid_at timestamptz;
BEGIN
 SELECT branch_id INTO v_branch FROM public.orders WHERE id=p_order;
 IF v_branch IS NULL OR NOT private.workspace_can_read_order(v_branch,p_workspace) THEN
   RAISE EXCEPTION 'Order access denied' USING ERRCODE='42501';
 END IF;
 SELECT * INTO v_invoice FROM public.invoices WHERE order_id=p_order AND document_type='invoice'
   AND status<>'void' ORDER BY (status='issued') DESC,revision DESC LIMIT 1;
 SELECT coalesce(sum(a.amount_paise) FILTER (WHERE a.allocation_type='payment'),0),
   coalesce(sum(CASE WHEN a.allocation_type='payment' THEN a.amount_paise ELSE -a.amount_paise END),0),
   max(p.verified_at) INTO v_paid,v_net,v_paid_at
 FROM public.payment_allocations a JOIN public.payments p ON p.id=a.payment_id
 WHERE a.order_id=p_order AND p.status='succeeded';
 SELECT coalesce(sum(amount_paise),0) INTO v_refunded FROM public.payments
 WHERE order_id=p_order AND purpose='refund' AND status='succeeded';
 RETURN jsonb_build_object('invoice_number',v_invoice.document_number,
   'invoice_issued',v_invoice.status='issued','invoice_total_paise',
   CASE WHEN v_invoice.status='issued' THEN v_invoice.total_paise END,
   'paid_paise',v_paid,'net_paid_paise',v_net,'refunded_paise',v_refunded,'paid_at',v_paid_at,
   'due_paise',private.rpc_order_balance(p_order));
END $$;
REVOKE ALL ON FUNCTION private.workspace_order_amounts(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.workspace_order_amounts(uuid,text) TO authenticated;

-- Invoker rights retain orders/items/events RLS in addition to workspace scope.
-- Keyset pagination avoids the Data API row cap and duplicate boundary rows.
CREATE OR REPLACE FUNCTION public.workspace_orders(p_workspace text,p_before_at timestamptz DEFAULT NULL,
 p_before_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE v_rows jsonb;
BEGIN
 IF p_workspace NOT IN ('admin','crm') OR p_workspace IS NULL THEN
   RAISE EXCEPTION 'Invalid workspace' USING ERRCODE='22023';
 END IF;
 IF (p_before_at IS NULL) <> (p_before_id IS NULL) THEN
   RAISE EXCEPTION 'Incomplete cursor' USING ERRCODE='22023';
 END IF;
 IF p_workspace='admin' AND NOT coalesce((public.admin_session()->>'allowed')::boolean,false) THEN
   RAISE EXCEPTION 'Admin access denied' USING ERRCODE='42501';
 END IF;
 IF p_workspace='crm' AND public.crm_session() IS NULL THEN
   RAISE EXCEPTION 'CRM access denied' USING ERRCODE='42501';
 END IF;
 SELECT coalesce(jsonb_agg(row_data ORDER BY created_at DESC,id DESC),'[]'::jsonb) INTO v_rows
 FROM (
   SELECT o.id,o.created_at,to_jsonb(o)||jsonb_build_object(
     'items',coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.position) FROM public.order_items i WHERE i.order_id=o.id),'[]'::jsonb),
     'events',coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.occurred_at,e.id) FROM public.order_events e WHERE e.order_id=o.id),'[]'::jsonb),
     'amounts',private.workspace_order_amounts(o.id,p_workspace)) AS row_data
   FROM public.orders o
   WHERE private.workspace_can_read_order(o.branch_id,p_workspace)
     AND (p_before_at IS NULL OR (o.created_at,o.id)<(p_before_at,p_before_id))
   ORDER BY o.created_at DESC,o.id DESC LIMIT 200
 ) page;
 RETURN v_rows;
END $$;
REVOKE ALL ON FUNCTION public.workspace_orders(text,timestamptz,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workspace_orders(text,timestamptz,uuid) TO authenticated;
