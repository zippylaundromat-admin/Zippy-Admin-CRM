-- Keep slotless Both reservations renderable while deferring delivery-slot validation.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';

DO $crm_pending_times$
DECLARE
  definition text;
  old_keys text := $old$PERFORM private.rpc_keys(p_request,ARRAY['order_id','fulfillment_id','type','booking_slot_id','assigned_staff_id','expected_order_version','expected_version','expected_assignment_version','reason','crm_locked_until_ready','crm_pending_delivery_reservation']);$old$;
  new_keys text := $new$PERFORM private.rpc_keys(p_request,ARRAY['order_id','fulfillment_id','type','booking_slot_id','assigned_staff_id','expected_order_version','expected_version','expected_assignment_version','reason','crm_locked_until_ready','crm_pending_delivery_reservation','crm_pending_delivery_start','crm_pending_delivery_end']);$new$;
  old_insert text := $old$       INSERT INTO public.order_fulfillments(order_id,branch_id,type,attempt_number,assigned_staff_id)
         VALUES(v_order.id,v_order.branch_id,'delivery',(SELECT coalesce(max(attempt_number),0)+1 FROM public.order_fulfillments WHERE order_id=v_order.id AND type='delivery'),v_staff) RETURNING * INTO v_f;$old$;
  new_insert text := $new$       INSERT INTO public.order_fulfillments(order_id,branch_id,type,attempt_number,assigned_staff_id,scheduled_start,scheduled_end)
         VALUES(v_order.id,v_order.branch_id,'delivery',(SELECT coalesce(max(attempt_number),0)+1 FROM public.order_fulfillments WHERE order_id=v_order.id AND type='delivery'),v_staff,(p_request->>'crm_pending_delivery_start')::timestamptz,(p_request->>'crm_pending_delivery_end')::timestamptz) RETURNING * INTO v_f;$new$;
  old_update text := $old$       UPDATE public.order_fulfillments SET assigned_staff_id=v_staff,assignment_version=assignment_version+1,status='pending',rider_response_status='pending',responded_at=NULL,response_reason=NULL,accepted_at=NULL,arrived_at=NULL,booking_slot_id=NULL,scheduled_start=NULL,scheduled_end=NULL WHERE id=v_f.id RETURNING * INTO v_f;$old$;
  new_update text := $new$       UPDATE public.order_fulfillments SET assigned_staff_id=v_staff,assignment_version=assignment_version+1,status='pending',rider_response_status='pending',responded_at=NULL,response_reason=NULL,accepted_at=NULL,arrived_at=NULL,booking_slot_id=NULL,scheduled_start=(p_request->>'crm_pending_delivery_start')::timestamptz,scheduled_end=(p_request->>'crm_pending_delivery_end')::timestamptz WHERE id=v_f.id RETURNING * INTO v_f;$new$;
BEGIN
  SELECT pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_keys)=0 OR strpos(definition,old_insert)=0 OR strpos(definition,old_update)=0 THEN
    RAISE EXCEPTION 'CRM pending times migration guard: rpc_orders changed';
  END IF;
  definition:=replace(definition,old_keys,new_keys);
  definition:=replace(definition,old_insert,new_insert);
  definition:=replace(definition,old_update,new_update);
  EXECUTE definition;
END
$crm_pending_times$;

DO $crm_pending_wrapper_times$
DECLARE
  definition text;
  old_delivery text := $old$      'order_id',target.id,'type','delivery','booking_slot_id',NULL,'expected_order_version',target.version,
      'fulfillment_id',existing_delivery,'expected_version',delivery_version,'expected_assignment_version',delivery_assignment_version,
      'crm_locked_until_ready','true','crm_pending_delivery_reservation','true'$old$;
  new_delivery text := $new$      'order_id',target.id,'type','delivery','booking_slot_id',NULL,'expected_order_version',target.version,
      'fulfillment_id',existing_delivery,'expected_version',delivery_version,'expected_assignment_version',delivery_assignment_version,
      'crm_locked_until_ready','true','crm_pending_delivery_reservation','true',
      'crm_pending_delivery_start',appointment,'crm_pending_delivery_end',appointment+interval '1 hour'$new$;
BEGIN
  SELECT pg_get_functiondef('public.crm_assign_rider(jsonb,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_delivery)=0 THEN
    RAISE EXCEPTION 'CRM pending times migration guard: crm_assign_rider changed';
  END IF;
  definition:=replace(definition,old_delivery,new_delivery);
  EXECUTE definition;
END
$crm_pending_wrapper_times$;

NOTIFY pgrst,'reload schema';
