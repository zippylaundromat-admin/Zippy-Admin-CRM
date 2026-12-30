-- CRM-only rider assignment modes, live availability and rider directory.
-- This migration keeps existing tables/RLS and changes only the protected
-- delivery workspace/RPC surface consumed by CRM Orders.

DO $publication$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='staff_terms'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.staff_terms;
  END IF;
END
$publication$;

CREATE OR REPLACE FUNCTION public.crm_delivery_workspace() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT jsonb_build_object(
    'routes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id',f.id,'order_id',f.order_id,'branch_id',f.branch_id,'type',f.type,
        'status',f.status,'staff_id',f.assigned_staff_id,'starts_at',f.scheduled_start,
        'ends_at',f.scheduled_end,'attempt',f.attempt_number,'accepted_at',f.accepted_at,
        'rider_name',p.full_name,'rider_phone',CASE WHEN p.status='active' THEN p.phone_e164 END,
        'handover_photo_id',f.confirmation_snapshot->>'evidence_attachment_id',
        'branch_photo_id',f.confirmation_snapshot->>'branch_evidence_attachment_id',
        'branch_offered_at',f.confirmation_snapshot->>'branch_offered_at',
        'slot_id',f.booking_slot_id,'version',f.version,'assignment_version',f.assignment_version,
        'response_at',f.responded_at,'arrived_at',f.arrived_at,'outcome_reason',f.outcome_reason,
        'response_reason',f.response_reason,'completed_at',f.completed_at,'handover_at',f.customer_handover_at,
        'branch_received_at',f.branch_received_at,
        'branch_receipt_ready',CASE WHEN f.type='pickup' AND (EXISTS (SELECT 1 FROM private.rider_pin_credentials c
          WHERE c.profile_id=f.assigned_staff_id) OR EXISTS (SELECT 1 FROM private.rider_pickup_drafts d
          WHERE d.fulfillment_id=f.id AND d.assignment_version=f.assignment_version))
          THEN f.confirmation_snapshot->>'branch_evidence_attachment_id' IS NOT NULL ELSE true END,
        'confirmed_bags',coalesce((f.confirmation_snapshot->'observed_counts'->>'bags')::int,f.confirmed_bag_count),
        'confirmed_garments',coalesce((f.confirmation_snapshot->'observed_counts'->>'garments')::int,f.confirmed_garment_count)
      ) ORDER BY f.scheduled_start DESC, f.id)
      FROM public.order_fulfillments f
      LEFT JOIN public.profiles p ON p.id=f.assigned_staff_id AND p.status<>'anonymized'
        AND p.merged_into_profile_id IS NULL
      WHERE f.type IN ('pickup','delivery') AND private.crm_delivery_branch_allowed(f.branch_id,'view')
    ), '[]'::jsonb),
    'riders', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id',p.id,'name',p.full_name,'phone',p.phone_e164,'branch_id',a.branch_id,'branch_name',b.name,
        'capacity',coalesce(t.rider_capacity,0),
        'available',coalesce(t.rider_availability='available' AND t.rider_capacity IS NOT NULL,false),
        'active_task_count',(SELECT count(*) FROM public.order_fulfillments af
          WHERE af.assigned_staff_id=p.id AND af.branch_id=a.branch_id
            AND af.status IN ('pending','accepted','on_the_way','arrived','customer_handover')),
        'completed_task_count',(SELECT count(*) FROM public.order_fulfillments cf
          WHERE cf.assigned_staff_id=p.id AND cf.branch_id=a.branch_id
            AND cf.status IN ('completed','branch_received')),
        'task_count',(SELECT count(*) FROM public.order_fulfillments tf
          WHERE tf.assigned_staff_id=p.id AND tf.branch_id=a.branch_id
            AND tf.status NOT IN ('cancelled','rejected','failed','rescheduled'))
      ) ORDER BY p.full_name,p.id,a.branch_id)
      FROM public.role_assignments a
      JOIN public.roles r ON r.id=a.role_id AND r.status='active'
      JOIN public.profiles p ON p.id=a.profile_id AND p.status='active' AND p.merged_into_profile_id IS NULL
      JOIN public.branches b ON b.id=a.branch_id AND b.is_active
      JOIN private.rider_pin_credentials c ON c.assignment_id=a.id AND private.active_pin_rider(p.id,a.branch_id)
      LEFT JOIN public.staff_terms t ON t.staff_id=p.id AND t.branch_id=a.branch_id AND t.employment_status='active'
        AND t.effective_from<=now() AND (t.effective_until IS NULL OR t.effective_until>now())
      WHERE a.is_active AND a.starts_at<=now() AND (a.ends_at IS NULL OR a.ends_at>now())
        AND private.crm_delivery_branch_allowed(a.branch_id,'view')
    ), '[]'::jsonb)
  );
