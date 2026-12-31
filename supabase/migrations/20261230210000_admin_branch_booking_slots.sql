-- Admin-only management of existing branch_booking_slots. No existing slot is changed.
CREATE OR REPLACE FUNCTION private.seed_branch_booking_slots(p_branch uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_day date; v_hour integer; v_kind text; v_start timestamptz; v_end timestamptz;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.branches WHERE id = p_branch AND is_active) OR
     EXISTS (SELECT 1 FROM public.branch_booking_slots WHERE branch_id = p_branch) THEN
    RETURN;
  END IF;
  -- Match the established 09:00–21:00 IST, three-hour, capacity-12 schedule.
  FOR v_day IN SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date + n) FROM generate_series(1, 30) AS n LOOP
    FOREACH v_kind IN ARRAY ARRAY['pickup', 'delivery', 'counter_drop_off'] LOOP
      FOREACH v_hour IN ARRAY ARRAY[9, 12, 15, 18] LOOP
        v_start := (v_day::timestamp + make_interval(hours => v_hour)) AT TIME ZONE 'Asia/Kolkata';
        v_end := v_start + interval '3 hours';
        INSERT INTO public.branch_booking_slots(branch_id, fulfillment_type, starts_at, ends_at, cutoff_at, capacity, is_express, is_active)
        VALUES (p_branch, v_kind, v_start, v_end, v_start, 12, false, true)
        ON CONFLICT (branch_id, fulfillment_type, starts_at, ends_at) DO NOTHING;
      END LOOP;
    END LOOP;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.seed_branch_booking_slots(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.seed_new_branch_booking_slots()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.seed_branch_booking_slots(NEW.id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS seed_new_branch_booking_slots ON public.branches;
CREATE TRIGGER seed_new_branch_booking_slots AFTER INSERT ON public.branches
FOR EACH ROW EXECUTE FUNCTION private.seed_new_branch_booking_slots();

-- Existing branches with any configured slots, including expired slots, are untouched.
DO $$ DECLARE v_branch uuid; BEGIN
  FOR v_branch IN SELECT b.id FROM public.branches b WHERE b.is_active
    AND NOT EXISTS (SELECT 1 FROM public.branch_booking_slots s WHERE s.branch_id = b.id)
  LOOP PERFORM private.seed_branch_booking_slots(v_branch); END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.admin_branch_slot_list(p_branch uuid, p_day date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.require_crm_administrator();
  PERFORM private.rpc_require(private.has_permission(p_branch, 'branches', 'manage', 'admin'), 'permission_denied', '42501');
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.starts_at, s.fulfillment_type)
    FROM public.branch_booking_slots s WHERE s.branch_id = p_branch
      AND (s.starts_at AT TIME ZONE 'Asia/Kolkata')::date = p_day), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.admin_branch_slot_manage(p_request jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_branch uuid; v_id uuid; v_action text; v_kind text; v_start timestamptz; v_end timestamptz;
  v_capacity integer; v_express boolean; v_existing public.branch_booking_slots%ROWTYPE;
BEGIN
  PERFORM private.require_crm_administrator();
  v_branch := (p_request->>'branch_id')::uuid;
  v_action := p_request->>'action';
  PERFORM private.rpc_require(private.has_permission(v_branch, 'branches', 'manage', 'admin'), 'permission_denied', '42501');
  PERFORM 1 FROM public.branches WHERE id = v_branch FOR UPDATE;
  PERFORM private.rpc_require(FOUND, 'branch_not_found', '22023');

  IF v_action IN ('update', 'delete') THEN
    v_id := (p_request->>'id')::uuid;
    SELECT * INTO v_existing FROM public.branch_booking_slots
      WHERE id = v_id AND branch_id = v_branch FOR UPDATE;
    PERFORM private.rpc_require(FOUND, 'slot_not_found', '22023');
    PERFORM private.rpc_require(v_existing.starts_at > now(), 'past_slot_locked', '22023');
    PERFORM private.rpc_require(NOT EXISTS (
      SELECT 1 FROM public.order_fulfillments f WHERE f.booking_slot_id = v_id
    ), 'booked_slot_locked', '23503');
  END IF;
  IF v_action = 'delete' THEN
    DELETE FROM public.branch_booking_slots WHERE id = v_id;
    RETURN v_id;
  END IF;
  PERFORM private.rpc_require(v_action IN ('create', 'update'), 'invalid_action', '22023');
  v_kind := p_request->>'fulfillment_type';
  v_start := (p_request->>'starts_at')::timestamptz;
  v_end := (p_request->>'ends_at')::timestamptz;
  v_capacity := (p_request->>'capacity')::integer;
  v_express := coalesce((p_request->>'is_express')::boolean, false);
  PERFORM private.rpc_require(v_kind IN ('pickup', 'delivery', 'counter_drop_off', 'counter_collection')
    AND v_start > now() AND v_end > v_start AND v_end <= v_start + interval '12 hours'
    AND (v_start AT TIME ZONE 'Asia/Kolkata')::date = ((v_end - interval '1 second') AT TIME ZONE 'Asia/Kolkata')::date
    AND v_capacity BETWEEN 1 AND 500, 'invalid_slot', '22023');
  PERFORM private.rpc_require(NOT EXISTS (
    SELECT 1 FROM public.branch_booking_slots s WHERE s.branch_id = v_branch
      AND s.fulfillment_type = v_kind AND s.is_active AND s.id IS DISTINCT FROM v_id
      AND s.starts_at < v_end AND s.ends_at > v_start
  ), 'slot_overlap', '23514');
  IF v_action = 'create' THEN
    INSERT INTO public.branch_booking_slots(branch_id, fulfillment_type, starts_at, ends_at, cutoff_at, capacity, is_express, is_active)
    VALUES(v_branch, v_kind, v_start, v_end, v_start, v_capacity, v_express, true) RETURNING id INTO v_id;
  ELSE
    UPDATE public.branch_booking_slots SET fulfillment_type = v_kind, starts_at = v_start, ends_at = v_end,
      cutoff_at = v_start, capacity = v_capacity, is_express = v_express WHERE id = v_id;
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.admin_branch_slot_list(uuid,date), public.admin_branch_slot_manage(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_branch_slot_list(uuid,date), public.admin_branch_slot_manage(jsonb) TO authenticated;
