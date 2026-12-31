-- Add wallet breakdown to the existing order-scoped reader. Its authorization
-- check and all payment, booking and RLS behavior remain unchanged.
CREATE OR REPLACE FUNCTION private.workspace_order_amounts(p_order uuid,p_workspace text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_branch uuid; v_customer uuid; v_currency text; v_invoice public.invoices%ROWTYPE;
 v_paid bigint; v_net bigint; v_refunded bigint; v_wallet_used bigint; v_paid_at timestamptz;
BEGIN
 SELECT branch_id,customer_id,currency INTO v_branch,v_customer,v_currency
 FROM public.orders WHERE id=p_order;
 IF v_branch IS NULL OR NOT private.workspace_can_read_order(v_branch,p_workspace) THEN
   RAISE EXCEPTION 'Order access denied' USING ERRCODE='42501';
 END IF;
 SELECT * INTO v_invoice FROM public.invoices WHERE order_id=p_order AND document_type='invoice'
   AND status<>'void' ORDER BY (status='issued') DESC,revision DESC LIMIT 1;
 SELECT coalesce(sum(a.amount_paise) FILTER (WHERE a.allocation_type='payment'),0),
   coalesce(sum(CASE WHEN a.allocation_type='payment' THEN a.amount_paise ELSE -a.amount_paise END),0),
   coalesce(sum(a.amount_paise) FILTER (WHERE a.allocation_type='payment'
     AND p.method='wallet' AND p.purpose='order'),0),
   max(p.verified_at) INTO v_paid,v_net,v_wallet_used,v_paid_at
 FROM public.payment_allocations a JOIN public.payments p ON p.id=a.payment_id
 WHERE a.order_id=p_order AND p.status='succeeded';
 SELECT coalesce(sum(amount_paise),0) INTO v_refunded FROM public.payments
 WHERE order_id=p_order AND purpose='refund' AND status='succeeded';
 RETURN jsonb_build_object('invoice_number',v_invoice.document_number,
   'invoice_issued',v_invoice.status='issued','invoice_total_paise',
   CASE WHEN v_invoice.status='issued' THEN v_invoice.total_paise END,
   'paid_paise',v_paid,'net_paid_paise',v_net,'refunded_paise',v_refunded,'paid_at',v_paid_at,
   'wallet_used_paise',v_wallet_used,
   'wallet_balance_paise',private.rpc_wallet_available(v_customer,v_branch,v_currency),
   'due_paise',private.rpc_order_balance(p_order));
END $$;
REVOKE ALL ON FUNCTION private.workspace_order_amounts(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.workspace_order_amounts(uuid,text) TO authenticated;
