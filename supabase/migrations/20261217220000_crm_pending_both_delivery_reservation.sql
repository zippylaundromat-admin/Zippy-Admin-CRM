-- Allow CRM Both assignments to reserve the same rider for delivery before a
-- delivery slot exists. Normal delivery assignments remain slot-validated.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';

DO $crm_pending_orders$
DECLARE
  definition text;
  old_keys text := $old$PERFORM private.rpc_keys(p_request,ARRAY['order_id','fulfillment_id','type','booking_slot_id','assigned_staff_id','expected_order_version','expected_version','expected_assignment_version','reason','crm_locked_until_ready']);$old$;
  new_keys text := $new$PERFORM private.rpc_keys(p_request,ARRAY['order_id','fulfillment_id','type','booking_slot_id','assigned_staff_id','expected_order_version','expected_version','expected_assignment_version','reason','crm_locked_until_ready','crm_pending_delivery_reservation']);$new$;
  old_slot text := $old$   SELECT * INTO v_slot FROM public.branch_booking_slots WHERE id=(p_request->>'booking_slot_id')::uuid AND branch_id=v_order.branch_id AND fulfillment_type=v_new FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND v_slot.is_active AND v_slot.cutoff_at>now() AND v_slot.starts_at>now(),'dispatch_slot_unavailable');$old$;
  new_slot text := $new$   IF v_new='delivery' AND p_request->>'crm_pending_delivery_reservation'='true' THEN
     PERFORM private.rpc_require(p_request->>'booking_slot_id' IS NULL,'pending_delivery_slot_not_allowed');
     PERFORM private.rpc_require(v_order.processing_status IN ('confirmed','scheduled'),'pending_delivery_reservation_stage');
     PERFORM private.rpc_require(private.has_permission(v_order.branch_id,'delivery','manage','crm'),'pending_delivery_reservation_forbidden','42501');
     IF v_f.id IS NULL THEN
       INSERT INTO public.order_fulfillments(order_id,branch_id,type,attempt_number,assigned_staff_id)
         VALUES(v_order.id,v_order.branch_id,'delivery',(SELECT coalesce(max(attempt_number),0)+1 FROM public.order_fulfillments WHERE order_id=v_order.id AND type='delivery'),v_staff) RETURNING * INTO v_f;
     ELSE
       v_reason=private.rpc_reason(p_request->>'reason');
       UPDATE public.order_fulfillments SET assigned_staff_id=v_staff,assignment_version=assignment_version+1,status='pending',rider_response_status='pending',responded_at=NULL,response_reason=NULL,accepted_at=NULL,arrived_at=NULL,booking_slot_id=NULL,scheduled_start=NULL,scheduled_end=NULL WHERE id=v_f.id RETURNING * INTO v_f;
     END IF;
     PERFORM private.rpc_event(v_order.id,v_f.id,p_actor,p_request_id,'fulfillment_assigned',NULL,'pending',jsonb_build_object('scheduled_start',NULL,'pending_delivery_reservation',true));
     RETURN jsonb_build_object('fulfillment_id',v_f.id,'version',v_f.version,'assignment_version',v_f.assignment_version,'branch_id',v_order.branch_id);
   END IF;
   SELECT * INTO v_slot FROM public.branch_booking_slots WHERE id=(p_request->>'booking_slot_id')::uuid AND branch_id=v_order.branch_id AND fulfillment_type=v_new FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND v_slot.is_active AND v_slot.cutoff_at>now() AND v_slot.starts_at>now(),'dispatch_slot_unavailable');$new$;
BEGIN
  SELECT pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_keys)=0 OR strpos(definition,old_slot)=0 THEN
    RAISE EXCEPTION 'CRM pending delivery migration guard: rpc_orders changed';
  END IF;
  definition:=replace(definition,old_keys,new_keys);
  definition:=replace(definition,old_slot,new_slot);
  EXECUTE definition;
END
$crm_pending_orders$;

DO $crm_pending_wrapper$
DECLARE
  definition text;
  old_slots text := $old$  IF mode IN ('drop','both') THEN
    SELECT s.id INTO delivery_slot FROM public.branch_booking_slots s WHERE s.branch_id=target.branch_id AND s.fulfillment_type='delivery'
      AND s.is_active AND s.cutoff_at>now() AND s.starts_at>now() AND s.starts_at<=appointment AND s.ends_at>appointment
      ORDER BY s.starts_at DESC,s.id LIMIT 1;
    PERFORM private.rpc_require(delivery_slot IS NOT NULL,'no_delivery_booking_slot','22023');
  END IF;$old$;
  new_slots text := $new$  IF mode IN ('drop','both') THEN
    SELECT s.id INTO delivery_slot FROM public.branch_booking_slots s WHERE s.branch_id=target.branch_id AND s.fulfillment_type='delivery'
      AND s.is_active AND s.cutoff_at>now() AND s.starts_at>now() AND s.starts_at<=appointment AND s.ends_at>appointment
      ORDER BY s.starts_at DESC,s.id LIMIT 1;
    PERFORM private.rpc_require(mode='drop' AND delivery_slot IS NOT NULL,'no_delivery_booking_slot','22023');
  END IF;$new$;
  old_delivery text := $old$    delivery_result=private.business_rpc('assign_order_fulfillment',request_body||jsonb_build_object(
      'order_id',target.id,'type','delivery','booking_slot_id',delivery_slot,'expected_order_version',target.version,
      'fulfillment_id',existing_delivery,'expected_version',delivery_version,'expected_assignment_version',delivery_assignment_version,
      'crm_locked_until_ready','true'),md5(p_request_id::text||':delivery')::uuid);$old$;
  new_delivery text := $new$    delivery_result=private.business_rpc('assign_order_fulfillment',request_body||jsonb_build_object(
      'order_id',target.id,'type','delivery','booking_slot_id',NULL,'expected_order_version',target.version,
      'fulfillment_id',existing_delivery,'expected_version',delivery_version,'expected_assignment_version',delivery_assignment_version,
      'crm_locked_until_ready','true','crm_pending_delivery_reservation','true'),md5(p_request_id::text||':delivery')::uuid);$new$;
BEGIN
  SELECT pg_get_functiondef('public.crm_assign_rider(jsonb,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_slots)=0 OR strpos(definition,old_delivery)=0 THEN
    RAISE EXCEPTION 'CRM pending delivery migration guard: crm_assign_rider changed';
  END IF;
  definition:=replace(definition,old_slots,new_slots);
  definition:=replace(definition,old_delivery,new_delivery);
  EXECUTE definition;
END
$crm_pending_wrapper$;

NOTIFY pgrst,'reload schema';