$function$;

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
    SELECT 1 FROM public.staff_terms t
    WHERE t.staff_id=(p_request->>'assigned_staff_id')::uuid AND t.branch_id=target.branch_id
      AND t.employment_status='active' AND t.rider_availability='available' AND t.rider_capacity IS NOT NULL
      AND t.effective_from<=now() AND (t.effective_until IS NULL OR t.effective_until>now())
  ),'rider_unavailable','42501');

  IF mode='pickup' THEN
    PERFORM private.rpc_require(target.processing_status IN ('placed','confirmed','scheduled'),'invalid_assignment_stage');
  ELSIF mode='drop' THEN
    PERFORM private.rpc_require(target.processing_status='ready','delivery_requires_ready_order');
  ELSE
    PERFORM private.rpc_require(p_request->>'fulfillment_id' IS NULL,'both_requires_new_assignment');
    PERFORM private.rpc_require(target.processing_status='ready','delivery_requires_ready_order');
  END IF;

  IF mode IN ('pickup','both') THEN
    SELECT s.id INTO pickup_slot FROM public.branch_booking_slots s
    WHERE s.branch_id=target.branch_id AND s.fulfillment_type='pickup'
      AND s.is_active AND s.cutoff_at>now() AND s.starts_at>now()
      AND s.starts_at<=appointment AND s.ends_at>appointment
    ORDER BY s.starts_at DESC,s.id LIMIT 1;
    PERFORM private.rpc_require(pickup_slot IS NOT NULL,'no_pickup_booking_slot','22023');
  END IF;
  IF mode IN ('drop','both') THEN
    SELECT s.id INTO delivery_slot FROM public.branch_booking_slots s
    WHERE s.branch_id=target.branch_id AND s.fulfillment_type='delivery'
      AND s.is_active AND s.cutoff_at>now() AND s.starts_at>now()
      AND s.starts_at<=appointment AND s.ends_at>appointment
    ORDER BY s.starts_at DESC,s.id LIMIT 1;
    PERFORM private.rpc_require(delivery_slot IS NOT NULL,'no_delivery_booking_slot','22023');
  END IF;

  IF mode='both' THEN
    PERFORM private.rpc_require(NOT EXISTS (
      SELECT 1 FROM public.order_fulfillments f WHERE f.order_id=target.id
        AND f.type IN ('pickup','delivery')
        AND f.status IN ('pending','accepted','on_the_way','arrived','customer_handover')
    ),'active_fulfillment_exists','23514');
    pickup_result=private.business_rpc('assign_order_fulfillment',request_body||jsonb_build_object(
      'order_id',target.id,'type','pickup','booking_slot_id',pickup_slot),p_request_id);
    SELECT * INTO target FROM public.orders WHERE id=target.id FOR UPDATE;
    delivery_result=private.business_rpc('assign_order_fulfillment',request_body||jsonb_build_object(
      'order_id',target.id,'type','delivery','booking_slot_id',delivery_slot,
      'expected_order_version',target.version),md5(p_request_id::text||':delivery')::uuid);
    RETURN jsonb_build_object(
      'mode','both','order_id',target.id,'branch_id',target.branch_id,
      'fulfillment_id',delivery_result->'fulfillment_id',
      'fulfillment_ids',jsonb_build_array(pickup_result->'fulfillment_id',delivery_result->'fulfillment_id'),
      'pickup',pickup_result,'delivery',delivery_result);
  ELSIF mode='pickup' THEN
    RETURN private.business_rpc('assign_order_fulfillment',request_body||jsonb_build_object(
      'order_id',target.id,'type','pickup','booking_slot_id',pickup_slot),p_request_id);
  ELSE
    RETURN private.business_rpc('assign_order_fulfillment',request_body||jsonb_build_object(
      'order_id',target.id,'type','delivery','booking_slot_id',delivery_slot),p_request_id);
  END IF;
END;
$function$;

-- Direct business assignment must use the same live attendance availability
-- rule; the former PIN-only CRM fallback allowed offline riders to be assigned.
DO $strict_availability$
DECLARE
  definition text;
  old_condition text := $old$private.is_active_staff(v_staff,v_order.branch_id) AND ((v_terms.id IS NOT NULL AND v_terms.rider_availability='available' AND v_terms.rider_capacity IS NOT NULL) OR (v_terms.id IS NULL AND private.has_permission(v_order.branch_id,'delivery','manage','crm') AND private.active_pin_rider(v_staff,v_order.branch_id)))$old$;
  new_condition text := $new$private.is_active_staff(v_staff,v_order.branch_id) AND v_terms.id IS NOT NULL AND v_terms.rider_availability='available' AND v_terms.rider_capacity IS NOT NULL$new$;
BEGIN
  SELECT pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_condition)=0 THEN
    RAISE EXCEPTION 'CRM migration guard: rpc_orders rider availability condition changed';
  END IF;
  EXECUTE replace(definition,old_condition,new_condition);
END
$strict_availability$;

