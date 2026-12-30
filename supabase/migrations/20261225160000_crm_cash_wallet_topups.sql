-- Cash receipt into a wallet is separate from spending wallet credit on an order.
-- Branch-scoped authorization, active customer account, cash payment policy,
-- payment idempotency, and ledger audit remain in record_order_payment.
BEGIN;

UPDATE public.organization_settings
   SET wallet_transfer_policy = wallet_transfer_policy || jsonb_build_object('cash_top_up_enabled', true),
       updated_at = now()
 WHERE singleton = true
   AND wallet_transfer_policy->>'scope' = 'branch';

CREATE OR REPLACE FUNCTION private.rpc_cash_wallet_topup_rules(p_branch_id uuid)
RETURNS void LANGUAGE plpgsql STABLE SET search_path = '' AS $function$
DECLARE v_policy jsonb;
BEGIN
  SELECT wallet_transfer_policy INTO v_policy
    FROM public.organization_settings WHERE singleton = true;
  PERFORM private.rpc_require(
    v_policy->>'scope' = 'branch' AND v_policy->>'cash_top_up_enabled' = 'true',
    'cash_wallet_top_up_disabled', '55000');
  PERFORM private.rpc_require(
    EXISTS (SELECT 1 FROM public.branches WHERE id = p_branch_id AND is_active),
    'record_unavailable', '42501');
END
$function$;
REVOKE ALL ON FUNCTION private.rpc_cash_wallet_topup_rules(uuid) FROM PUBLIC, anon, authenticated;

DO $migration$
DECLARE
  v_definition text;
  v_old constant text := 'PERFORM private.rpc_lock_customer(v_customer,v_branch);PERFORM private.rpc_wallet_rules(v_branch);';
  v_new constant text := 'PERFORM private.rpc_lock_customer(v_customer,v_branch);PERFORM private.rpc_cash_wallet_topup_rules(v_branch);';
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_settings
     WHERE singleton = true
       AND wallet_transfer_policy->>'scope' = 'branch'
       AND wallet_transfer_policy->>'cash_top_up_enabled' = 'true'
  ) THEN
    RAISE EXCEPTION 'branch-scoped cash wallet top-up policy is required';
  END IF;

  SELECT pg_get_functiondef('private.rpc_finance(text,jsonb,uuid,uuid)'::regprocedure)
    INTO v_definition;
  IF (length(v_definition) - length(replace(v_definition, v_old, ''))) <> length(v_old) THEN
    RAISE EXCEPTION 'wallet top-up RPC definition changed; migration requires review';
  END IF;
  EXECUTE replace(v_definition, v_old, v_new);
END
$migration$;

COMMIT;
