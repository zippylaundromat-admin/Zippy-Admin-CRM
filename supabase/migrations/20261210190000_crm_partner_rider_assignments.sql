-- PIN riders are identified by their exact active roster assignment. No
-- branch-wide Partner delivery permission is needed to list their own routes.
CREATE FUNCTION private.active_pin_rider(p_staff uuid, p_branch uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM private.rider_pin_credentials c
    JOIN public.profiles p ON p.id = c.profile_id AND p.status = 'active' AND p.merged_into_profile_id IS NULL
    JOIN public.staff_invitation_drafts d ON d.id = c.roster_id AND d.is_roster AND d.is_active
    JOIN public.role_assignments a ON a.id = c.assignment_id AND a.profile_id = p.id
      AND a.branch_id = d.branch_id AND a.role_id = d.role_id AND a.is_active
      AND a.starts_at <= now() AND (a.ends_at IS NULL OR a.ends_at > now())
    JOIN public.roles r ON r.id = a.role_id AND r.code = 'rider' AND r.status = 'active'
    JOIN public.branches b ON b.id = a.branch_id AND b.is_active
    WHERE p.id = p_staff AND b.id = p_branch
  );
$$;
REVOKE ALL ON FUNCTION private.active_pin_rider(uuid,uuid) FROM PUBLIC, anon, authenticated;

-- Extend only the existing assignment prerequisites. Retain business hours,
-- transaction locking, capacity checks, events, and optimistic versions.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure);
  original text;
  replacement text;
  idx int;
  originals text[] := ARRAY[
    $old$FOUND AND v_terms.rider_availability='available' AND v_terms.rider_capacity IS NOT NULL AND private.is_active_staff(v_staff,v_order.branch_id)$old$,
    $old$AND g.workspace='partner' AND g.module='delivery' AND g.action='manage'),'rider_delivery_permission_required'$old$,
    $old$PERFORM private.rpc_require(v_branch.dispatch_horizon_days IS NOT NULL,'policy_not_configured:branch.dispatch_horizon_days','55000');$old$,
    $old$v_count<v_terms.rider_capacity,'rider_capacity_exceeded'$old$
  ];
  replacements text[] := ARRAY[
    $new$private.is_active_staff(v_staff,v_order.branch_id) AND ((v_terms.id IS NOT NULL AND v_terms.rider_availability='available' AND v_terms.rider_capacity IS NOT NULL) OR (v_terms.id IS NULL AND private.has_permission(v_order.branch_id,'delivery','manage','crm') AND private.active_pin_rider(v_staff,v_order.branch_id)))$new$,
    $new$AND g.workspace='partner' AND g.module='delivery' AND g.action='manage') OR (private.has_permission(v_order.branch_id,'delivery','manage','crm') AND private.active_pin_rider(v_staff,v_order.branch_id)),'rider_delivery_permission_required'$new$,
    $new$IF v_branch.dispatch_horizon_days IS NULL AND private.has_permission(v_order.branch_id,'delivery','manage','crm') THEN
     v_branch.dispatch_horizon_days := v_branch.booking_horizon_days;
   END IF;
   PERFORM private.rpc_require(v_branch.dispatch_horizon_days IS NOT NULL,'policy_not_configured:branch.dispatch_horizon_days','55000');$new$,
    $new$v_count<coalesce(v_terms.rider_capacity,1),'rider_capacity_exceeded'$new$
  ];
BEGIN
  FOR idx IN 1..array_length(originals,1) LOOP
    original := originals[idx]; replacement := replacements[idx];
    IF (length(definition) - length(replace(definition,original,''))) / length(original) <> 1 THEN
      RAISE EXCEPTION 'The shared fulfillment assignment definition changed at prerequisite %',idx;
    END IF;
    definition := replace(definition,original,replacement);
  END LOOP;
  EXECUTE definition;
END;
$migration$;

CREATE FUNCTION private.crm_delivery_branch_allowed(p_branch uuid, p_action text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM jsonb_array_elements(coalesce(public.crm_session()->'grants','[]'::jsonb)) g
    WHERE g->>'branchId'=p_branch::text AND g->>'module'='delivery'
      AND (g->>'action'='manage' OR (p_action='view' AND g->>'action'='view'))
  );
$$;
REVOKE ALL ON FUNCTION private.crm_delivery_branch_allowed(uuid,text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.crm_delivery_workspace() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'routes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id',f.id,'order_id',f.order_id,'branch_id',f.branch_id,'type',f.type,
        'status',f.status,'staff_id',f.assigned_staff_id,'starts_at',f.scheduled_start,
        'slot_id',f.booking_slot_id,'version',f.version,'assignment_version',f.assignment_version,
        'response_at',f.responded_at,'arrived_at',f.arrived_at,'outcome_reason',f.outcome_reason,
        'response_reason',f.response_reason,'completed_at',f.completed_at,'handover_at',f.customer_handover_at,
        'confirmed_bags',f.confirmed_bag_count,'confirmed_garments',f.confirmed_garment_count
      ) ORDER BY f.scheduled_start DESC, f.id)
      FROM public.order_fulfillments f
      WHERE f.type IN ('pickup','delivery') AND private.crm_delivery_branch_allowed(f.branch_id,'view')
    ), '[]'::jsonb),
    'riders', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', p.id,'name',p.full_name,'phone',p.phone_e164,
        'branch_id',a.branch_id,'capacity',coalesce(t.rider_capacity,CASE WHEN c.roster_id IS NOT NULL THEN 1 ELSE 0 END),
        'available',CASE WHEN t.id IS NOT NULL THEN t.rider_availability='available' AND t.rider_capacity IS NOT NULL ELSE c.roster_id IS NOT NULL END)
        ORDER BY p.full_name,p.id,a.branch_id)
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
$$;

