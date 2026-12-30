CREATE FUNCTION public.crm_available_booking_slots(p_branch uuid,p_mode text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE branch public.branches%ROWTYPE;
BEGIN
  PERFORM private.rpc_require(private.crm_order_branch_allowed(p_branch,'orders','manage')
    AND private.crm_order_branch_allowed(p_branch,'customers','view'),'crm_branch_access_required','42501');
  PERFORM private.rpc_require(p_mode IN ('doorstep','counter'),'invalid_handover_mode');
  SELECT * INTO branch FROM public.branches WHERE id=p_branch AND is_active;
  PERFORM private.rpc_require(FOUND AND branch.booking_horizon_days IS NOT NULL,'branch_booking_unavailable','55000');
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id',available.id,'starts_at',available.starts_at,
      'ends_at',available.ends_at) ORDER BY available.starts_at,available.id)
    FROM (
      SELECT DISTINCT ON (s.starts_at) s.id,s.starts_at,s.ends_at
      FROM public.branch_booking_slots s
      WHERE s.branch_id=p_branch
        AND s.fulfillment_type=CASE p_mode WHEN 'doorstep' THEN 'pickup' ELSE 'counter_drop_off' END
        AND s.is_active AND s.cutoff_at>now() AND s.starts_at>now()
        AND (s.starts_at AT TIME ZONE branch.timezone)::date
          <= (now() AT TIME ZONE branch.timezone)::date+branch.booking_horizon_days
        AND (s.starts_at AT TIME ZONE branch.timezone)::date=(s.ends_at AT TIME ZONE branch.timezone)::date
        AND EXISTS(
          SELECT 1 FROM jsonb_array_elements(CASE
            WHEN jsonb_typeof(branch.opening_hours->(extract(isodow FROM s.starts_at AT TIME ZONE branch.timezone)::integer::text))='array'
            THEN branch.opening_hours->(extract(isodow FROM s.starts_at AT TIME ZONE branch.timezone)::integer::text)
            ELSE '[]'::jsonb END) w
          WHERE (s.starts_at AT TIME ZONE branch.timezone)::time >= (w->>'opens')::time
            AND (s.ends_at AT TIME ZONE branch.timezone)::time <= (w->>'closes')::time
        )
        AND (SELECT count(*) FROM public.order_fulfillments f WHERE f.booking_slot_id=s.id
          AND f.status NOT IN ('cancelled','rejected','failed','rescheduled')) < s.capacity
      ORDER BY s.starts_at,s.id
    ) available
  ),'[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.crm_available_booking_slots(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.crm_available_booking_slots(uuid,text) TO authenticated;

DO $migration$
DECLARE
  definition text := pg_get_functiondef('private.crm_booking_request(jsonb,timestamptz)'::regprocedure);
  anchor text := 'ORDER BY s.starts_at,s.id LIMIT 1;';
BEGIN
  IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
    RAISE EXCEPTION 'Unexpected CRM slot selection definition';
  END IF;
  EXECUTE replace(definition,anchor,
    'ORDER BY (s.starts_at=p_appointment) DESC NULLS LAST,s.starts_at,s.id LIMIT 1;');
END;
$migration$;

-- Admin already has workspace-wide order visibility. Share only order invalidations.
CREATE POLICY crm_order_updates_admin_read ON public.crm_order_live_updates FOR SELECT TO authenticated
USING (private.workspace_can_read_order(branch_id,'admin'));
NOTIFY pgrst, 'reload schema';
