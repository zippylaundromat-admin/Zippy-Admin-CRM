-- Keep customer wallet spending in the same transaction as order creation.
-- The existing business RPCs retain their authorization, branch policy, balance,
-- allocation and per-operation idempotency checks.
CREATE OR REPLACE FUNCTION public.place_order(p_request jsonb, p_request_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_amount bigint;
  v_order jsonb;
  v_order_row public.orders%ROWTYPE;
  v_rules jsonb;
  v_available bigint;
  v_limit bigint;
  v_payment_id uuid;
  v_actor uuid;
BEGIN
  IF p_request ? 'wallet_amount_paise' THEN
    IF jsonb_typeof(p_request->'wallet_amount_paise') <> 'number'
       OR (p_request->>'wallet_amount_paise') !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'invalid_wallet_amount' USING ERRCODE = '23514';
    END IF;
    v_amount := (p_request->>'wallet_amount_paise')::bigint;
    IF v_amount <= 0 THEN
      RAISE EXCEPTION 'invalid_wallet_amount' USING ERRCODE = '23514';
    END IF;
  END IF;

  v_order := private.business_rpc('place_order', p_request - 'wallet_amount_paise', p_request_id);
  IF v_amount IS NULL THEN
    RETURN v_order;
  END IF;
  v_actor := private.current_profile_id();
  SELECT * INTO v_order_row FROM public.orders WHERE id = (v_order->>'order_id')::uuid;
  IF v_actor IS DISTINCT FROM v_order_row.customer_id THEN
    RAISE EXCEPTION 'customer_wallet_approval_required' USING ERRCODE = '42501';
  END IF;
  PERFORM private.rpc_verified(v_actor);
  PERFORM private.rpc_lock_customer(v_actor, v_order_row.branch_id);
  SELECT id INTO v_payment_id FROM public.payments
   WHERE idempotency_key = v_actor::text || ':booking-wallet:' || p_request_id::text
     AND order_id = v_order_row.id AND purpose = 'order' AND method = 'wallet'
     AND status = 'succeeded' AND amount_paise = v_amount;
  IF FOUND THEN
    RETURN v_order || jsonb_build_object('wallet_payment_id', v_payment_id,
                                         'wallet_used_paise', v_amount);
  END IF;
  v_rules := private.rpc_wallet_rules(v_order_row.branch_id);
  IF v_rules->>'clear_dues_before_wallet' = 'true' AND EXISTS (
    SELECT 1 FROM public.customer_balance_entries
     WHERE customer_id = v_actor AND branch_id = v_order_row.branch_id
       AND currency = v_order_row.currency AND balance_type = 'wallet_dues'
    GROUP BY customer_id HAVING sum(amount_paise) > 0
  ) THEN
    RAISE EXCEPTION 'clear_wallet_dues_first' USING ERRCODE = '23514';
  END IF;
  v_limit := floor((v_order->>'total_paise')::bigint::numeric *
                   (v_rules->>'wallet_percent_bps')::integer / 10000)::bigint;
  v_available := private.rpc_wallet_available(v_actor, v_order_row.branch_id,
                                               v_order_row.currency, v_order_row.id);
  IF (v_order->>'total_paise')::bigint < (v_rules->>'wallet_minimum_order_paise')::bigint
     OR v_available < (v_rules->>'wallet_minimum_balance_paise')::bigint
     OR v_amount > least(v_limit, v_available, private.rpc_order_balance(v_order_row.id)) THEN
    RAISE EXCEPTION 'wallet_limit_or_balance_exceeded' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.payments(customer_id, branch_id, order_id, purpose, method,
                              status, amount_paise, currency, recorded_by,
                              collection_source, verified_at, idempotency_key)
  VALUES(v_actor, v_order_row.branch_id, v_order_row.id, 'order', 'wallet',
         'succeeded', v_amount, v_order_row.currency, v_actor, 'internal', now(),
         v_actor::text || ':booking-wallet:' || p_request_id::text)
  RETURNING id INTO v_payment_id;
  PERFORM private.rpc_debit_wallet(v_actor, v_order_row.branch_id, v_order_row.currency,
                                   v_amount, v_order_row.id, v_payment_id, v_actor,
                                   'Customer-authorized booking payment',
                                   v_actor::text || ':booking-wallet:' || p_request_id::text);
  INSERT INTO public.payment_allocations(payment_id, order_id, amount_paise, allocation_type)
  VALUES(v_payment_id, v_order_row.id, v_amount, 'payment');
  PERFORM private.rpc_event(v_order_row.id, NULL, v_actor, p_request_id,
                            'wallet_payment_recorded', NULL, 'succeeded');
  RETURN v_order || jsonb_build_object('wallet_payment_id', v_payment_id,
                                       'wallet_used_paise', v_amount);
END
$function$;

REVOKE ALL ON FUNCTION public.place_order(jsonb, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.place_order(jsonb, uuid) TO authenticated;
