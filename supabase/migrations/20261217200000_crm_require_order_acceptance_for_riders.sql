-- Rider allocation is available only after branch order acceptance.
-- Preserve existing RLS, Ready-gated delivery and assignment idempotency.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';

DO $orders_rpc$
DECLARE
  definition text;
  old_stage text := $old$PERFORM private.rpc_require((v_new='pickup' AND v_order.processing_status IN ('placed','confirmed','scheduled')) OR (v_new='delivery' AND (v_order.processing_status IN ('ready','out_for_delivery') OR (v_order.processing_status IN ('placed','confirmed','scheduled') AND p_request->>'crm_locked_until_ready'='true' AND private.has_permission(v_order.branch_id,'delivery','manage','crm')))),'invalid_assignment_stage');$old$;
  new_stage text := $new$PERFORM private.rpc_require((v_new='pickup' AND v_order.processing_status IN ('confirmed','scheduled')) OR (v_new='delivery' AND (v_order.processing_status IN ('ready','out_for_delivery') OR (v_order.processing_status IN ('confirmed','scheduled') AND p_request->>'crm_locked_until_ready'='true' AND private.has_permission(v_order.branch_id,'delivery','manage','crm')))),'invalid_assignment_stage');$new$;
BEGIN
  SELECT pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_stage)=0 THEN
    RAISE EXCEPTION 'CRM acceptance guard: order assignment stage changed';
  END IF;
  EXECUTE replace(definition,old_stage,new_stage);
END
$orders_rpc$;

DO $crm_wrapper$
DECLARE
  definition text;
  old_pickup text := $old$PERFORM private.rpc_require(target.processing_status IN ('placed','confirmed','scheduled'),'invalid_assignment_stage');$old$;
  new_pickup text := $new$PERFORM private.rpc_require(target.processing_status IN ('confirmed','scheduled'),'invalid_assignment_stage');$new$;
  old_drop text := $old$PERFORM private.rpc_require(target.processing_status='ready' OR (p_request->>'fulfillment_id' IS NOT NULL AND target.processing_status IN ('placed','confirmed','scheduled')),'delivery_requires_ready_order');$old$;
  new_drop text := $new$PERFORM private.rpc_require(target.processing_status='ready' OR (p_request->>'fulfillment_id' IS NOT NULL AND target.processing_status IN ('confirmed','scheduled')),'delivery_requires_ready_order');$new$;
  old_both text := $old$PERFORM private.rpc_require(target.processing_status IN ('placed','confirmed','scheduled'),'both_requires_pending_order');$old$;
  new_both text := $new$PERFORM private.rpc_require(target.processing_status IN ('confirmed','scheduled'),'both_requires_pending_order');$new$;
BEGIN
  SELECT pg_get_functiondef('public.crm_assign_rider(jsonb,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_pickup)=0 OR strpos(definition,old_drop)=0 OR strpos(definition,old_both)=0 THEN
    RAISE EXCEPTION 'CRM acceptance guard: public rider assignment wrapper changed';
  END IF;
  definition:=replace(definition,old_pickup,new_pickup);
  definition:=replace(definition,old_drop,new_drop);
  definition:=replace(definition,old_both,new_both);
  EXECUTE definition;
END
$crm_wrapper$;

NOTIFY pgrst,'reload schema';
