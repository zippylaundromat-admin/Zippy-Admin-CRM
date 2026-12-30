-- Rider bookings can use the existing manual-refund cancellation flow when the
-- optional organization cancellation policy has not been configured. Explicit
-- organization policy remains authoritative for every order.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

DO $rider_cancel_policy$
DECLARE
  definition text;
  old_guard text := $old$
     PERFORM private.rpc_require(jsonb_typeof(v_policy)='object' AND jsonb_typeof(v_policy->'allowed_statuses')='array','policy_not_configured:cancellation','55000');
$old$;
  new_guard text := $new$
     IF v_policy IS NULL AND v_order.source_application='partner' THEN
       v_policy=jsonb_build_object('refund_mode','manual','allowed_statuses',jsonb_build_array('placed','confirmed','scheduled'));
     ELSE
       PERFORM private.rpc_require(jsonb_typeof(v_policy)='object' AND jsonb_typeof(v_policy->'allowed_statuses')='array','policy_not_configured:cancellation','55000');
     END IF;
$new$;
BEGIN
  SELECT pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure)
    INTO definition;
  IF definition IS NULL OR strpos(definition, old_guard)=0 THEN
    RAISE EXCEPTION 'Rider booking cancellation migration guard: existing cancellation policy guard not found';
  END IF;
  definition := replace(definition, old_guard, new_guard);
  EXECUTE definition;
END
$rider_cancel_policy$;

NOTIFY pgrst, 'reload schema';
