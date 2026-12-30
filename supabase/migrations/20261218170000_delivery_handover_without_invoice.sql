-- Delivery handover may complete from the verified order charge and payment
-- ledger before an invoice is issued. Invoice validation remains unchanged
-- for billing and for every path that still calls rpc_allow_due_handover.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';

CREATE OR REPLACE FUNCTION private.rpc_allow_delivery_handover(p_order_id uuid,p_reason text) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_policy jsonb;
  v_limit bigint;
  v_due bigint;
  v_charge bigint;
  v_paid bigint;
  v_invoice_exists boolean;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id=p_order_id;
  PERFORM private.rpc_require(FOUND,'record_unavailable','42501');
  SELECT EXISTS(
    SELECT 1 FROM public.invoices
    WHERE order_id=p_order_id AND status='issued' AND document_type='invoice'
  ) INTO v_invoice_exists;

  IF v_invoice_exists THEN
    v_due=private.rpc_order_due(p_order_id);
  ELSE
    SELECT coalesce(sum(amount_paise),0) INTO v_charge
    FROM public.order_items WHERE order_id=p_order_id;
    SELECT coalesce(sum(CASE a.allocation_type WHEN 'reversal' THEN -a.amount_paise ELSE a.amount_paise END),0)
      INTO v_paid
    FROM public.payment_allocations a
    JOIN public.payments p ON p.id=a.payment_id AND p.status='succeeded'
    WHERE a.order_id=p_order_id;
    v_due=greatest(v_charge-coalesce(v_paid,0),0);
  END IF;

  IF v_due>0 THEN
    SELECT payment_policy INTO v_policy FROM public.branches WHERE id=v_order.branch_id;
    PERFORM private.rpc_require(v_policy->>'allow_due_handover'='true','due_handover_not_authorized','55000');
    PERFORM private.rpc_reason(p_reason);
    SELECT credit_limit_paise INTO v_limit FROM public.customer_branches WHERE id=v_order.customer_branch_account_id;
    PERFORM private.rpc_require(v_limit IS NOT NULL,'policy_not_configured:customer_credit_limit','55000');
    PERFORM private.rpc_require(private.rpc_credit_exposure(v_order.customer_id,v_order.branch_id)+coalesce((
      SELECT sum(amount_paise) FROM public.customer_balance_entries
      WHERE customer_id=v_order.customer_id AND branch_id=v_order.branch_id
        AND balance_type='wallet_dues' AND currency=v_order.currency
    ),0)<=v_limit,'credit_limit_exceeded','23514');
  END IF;
END $$;

DO $migration$
DECLARE
  definition text := pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure);
  confirm_old text := $old$IF v_f.type='delivery' THEN PERFORM private.rpc_allow_due_handover(v_order.id,p_request->>'reason'); END IF;$old$;
  complete_old text := $old$PERFORM private.rpc_require(v_f.type='delivery' AND v_f.status='customer_handover' AND v_f.customer_handover_at IS NOT NULL,'confirmed_customer_handover_required','55000');
     PERFORM private.rpc_allow_due_handover(v_order.id,p_request->>'reason');$old$;
  confirm_new text := $new$IF v_f.type='delivery' THEN PERFORM private.rpc_allow_delivery_handover(v_order.id,p_request->>'reason'); END IF;$new$;
  complete_new text := $new$PERFORM private.rpc_require(v_f.type='delivery' AND v_f.status='customer_handover' AND v_f.customer_handover_at IS NOT NULL,'confirmed_customer_handover_required','55000');
     PERFORM private.rpc_allow_delivery_handover(v_order.id,p_request->>'reason');$new$;
BEGIN
  PERFORM private.rpc_require(definition IS NOT NULL,'delivery_rpc_unavailable','55000');
  PERFORM private.rpc_require(length(definition)-length(replace(definition,confirm_old,''))=length(confirm_old),'delivery_confirm_handover_rpc_shape_changed','55000');
  PERFORM private.rpc_require(length(definition)-length(replace(definition,complete_old,''))=length(complete_old),'delivery_complete_rpc_shape_changed','55000');
  definition=replace(definition,confirm_old,confirm_new);
  definition=replace(definition,complete_old,complete_new);
  EXECUTE definition;
END
$migration$;

NOTIFY pgrst,'reload schema';
COMMIT;
