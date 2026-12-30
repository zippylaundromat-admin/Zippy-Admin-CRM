-- CRM Both assignment reuses the order's existing unassigned pending rows.
-- Assigned active rows remain duplicate-protected and delivery remains Ready-gated.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';

DO $crm_both$
DECLARE
  definition text;
  old_declaration text := $old$  delivery_result jsonb;$old$;
  new_declaration text := $new$  delivery_result jsonb;
  existing_pickup uuid;
  existing_delivery uuid;
  pickup_version bigint;
  pickup_assignment_version bigint;
  delivery_version bigint;
  delivery_assignment_version bigint;$new$;
  start_pos integer;
  end_pos integer;
  old_block text := $old$  IF mode='both' THEN
    PERFORM private.rpc_require(NOT EXISTS (
      SELECT 1 FROM public.order_fulfillments f WHERE f.order_id=target.id AND f.type IN ('pickup','delivery')
        AND f.status NOT IN ('cancelled','rejected','failed','rescheduled')
    ),'active_fulfillment_exists','23514');
    pickup_result=private.business_rpc('assign_order_fulfillment',request_body||jsonb_build_object('order_id',target.id,'type','pickup','booking_slot_id',pickup_slot),p_request_id);
    SELECT * INTO target FROM public.orders WHERE id=target.id FOR UPDATE;
    delivery_result=private.business_rpc('assign_order_fulfillment',request_body||jsonb_build_object('order_id',target.id,'type','delivery','booking_slot_id',delivery_slot,'expected_order_version',target.version,
      'crm_locked_until_ready','true'),md5(p_request_id::text||':delivery')::uuid);
    RETURN jsonb_build_object('mode','both','order_id',target.id,'branch_id',target.branch_id,
      'fulfillment_id',delivery_result->'fulfillment_id','fulfillment_ids',jsonb_build_array(pickup_result->'fulfillment_id',delivery_result->'fulfillment_id'),
      'pickup',pickup_result,'delivery',delivery_result);$old$;
  new_block text := $new$  IF mode='both' THEN
    PERFORM private.rpc_require(p_request->>'fulfillment_id' IS NULL,'both_requires_new_assignment');
    PERFORM private.rpc_require(target.processing_status IN ('confirmed','scheduled'),'both_requires_pending_order');
    PERFORM private.rpc_require(NOT EXISTS (
      SELECT 1 FROM public.order_fulfillments f WHERE f.order_id=target.id AND f.type IN ('pickup','delivery')
        AND f.status NOT IN ('cancelled','rejected','failed','rescheduled') AND f.assigned_staff_id IS NOT NULL
    ),'active_fulfillment_exists','23514');
    SELECT f.id,f.version,f.assignment_version INTO existing_pickup,pickup_version,pickup_assignment_version
      FROM public.order_fulfillments f
      WHERE f.order_id=target.id AND f.type='pickup' AND f.status='pending' AND f.assigned_staff_id IS NULL AND f.customer_handover_at IS NULL
      ORDER BY f.attempt_number DESC,f.id LIMIT 1 FOR UPDATE;
    SELECT f.id,f.version,f.assignment_version INTO existing_delivery,delivery_version,delivery_assignment_version
      FROM public.order_fulfillments f
      WHERE f.order_id=target.id AND f.type='delivery' AND f.status='pending' AND f.assigned_staff_id IS NULL AND f.customer_handover_at IS NULL
      ORDER BY f.attempt_number DESC,f.id LIMIT 1 FOR UPDATE;
    pickup_result=private.business_rpc('assign_order_fulfillment',request_body||jsonb_build_object(
      'order_id',target.id,'type','pickup','booking_slot_id',pickup_slot,
      'fulfillment_id',existing_pickup,'expected_version',pickup_version,'expected_assignment_version',pickup_assignment_version),p_request_id);
    SELECT * INTO target FROM public.orders WHERE id=target.id FOR UPDATE;
    delivery_result=private.business_rpc('assign_order_fulfillment',request_body||jsonb_build_object(
      'order_id',target.id,'type','delivery','booking_slot_id',delivery_slot,'expected_order_version',target.version,
      'fulfillment_id',existing_delivery,'expected_version',delivery_version,'expected_assignment_version',delivery_assignment_version,
      'crm_locked_until_ready','true'),md5(p_request_id::text||':delivery')::uuid);
    RETURN jsonb_build_object('mode','both','order_id',target.id,'branch_id',target.branch_id,
      'fulfillment_id',delivery_result->'fulfillment_id','fulfillment_ids',jsonb_build_array(pickup_result->'fulfillment_id',delivery_result->'fulfillment_id'),
      'pickup',pickup_result,'delivery',delivery_result);$new$;
BEGIN
  SELECT pg_get_functiondef('public.crm_assign_rider(jsonb,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_declaration)=0 THEN
    RAISE EXCEPTION 'CRM Both migration guard: assignment wrapper changed';
  END IF;
  definition:=replace(definition,old_declaration,new_declaration);
  start_pos:=strpos(definition, '  IF mode=''both'' THEN');
  end_pos:=strpos(definition, '  ELSIF mode=''pickup'' THEN');
  IF start_pos=0 OR end_pos=0 OR end_pos<=start_pos THEN
    RAISE EXCEPTION 'CRM Both migration guard: assignment wrapper changed';
  END IF;
  definition:=substr(definition,1,start_pos-1)||new_block||substr(definition,end_pos);
  EXECUTE definition;
END
$crm_both$;

NOTIFY pgrst,'reload schema';
