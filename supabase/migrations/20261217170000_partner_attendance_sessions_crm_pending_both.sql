-- Partner attendance sessions and CRM Pending Both reservations.
-- Preserve the existing geofence/GPS checks, idempotency, RLS and payroll locks.

ALTER TABLE public.attendance_records
  DROP CONSTRAINT IF EXISTS attendance_records_staff_id_attendance_date_key;

CREATE INDEX IF NOT EXISTS attendance_records_staff_date_punch_idx
  ON public.attendance_records(staff_id,attendance_date,punch_in_at DESC,id);

DO $attendance_rpc$
DECLARE
  definition text;
  start_pos integer;
  end_pos integer;
  old_declaration text := $old_decl$v_absence_deduction bigint;v_advance_total bigint=0;v_snapshot jsonb;v_before jsonb;v_repayments jsonb='[]'::jsonb;v_delivered integer;$old_decl$;
  new_declaration text := $new_decl$v_absence_deduction bigint;v_advance_total bigint=0;v_snapshot jsonb;v_before jsonb;v_repayments jsonb='[]'::jsonb;v_delivered integer;v_daily_seconds numeric=0;$new_decl$;
  old_block text := $old_block$IF p_operation='submit_attendance_punch' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['branch_id','action','latitude','longitude','accuracy_m']);
   v_branch_id=(p_request->>'branch_id')::uuid;v_staff=p_actor;v_policy=private.rpc_policy('attendance');
   SELECT * INTO v_branch FROM public.branches WHERE id=v_branch_id AND is_active FOR SHARE;PERFORM private.rpc_require(FOUND,'branch_unavailable');
   PERFORM 1 FROM public.profiles WHERE id=v_staff FOR UPDATE;
   v_lat=(p_request->>'latitude')::numeric;v_lon=(p_request->>'longitude')::numeric;v_accuracy=(p_request->>'accuracy_m')::numeric;
   PERFORM private.rpc_require(v_lat BETWEEN -90 AND 90 AND v_lon BETWEEN -180 AND 180 AND v_accuracy>=0,'invalid_punch_location');
   PERFORM private.rpc_require((v_policy->>'max_accuracy_m')::numeric>0 AND (v_policy->>'max_accuracy_m')::numeric<'Infinity'::numeric AND (v_policy->>'geofence_radius_m')::numeric>0 AND (v_policy->>'geofence_radius_m')::numeric<'Infinity'::numeric AND (v_policy->>'max_shift_hours')::numeric>0 AND (v_policy->>'max_shift_hours')::numeric<'Infinity'::numeric,'policy_not_configured:attendance','55000');
   PERFORM private.rpc_require(v_accuracy<=(v_policy->>'max_accuracy_m')::numeric,'punch_location_not_accurate');
   v_distance=6371008.8*acos(least(1::double precision,greatest(-1::double precision,sin(radians(v_branch.latitude::double precision))*sin(radians(v_lat))+cos(radians(v_branch.latitude::double precision))*cos(radians(v_lat))*cos(radians((v_lon-v_branch.longitude)::double precision)))));
   PERFORM private.rpc_require(v_distance<=(v_policy->>'geofence_radius_m')::numeric,'punch_outside_branch_geofence');
   v_date=(now() AT TIME ZONE v_branch.timezone)::date;
   IF v_action='in' THEN
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.attendance_records WHERE staff_id=v_staff AND punch_in_at IS NOT NULL AND punch_out_at IS NULL),'open_punch_exists','23514');
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.leave_requests WHERE staff_id=v_staff AND status='approved' AND v_date BETWEEN starts_on AND ends_on),'approved_leave_conflict');
     SELECT coalesce(sum(extract(epoch FROM (punch_out_at-punch_in_at))),0) INTO v_daily_seconds
       FROM public.attendance_records
       WHERE staff_id=v_staff AND attendance_date=v_date AND punch_in_at IS NOT NULL AND punch_out_at IS NOT NULL;
     PERFORM private.rpc_require(v_daily_seconds < (v_policy->>'max_shift_hours')::numeric*3600,'daily_work_target_reached');
     INSERT INTO public.attendance_records(staff_id,branch_id,attendance_date,day_status,source,punch_in_at,punch_in_latitude,punch_in_longitude,punch_in_accuracy_m,punch_in_request_id,recorded_by)
       VALUES(v_staff,v_branch_id,v_date,'present','punch',now(),v_lat,v_lon,v_accuracy,p_request_id,p_actor) RETURNING * INTO v_att;
   ELSIF v_action='out' THEN
     SELECT * INTO v_att FROM public.attendance_records WHERE staff_id=v_staff AND punch_in_at IS NOT NULL AND punch_out_at IS NULL FOR UPDATE;
     PERFORM private.rpc_require(FOUND AND v_att.branch_id=v_branch_id,'matching_open_punch_required');
     SELECT coalesce(sum(extract(epoch FROM (punch_out_at-punch_in_at))),0) INTO v_daily_seconds
       FROM public.attendance_records
       WHERE staff_id=v_staff AND attendance_date=v_att.attendance_date AND id IS DISTINCT FROM v_att.id
         AND punch_in_at IS NOT NULL AND punch_out_at IS NOT NULL;
     PERFORM private.rpc_require(now()>v_att.punch_in_at,'punch_requires_manual_review');
     PERFORM private.rpc_require(v_daily_seconds+extract(epoch FROM (now()-v_att.punch_in_at))<=(v_policy->>'max_shift_hours')::numeric*3600,'punch_requires_manual_review');
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.salary_statements WHERE staff_id=v_staff AND pay_month=date_trunc('month',v_att.attendance_date)::date AND status IN ('published','paid')),'payroll_period_locked','55000');
     UPDATE public.attendance_records SET punch_out_at=now(),punch_out_latitude=v_lat,punch_out_longitude=v_lon,punch_out_accuracy_m=v_accuracy,punch_out_request_id=p_request_id,recorded_by=p_actor WHERE id=v_att.id RETURNING * INTO v_att;
   ELSE PERFORM private.rpc_require(false,'invalid_punch_action'); END IF;
   -- The existing actor/profile lock serializes punches; assignment locks make
   -- revocation and this availability transition mutually consistent.
   PERFORM 1 FROM public.role_assignments a JOIN public.roles r ON r.id=a.role_id
     WHERE a.profile_id=v_staff AND a.branch_id=v_branch_id AND a.is_active
       AND a.starts_at<=now() AND (a.ends_at IS NULL OR a.ends_at>now()) AND r.status='active'
     FOR SHARE OF a,r;
   PERFORM private.rpc_require(FOUND AND private.is_active_staff(v_staff,v_branch_id),'active_staff_required','42501');
   SELECT * INTO v_terms FROM public.staff_terms
     WHERE staff_id=v_staff AND branch_id=v_branch_id AND effective_from<=now()
       AND (effective_until IS NULL OR effective_until>now()) FOR UPDATE;
   IF NOT FOUND THEN
     PERFORM private.rpc_require(private.active_pin_rider(v_staff,v_branch_id),'active_staff_terms_required','55000');
     INSERT INTO public.staff_terms(staff_id,branch_id,employee_code,joined_on,
         employment_status,rider_capacity,rider_availability,effective_from,effective_until)
       VALUES(v_staff,v_branch_id,'RIDER-'||v_staff::text,
         (now() AT TIME ZONE v_branch.timezone)::date,'active',1,'off_duty',now(),
         (SELECT min(effective_from) FROM public.staff_terms
           WHERE staff_id=v_staff AND branch_id=v_branch_id AND effective_from>now()))
       RETURNING * INTO v_terms;
   END IF;
   PERFORM private.rpc_require(v_terms.employment_status='active','active_staff_terms_required','55000');
   UPDATE public.staff_terms SET rider_availability=CASE WHEN v_action='in' THEN 'available' ELSE 'off_duty' END
     WHERE id=v_terms.id RETURNING * INTO v_terms;
   RETURN jsonb_build_object('attendance_id',v_att.id,'attendance_date',v_att.attendance_date,
     'version',v_att.version,'branch_id',v_att.branch_id,'record',to_jsonb(v_att),
     'branch_name',v_branch.name,'rider_availability',v_terms.rider_availability);
 ELSIF p_operation='record_attendance_day' THEN$old_block$;
  new_block text := $new_block$IF p_operation='submit_attendance_punch' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['branch_id','action','latitude','longitude','accuracy_m']);
   v_branch_id=(p_request->>'branch_id')::uuid;v_staff=p_actor;v_policy=private.rpc_policy('attendance');
   SELECT * INTO v_branch FROM public.branches WHERE id=v_branch_id AND is_active FOR SHARE;PERFORM private.rpc_require(FOUND,'branch_unavailable');
   PERFORM 1 FROM public.profiles WHERE id=v_staff FOR UPDATE;
   v_lat=(p_request->>'latitude')::numeric;v_lon=(p_request->>'longitude')::numeric;v_accuracy=(p_request->>'accuracy_m')::numeric;
   PERFORM private.rpc_require(v_lat BETWEEN -90 AND 90 AND v_lon BETWEEN -180 AND 180 AND v_accuracy>=0,'invalid_punch_location');
   PERFORM private.rpc_require((v_policy->>'max_accuracy_m')::numeric>0 AND (v_policy->>'max_accuracy_m')::numeric<'Infinity'::numeric AND (v_policy->>'geofence_radius_m')::numeric>0 AND (v_policy->>'geofence_radius_m')::numeric<'Infinity'::numeric AND (v_policy->>'max_shift_hours')::numeric>0 AND (v_policy->>'max_shift_hours')::numeric<'Infinity'::numeric,'policy_not_configured:attendance','55000');
   PERFORM private.rpc_require(v_accuracy<=(v_policy->>'max_accuracy_m')::numeric,'punch_location_not_accurate');
   v_distance=6371008.8*acos(least(1::double precision,greatest(-1::double precision,sin(radians(v_branch.latitude::double precision))*sin(radians(v_lat))+cos(radians(v_branch.latitude::double precision))*cos(radians(v_lat))*cos(radians((v_lon-v_branch.longitude)::double precision)))));
   PERFORM private.rpc_require(v_distance<=(v_policy->>'geofence_radius_m')::numeric,'punch_outside_branch_geofence');
   v_date=(now() AT TIME ZONE v_branch.timezone)::date;
   IF v_action='in' THEN
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.attendance_records WHERE staff_id=v_staff AND punch_in_at IS NOT NULL AND punch_out_at IS NULL),'open_punch_exists','23514');
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.leave_requests WHERE staff_id=v_staff AND status='approved' AND v_date BETWEEN starts_on AND ends_on),'approved_leave_conflict');
     SELECT coalesce(sum(extract(epoch FROM (punch_out_at-punch_in_at))),0) INTO v_daily_seconds
       FROM public.attendance_records WHERE staff_id=v_staff AND attendance_date=v_date
         AND punch_in_at IS NOT NULL AND punch_out_at IS NOT NULL;
     PERFORM private.rpc_require(v_daily_seconds < (v_policy->>'max_shift_hours')::numeric*3600,'daily_work_target_reached');
     INSERT INTO public.attendance_records(staff_id,branch_id,attendance_date,day_status,source,punch_in_at,punch_in_latitude,punch_in_longitude,punch_in_accuracy_m,punch_in_request_id,recorded_by)
       VALUES(v_staff,v_branch_id,v_date,'present','punch',now(),v_lat,v_lon,v_accuracy,p_request_id,p_actor) RETURNING * INTO v_att;
   ELSIF v_action='out' THEN
     SELECT * INTO v_att FROM public.attendance_records WHERE staff_id=v_staff AND punch_in_at IS NOT NULL AND punch_out_at IS NULL FOR UPDATE;
     PERFORM private.rpc_require(FOUND AND v_att.branch_id=v_branch_id,'matching_open_punch_required');
     SELECT coalesce(sum(extract(epoch FROM (punch_out_at-punch_in_at))),0) INTO v_daily_seconds
       FROM public.attendance_records WHERE staff_id=v_staff AND attendance_date=v_att.attendance_date
         AND id IS DISTINCT FROM v_att.id AND punch_in_at IS NOT NULL AND punch_out_at IS NOT NULL;
     PERFORM private.rpc_require(now()>v_att.punch_in_at,'punch_requires_manual_review');
     PERFORM private.rpc_require(v_daily_seconds+extract(epoch FROM (now()-v_att.punch_in_at))<=(v_policy->>'max_shift_hours')::numeric*3600,'punch_requires_manual_review');
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.salary_statements WHERE staff_id=v_staff AND pay_month=date_trunc('month',v_att.attendance_date)::date AND status IN ('published','paid')),'payroll_period_locked','55000');
     UPDATE public.attendance_records SET punch_out_at=now(),punch_out_latitude=v_lat,punch_out_longitude=v_lon,punch_out_accuracy_m=v_accuracy,punch_out_request_id=p_request_id,recorded_by=p_actor WHERE id=v_att.id RETURNING * INTO v_att;
   ELSE PERFORM private.rpc_require(false,'invalid_punch_action'); END IF;
   PERFORM 1 FROM public.role_assignments a JOIN public.roles r ON r.id=a.role_id
     WHERE a.profile_id=v_staff AND a.branch_id=v_branch_id AND a.is_active
       AND a.starts_at<=now() AND (a.ends_at IS NULL OR a.ends_at>now()) AND r.status='active'
     FOR SHARE OF a,r;
   PERFORM private.rpc_require(FOUND AND private.is_active_staff(v_staff,v_branch_id),'active_staff_required','42501');
   SELECT * INTO v_terms FROM public.staff_terms WHERE staff_id=v_staff AND branch_id=v_branch_id
     AND effective_from<=now() AND (effective_until IS NULL OR effective_until>now()) FOR UPDATE;
   IF NOT FOUND THEN
     PERFORM private.rpc_require(private.active_pin_rider(v_staff,v_branch_id),'active_staff_terms_required','55000');
     INSERT INTO public.staff_terms(staff_id,branch_id,employee_code,joined_on,employment_status,rider_capacity,rider_availability,effective_from,effective_until)
       VALUES(v_staff,v_branch_id,'RIDER-'||v_staff::text,(now() AT TIME ZONE v_branch.timezone)::date,'active',1,'off_duty',now(),
         (SELECT min(effective_from) FROM public.staff_terms WHERE staff_id=v_staff AND branch_id=v_branch_id AND effective_from>now()))
       RETURNING * INTO v_terms;
   END IF;
   PERFORM private.rpc_require(v_terms.employment_status='active','active_staff_terms_required','55000');
   UPDATE public.staff_terms SET rider_availability=CASE WHEN v_action='in' THEN 'available' ELSE 'off_duty' END
     WHERE id=v_terms.id RETURNING * INTO v_terms;
   RETURN jsonb_build_object('attendance_id',v_att.id,'attendance_date',v_att.attendance_date,'version',v_att.version,
     'branch_id',v_att.branch_id,'record',to_jsonb(v_att),'branch_name',v_branch.name,'rider_availability',v_terms.rider_availability);
 $new_block$;
