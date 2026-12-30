-- Expose only the assigned rider's current delivery handover facts.  The
-- existing order_items RLS intentionally hides raw rows from riders; this
-- SECURITY DEFINER read keeps that policy intact while giving the handover
-- RPC the exact immutable item ids and quantities it validates.
CREATE OR REPLACE FUNCTION public.partner_delivery_handover_snapshot(p_fulfillment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_f public.order_fulfillments%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_actor uuid;
BEGIN
  SELECT * INTO v_f
  FROM public.order_fulfillments
  WHERE id=p_fulfillment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'delivery_route_not_found' USING ERRCODE='P0002';
  END IF;

  v_actor := private.current_profile_id();
  IF (SELECT auth.jwt()->'app_metadata'->>'zippy_rider_pin') <> 'true'
     OR v_f.assigned_staff_id IS DISTINCT FROM v_actor
     OR NOT private.active_pin_rider(v_f.assigned_staff_id,v_f.branch_id) THEN
    RAISE EXCEPTION 'assigned_rider_required' USING ERRCODE='42501';
  END IF;
  IF v_f.type <> 'delivery' OR v_f.status NOT IN ('arrived','customer_handover','completed') THEN
    RAISE EXCEPTION 'delivery_handover_not_available' USING ERRCODE='23514';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id=v_f.order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE='P0002';
  END IF;

  RETURN jsonb_build_object(
    'fulfillment_id',v_f.id,
    'order_id',v_order.id,
    'status',v_f.status,
    'version',v_f.version,
    'assignment_version',v_f.assignment_version,
    'bag_count',v_order.bag_count,
    'items',coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id',i.id,
        'name',i.description,
        'quantity',coalesce(i.actual_quantity,i.estimated_quantity),
        'garment_count',coalesce(i.garment_count,0)
      ) ORDER BY i.position)
      FROM public.order_items i
      WHERE i.order_id=v_order.id
        AND i.line_type IN ('service','garment','add_on','packaging')
        AND coalesce(i.actual_quantity,i.estimated_quantity)>0
    ),'[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.partner_delivery_handover_snapshot(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_delivery_handover_snapshot(uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
