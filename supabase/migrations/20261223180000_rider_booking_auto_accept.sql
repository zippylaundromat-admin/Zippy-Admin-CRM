-- Rider bookings are accepted and assigned within the existing idempotent RPC transaction.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.partner_create_booking(jsonb,uuid)'::regprocedure);
  old_fulfillment text := $old$  INSERT INTO public.order_fulfillments(order_id,branch_id,type,attempt_number,
    booking_slot_id,scheduled_start,scheduled_end)
    VALUES(v_order_id,branch.id,CASE mode WHEN 'doorstep' THEN 'pickup' ELSE 'counter_drop_off' END,
      1,slot.id,slot.starts_at,slot.ends_at);
  PERFORM private.rpc_event(v_order_id,NULL,actor,p_request_id,'order_placed',NULL,'placed');$old$;
  new_fulfillment text := $new$  INSERT INTO public.order_fulfillments(order_id,branch_id,type,attempt_number,
    booking_slot_id,scheduled_start,scheduled_end,assigned_staff_id,status,
    rider_response_status,responded_at,accepted_at)
    VALUES(v_order_id,branch.id,CASE mode WHEN 'doorstep' THEN 'pickup' ELSE 'counter_drop_off' END,
      1,slot.id,slot.starts_at,slot.ends_at,
      CASE WHEN mode='doorstep' THEN actor ELSE NULL END,
      CASE WHEN mode='doorstep' THEN 'accepted' ELSE 'pending' END,
      CASE WHEN mode='doorstep' THEN 'accepted' ELSE NULL END,
      CASE WHEN mode='doorstep' THEN now() ELSE NULL END,
      CASE WHEN mode='doorstep' THEN now() ELSE NULL END);
  PERFORM private.rpc_event(v_order_id,NULL,actor,p_request_id,'order_placed',NULL,'placed');
  UPDATE public.orders SET processing_status='confirmed' WHERE id=v_order_id;$new$;
BEGIN
  IF length(definition)-length(replace(definition,old_fulfillment,''))<>length(old_fulfillment) THEN
    RAISE EXCEPTION 'Unexpected partner_create_booking fulfillment body';
  END IF;
  definition := replace(definition,old_fulfillment,new_fulfillment);
  IF definition !~ '''status''[[:space:]]*,[[:space:]]*''placed''' THEN
    RAISE EXCEPTION 'Unexpected partner_create_booking response body';
  END IF;
  definition := regexp_replace(definition, '''status''[[:space:]]*,[[:space:]]*''placed''', '''status'',''confirmed''');
  EXECUTE definition;
END $migration$;

-- Expose the creator only through the already authorized workspace order reader.
DO $migration$
DECLARE definition text := pg_get_functiondef('public.workspace_orders(text,timestamptz,uuid)'::regprocedure);
BEGIN
  IF definition !~ '''items''[[:space:]]*,[[:space:]]*coalesce[[:space:]]*\(' THEN
    RAISE EXCEPTION 'Unexpected workspace_orders body';
  END IF;
  definition := regexp_replace(definition, '''items''[[:space:]]*,[[:space:]]*coalesce[[:space:]]*\(',
    '''creator_name'',(SELECT p.full_name FROM public.profiles p WHERE p.id=o.created_by),''items'',coalesce(');
  EXECUTE definition;
END $migration$;
