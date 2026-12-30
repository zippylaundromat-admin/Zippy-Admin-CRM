-- Online riders may receive unlimited active assignments after an explicit
-- CRM warning. Keep rider identity, branch, availability, duplicate and
-- Ready-gate checks intact; only remove rider-capacity enforcement.

DO $remove_rider_count_limit$
DECLARE
  definition text;
  start_pos integer;
  end_pos integer;
BEGIN
  SELECT pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure) INTO definition;
  start_pos := strpos(definition, '   SELECT count(DISTINCT order_id) INTO v_count FROM public.order_fulfillments WHERE assigned_staff_id=v_staff');
  end_pos := strpos(substring(definition FROM start_pos), '   SELECT count(*) INTO v_count FROM public.order_fulfillments WHERE booking_slot_id=v_slot.id');
  IF definition IS NULL OR start_pos=0 OR end_pos=0 THEN
    RAISE EXCEPTION 'Rider capacity migration guard: assignment capacity block changed';
  END IF;
  definition := substr(definition, 1, start_pos - 1) || substr(definition, start_pos + end_pos - 1);
  EXECUTE definition;
END
$remove_rider_count_limit$;

DO $rider_availability$
DECLARE
  definition text;
  old_condition text := $old$private.is_active_staff(v_staff,v_order.branch_id) AND v_terms.id IS NOT NULL AND v_terms.rider_availability='available' AND v_terms.rider_capacity IS NOT NULL$old$;
  new_condition text := $new$private.is_active_staff(v_staff,v_order.branch_id) AND v_terms.id IS NOT NULL AND v_terms.rider_availability='available'$new$;
BEGIN
  SELECT pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_condition)=0 THEN
    RAISE EXCEPTION 'Rider capacity migration guard: private rider availability changed';
  END IF;
  EXECUTE replace(definition,old_condition,new_condition);
END
$rider_availability$;

DO $crm_wrapper_availability$
DECLARE
  definition text;
  old_condition text := $old$AND t.employment_status='active' AND t.rider_availability='available' AND t.rider_capacity IS NOT NULL$old$;
  new_condition text := $new$AND t.employment_status='active' AND t.rider_availability='available'$new$;
BEGIN
  SELECT pg_get_functiondef('public.crm_assign_rider(jsonb,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_condition)=0 THEN
    RAISE EXCEPTION 'Rider capacity migration guard: CRM rider availability changed';
  END IF;
  EXECUTE replace(definition,old_condition,new_condition);
END
$crm_wrapper_availability$;

DO $workspace_availability$
DECLARE
  definition text;
  old_condition text := $old$t.rider_availability='available' AND t.rider_capacity IS NOT NULL$old$;
  new_condition text := $new$t.rider_availability='available'$new$;
BEGIN
  SELECT pg_get_functiondef('public.crm_delivery_workspace()'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_condition)=0 THEN
    RAISE EXCEPTION 'Rider capacity migration guard: workspace availability changed';
  END IF;
  EXECUTE replace(definition,old_condition,new_condition);
END
$workspace_availability$;

NOTIFY pgrst,'reload schema';