BEGIN
  SELECT pg_get_functiondef('private.rpc_staff(text,jsonb,uuid,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_declaration)=0 THEN
    RAISE EXCEPTION 'Attendance migration guard: live RPC changed';
  END IF;
  definition:=replace(definition,old_declaration,new_declaration);
  start_pos:=strpos(definition,'IF p_operation=''submit_attendance_punch'' THEN');
  end_pos:=strpos(substring(definition from start_pos),'ELSIF p_operation=''record_attendance_day'' THEN');
  IF start_pos=0 OR end_pos=0 THEN
    RAISE EXCEPTION 'Attendance migration guard: punch branch changed';
  END IF;
  definition:=substr(definition,1,start_pos-1)||new_block||substr(definition,start_pos+end_pos-1);
  definition:=replace(definition,
    'SELECT * INTO v_att FROM public.attendance_records WHERE staff_id=v_staff AND attendance_date=v_date FOR UPDATE;',
    'SELECT * INTO v_att FROM public.attendance_records WHERE staff_id=v_staff AND attendance_date=v_date ORDER BY punch_in_at NULLS LAST,id LIMIT 1 FOR UPDATE;');
  EXECUTE definition;
END
$attendance_rpc$;

DO $orders_rpc$
DECLARE
  definition text;
  old_keys text := $old_keys$PERFORM private.rpc_keys(p_request,ARRAY['order_id','fulfillment_id','type','booking_slot_id','assigned_staff_id','expected_order_version','expected_version','expected_assignment_version','reason']);$old_keys$;
  new_keys text := $new_keys$PERFORM private.rpc_keys(p_request,ARRAY['order_id','fulfillment_id','type','booking_slot_id','assigned_staff_id','expected_order_version','expected_version','expected_assignment_version','reason','crm_locked_until_ready']);$new_keys$;
  old_stage text := $old_stage$PERFORM private.rpc_require((v_new='pickup' AND v_order.processing_status IN ('placed','confirmed','scheduled')) OR (v_new='delivery' AND v_order.processing_status IN ('ready','out_for_delivery')),'invalid_assignment_stage');$old_stage$;
  new_stage text := $new_stage$PERFORM private.rpc_require((v_new='pickup' AND v_order.processing_status IN ('placed','confirmed','scheduled')) OR (v_new='delivery' AND (v_order.processing_status IN ('ready','out_for_delivery') OR (v_order.processing_status IN ('placed','confirmed','scheduled') AND p_request->>'crm_locked_until_ready'='true' AND private.has_permission(v_order.branch_id,'delivery','manage','crm')))),'invalid_assignment_stage');$new_stage$;
  old_capacity text := $old_capacity$SELECT count(*) INTO v_count FROM public.order_fulfillments WHERE assigned_staff_id=v_staff AND status IN ('pending','accepted','on_the_way','arrived','customer_handover') AND id IS DISTINCT FROM v_f.id;$old_capacity$;
  new_capacity text := $new_capacity$SELECT count(DISTINCT order_id) INTO v_count FROM public.order_fulfillments WHERE assigned_staff_id=v_staff AND status IN ('pending','accepted','on_the_way','arrived','customer_handover') AND order_id IS DISTINCT FROM v_order.id;$new_capacity$;
BEGIN
  SELECT pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_keys)=0 OR strpos(definition,old_stage)=0 OR strpos(definition,old_capacity)=0 THEN
    RAISE EXCEPTION 'CRM/attendance migration guard: order RPC changed';
  END IF;
  definition:=replace(definition,old_keys,new_keys);
  definition:=replace(definition,old_stage,new_stage);
  definition:=replace(definition,old_capacity,new_capacity);
  EXECUTE definition;