CREATE FUNCTION public.crm_assign_rider(p_request jsonb,p_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  target public.orders%ROWTYPE;
  selected_slot uuid;
  appointment timestamptz := (p_request->>'appointment')::timestamptz;
  request_body jsonb := p_request - 'appointment';
BEGIN
  SELECT * INTO target FROM public.orders WHERE id=(p_request->>'order_id')::uuid;
  IF NOT FOUND OR NOT private.crm_delivery_branch_allowed(target.branch_id,'manage') THEN
    RAISE EXCEPTION 'The order is outside your assigned CRM branches.' USING ERRCODE='42501';
  END IF;
  PERFORM private.rpc_permission(target.branch_id,'delivery','manage','crm');
  IF NOT private.active_pin_rider((p_request->>'assigned_staff_id')::uuid,target.branch_id) THEN
    RAISE EXCEPTION 'Choose an active rider assigned to this branch.' USING ERRCODE='42501';
  END IF;
  SELECT s.id INTO selected_slot FROM public.branch_booking_slots s
  WHERE s.branch_id=target.branch_id AND s.fulfillment_type=p_request->>'type'
    AND s.is_active AND s.cutoff_at>now() AND s.starts_at>now()
    AND s.starts_at<=appointment AND s.ends_at>appointment
  ORDER BY s.starts_at DESC,s.id LIMIT 1;
  IF selected_slot IS NULL THEN
    RAISE EXCEPTION 'No active branch booking slot covers this time.' USING ERRCODE='22023';
  END IF;
  RETURN private.business_rpc('assign_order_fulfillment',
    request_body || jsonb_build_object('booking_slot_id',selected_slot),p_request_id);
END;
$$;

CREATE FUNCTION public.partner_assigned_routes() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(entry ORDER BY scheduled_start,id),'[]'::jsonb)
  FROM (
    SELECT f.scheduled_start,f.id,jsonb_build_object(
      'id',f.id,'order_number',o.order_number,'assignment_version',f.assignment_version,
      'staff_id',f.assigned_staff_id,'branch_id',f.branch_id,'branch_name',b.name,
      'type',f.type,'status',f.status,'starts_at',f.scheduled_start,'ends_at',f.scheduled_end,
      'customer_name',o.customer_snapshot->>'full_name',
      'phone',o.customer_snapshot->>'phone_e164','instructions',o.instructions,
      'address',CASE WHEN f.type='pickup' THEN o.pickup_address_snapshot ELSE o.delivery_address_snapshot END,
      'service',coalesce(items.service,''),
      'item_count',coalesce(items.item_count,0),'items',coalesce(items.lines,'[]'::jsonb),
      'priority',o.priority,'due_paise',greatest(0,private.rpc_order_balance(o.id))
    ) entry
    FROM public.order_fulfillments f
    JOIN public.orders o ON o.id=f.order_id AND o.branch_id=f.branch_id AND o.processing_status<>'cancelled'
    JOIN public.branches b ON b.id=f.branch_id
    LEFT JOIN LATERAL (
      SELECT string_agg(i.description,', ' ORDER BY i.position) AS service,
        sum(i.quantity) AS item_count,
        jsonb_agg(jsonb_build_object('name',i.description,'quantity',i.quantity) ORDER BY i.position)
          FILTER (WHERE i.quantity>0) AS lines
      FROM (
        SELECT oi.description,oi.position,coalesce(oi.garment_count,
          CASE WHEN oi.billing_unit IN ('piece','item') THEN coalesce(oi.actual_quantity,oi.estimated_quantity)::int ELSE 0 END) AS quantity
        FROM public.order_items oi WHERE oi.order_id=o.id AND oi.line_type IN ('service','garment','add_on','packaging')
      ) i
    ) items ON true
    WHERE (SELECT auth.jwt()->'app_metadata'->>'zippy_rider_pin')='true'
      AND f.assigned_staff_id=(SELECT private.current_profile_id())
      AND private.active_pin_rider(f.assigned_staff_id,f.branch_id)
      AND f.type IN ('pickup','delivery')
      AND f.status IN ('pending','accepted','on_the_way','arrived','customer_handover')
  ) scoped;
$$;

REVOKE ALL ON FUNCTION public.crm_delivery_workspace(), public.crm_assign_rider(jsonb,uuid),
  public.partner_assigned_routes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_delivery_workspace(), public.crm_assign_rider(jsonb,uuid),
  public.partner_assigned_routes() TO authenticated;
NOTIFY pgrst, 'reload schema';
