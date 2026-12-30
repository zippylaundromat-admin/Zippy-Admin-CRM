-- A Pending Both reservation may be visible to its rider, but delivery cannot
-- be accepted or started until the order reaches Ready.
DO $accept_lock$
DECLARE
  definition text;
  old_block text := $old$WHEN 'accept' THEN
     PERFORM private.rpc_require(v_f.status='pending' AND v_f.assigned_staff_id IS NOT NULL,'accept_requires_pending_assignment');
     UPDATE public.order_fulfillments SET status='accepted',rider_response_status='accepted',responded_at=now(),accepted_at=now() WHERE id=v_f.id;$old$;
  new_block text := $new$WHEN 'accept' THEN
     PERFORM private.rpc_require(v_f.status='pending' AND v_f.assigned_staff_id IS NOT NULL,'accept_requires_pending_assignment');
     PERFORM private.rpc_require(v_f.type<>'delivery' OR v_order.processing_status IN ('ready','out_for_delivery'),'delivery_requires_ready_order');
     UPDATE public.order_fulfillments SET status='accepted',rider_response_status='accepted',responded_at=now(),accepted_at=now() WHERE id=v_f.id;$new$;
BEGIN
  SELECT pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_block)=0 THEN
    RAISE EXCEPTION 'CRM migration guard: fulfillment accept branch changed';
  END IF;
  EXECUTE replace(definition,old_block,new_block);
END
$accept_lock$;

NOTIFY pgrst,'reload schema';