END
$orders_rpc$;

CREATE OR REPLACE FUNCTION public.crm_assign_rider(p_request jsonb,p_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  target public.orders%ROWTYPE;
  appointment timestamptz;
  mode text;
  request_body jsonb;
  pickup_slot uuid;
  delivery_slot uuid;
  pickup_result jsonb;
  delivery_result jsonb;
BEGIN
  PERFORM private.rpc_require(p_request_id IS NOT NULL,'request_id_required');
  mode=lower(coalesce(nullif(p_request->>'mode',''),CASE WHEN p_request->>'type'='pickup' THEN 'pickup' ELSE 'drop' END));
  PERFORM private.rpc_require(mode IN ('pickup','drop','both'),'invalid_assignment_mode','22023');
  appointment=(p_request->>'appointment')::timestamptz;
  PERFORM private.rpc_require(appointment IS NOT NULL AND appointment>now(),'invalid_assignment_appointment','22023');
  request_body=p_request-'appointment'-'mode'-'type';

  SELECT * INTO target FROM public.orders WHERE id=(p_request->>'order_id')::uuid FOR UPDATE;
  IF NOT FOUND OR NOT private.crm_delivery_branch_allowed(target.branch_id,'manage') THEN
    RAISE EXCEPTION 'The order is outside your assigned CRM branches.' USING ERRCODE='42501';
  END IF;
  PERFORM private.rpc_permission(target.branch_id,'delivery','manage','crm');
  PERFORM private.rpc_require(target.handover_mode='doorstep' AND target.processing_status<>'cancelled','order_not_assignable');
  PERFORM private.rpc_require(private.active_pin_rider((p_request->>'assigned_staff_id')::uuid,target.branch_id),'active_rider_required','42501');
  PERFORM private.rpc_require(EXISTS (
    SELECT 1 FROM public.staff_terms t WHERE t.staff_id=(p_request->>'assigned_staff_id')::uuid AND t.branch_id=target.branch_id
      AND t.employment_status='active' AND t.rider_availability='available' AND t.rider_capacity IS NOT NULL
      AND t.effective_from<=now() AND (t.effective_until IS NULL OR t.effective_until>now())
  ),'rider_unavailable','42501');

  IF mode='pickup' THEN
    PERFORM private.rpc_require(target.processing_status IN ('placed','confirmed','scheduled'),'invalid_assignment_stage');
  ELSIF mode='drop' THEN
    PERFORM private.rpc_require(target.processing_status='ready' OR (p_request->>'fulfillment_id' IS NOT NULL AND target.processing_status IN ('placed','confirmed','scheduled')),'delivery_requires_ready_order');
  ELSE
    PERFORM private.rpc_require(p_request->>'fulfillment_id' IS NULL,'both_requires_new_assignment');
    PERFORM private.rpc_require(target.processing_status IN ('placed','confirmed','scheduled'),'both_requires_pending_order');
  END IF;

  IF mode IN ('pickup','both') THEN
    SELECT s.id INTO pickup_slot FROM public.branch_booking_slots s WHERE s.branch_id=target.branch_id AND s.fulfillment_type='pickup'
      AND s.is_active AND s.cutoff_at>now() AND s.starts_at>now() AND s.starts_at<=appointment AND s.ends_at>appointment
      ORDER BY s.starts_at DESC,s.id LIMIT 1;
    PERFORM private.rpc_require(pickup_slot IS NOT NULL,'no_pickup_booking_slot','22023');
  END IF;
  IF mode IN ('drop','both') THEN
    SELECT s.id INTO delivery_slot FROM public.branch_booking_slots s WHERE s.branch_id=target.branch_id AND s.fulfillment_type='delivery'
      AND s.is_active AND s.cutoff_at>now() AND s.starts_at>now() AND s.starts_at<=appointment AND s.ends_at>appointment
      ORDER BY s.starts_at DESC,s.id LIMIT 1;
    PERFORM private.rpc_require(delivery_slot IS NOT NULL,'no_delivery_booking_slot','22023');
  END IF;

  IF mode='both' THEN
    PERFORM private.rpc_require(NOT EXISTS (
      SELECT 1 FROM public.order_fulfillments f WHERE f.order_id=target.id AND f.type IN ('pickup','delivery')
        AND f.status NOT IN ('cancelled','rejected','failed','rescheduled')
    ),'active_fulfillment_exists','23514');
    pickup_result=private.business_rpc('assign_order_fulfillment',request_body||jsonb_build_object(
      'order_id',target.id,'type','pickup','booking_slot_id',pickup_slot),p_request_id);
    SELECT * INTO target FROM public.orders WHERE id=target.id FOR UPDATE;
    delivery_result=private.business_rpc('assign_order_fulfillment',request_body||jsonb_build_object(
      'order_id',target.id,'type','delivery','booking_slot_id',delivery_slot,'expected_order_version',target.version,
      'crm_locked_until_ready','true'),md5(p_request_id::text||':delivery')::uuid);
    RETURN jsonb_build_object('mode','both','order_id',target.id,'branch_id',target.branch_id,
      'fulfillment_id',delivery_result->'fulfillment_id','fulfillment_ids',jsonb_build_array(pickup_result->'fulfillment_id',delivery_result->'fulfillment_id'),
      'pickup',pickup_result,'delivery',delivery_result);
  ELSIF mode='pickup' THEN
    RETURN private.business_rpc('assign_order_fulfillment',request_body||jsonb_build_object('order_id',target.id,'type','pickup','booking_slot_id',pickup_slot),p_request_id);
  ELSE
    RETURN private.business_rpc('assign_order_fulfillment',request_body||jsonb_build_object(
      'order_id',target.id,'type','delivery','booking_slot_id',delivery_slot,
      'crm_locked_until_ready',CASE WHEN target.processing_status IN ('placed','confirmed','scheduled') THEN 'true' ELSE 'false' END),p_request_id);
  END IF;
END;
$function$;

DO $workspace_counts$
DECLARE definition text; old_count text := $old_count$(SELECT count(*) FROM public.order_fulfillments af$old_count$; new_count text := $new_count$(SELECT count(DISTINCT af.order_id) FROM public.order_fulfillments af$new_count$;
BEGIN
  SELECT pg_get_functiondef('public.crm_delivery_workspace()'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_count)=0 THEN RAISE EXCEPTION 'CRM migration guard: rider count query changed'; END IF;
  EXECUTE replace(definition,old_count,new_count);
END
$workspace_counts$;

NOTIFY pgrst,'reload schema';
