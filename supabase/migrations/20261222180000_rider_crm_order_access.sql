-- A rider's order-list permission is independent of CRM roles and permissions.
ALTER TABLE public.role_assignments
  ADD COLUMN crm_order_access boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.partner_crm_order_access(p_branch_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT a.crm_order_access
    FROM public.role_assignments a
    JOIN public.roles r ON r.id = a.role_id AND r.code = 'rider' AND r.status = 'active'
    WHERE a.profile_id = private.current_profile_id() AND a.branch_id = p_branch_id
      AND a.is_active AND a.starts_at <= now() AND (a.ends_at IS NULL OR a.ends_at > now())
      AND (SELECT auth.jwt()->'app_metadata'->>'zippy_rider_pin') = 'true'
      AND private.active_pin_rider(a.profile_id, a.branch_id)
    LIMIT 1), false);
$$;
REVOKE ALL ON FUNCTION public.partner_crm_order_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_crm_order_access(uuid) TO authenticated;

CREATE FUNCTION public.admin_rider_crm_order_access(p_assignment_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_assignment public.role_assignments%ROWTYPE;
BEGIN
  SELECT a.* INTO v_assignment FROM public.role_assignments a
    JOIN public.roles r ON r.id = a.role_id AND r.code = 'rider'
    WHERE a.id = p_assignment_id;
  IF NOT FOUND OR v_assignment.branch_id IS NULL THEN
    RAISE EXCEPTION 'Rider assignment unavailable.' USING ERRCODE = '42501';
  END IF;
  PERFORM private.rpc_permission(v_assignment.branch_id, 'staff', 'manage', 'admin');
  PERFORM private.rpc_permission(v_assignment.branch_id, 'staff_accounts', 'manage_access', 'admin');
  RETURN jsonb_build_object('enabled', v_assignment.crm_order_access,
    'updated_at', v_assignment.updated_at);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_rider_crm_order_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_rider_crm_order_access(uuid) TO authenticated;

CREATE FUNCTION public.set_rider_crm_order_access(
  p_assignment_id uuid, p_enabled boolean, p_expected_updated_at timestamptz
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_assignment public.role_assignments%ROWTYPE;
BEGIN
  IF p_enabled IS NULL OR p_expected_updated_at IS NULL THEN
    RAISE EXCEPTION 'A value and version are required.' USING ERRCODE = '22023';
  END IF;
  SELECT a.* INTO v_assignment FROM public.role_assignments a
    JOIN public.roles r ON r.id = a.role_id AND r.code = 'rider' AND r.status = 'active'
    WHERE a.id = p_assignment_id FOR UPDATE OF a;
  IF NOT FOUND OR v_assignment.branch_id IS NULL THEN
    RAISE EXCEPTION 'Rider assignment unavailable.' USING ERRCODE = '42501';
  END IF;
  PERFORM private.rpc_permission(v_assignment.branch_id, 'staff', 'manage', 'admin');
  PERFORM private.rpc_permission(v_assignment.branch_id, 'staff_accounts', 'manage_access', 'admin');
  IF v_assignment.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Rider access changed. Reopen and try again.' USING ERRCODE = '40001';
  END IF;
  UPDATE public.role_assignments
    SET crm_order_access = p_enabled, updated_at = clock_timestamp()
    WHERE id = p_assignment_id;
END;
$$;
REVOKE ALL ON FUNCTION public.set_rider_crm_order_access(uuid,boolean,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_rider_crm_order_access(uuid,boolean,timestamptz) TO authenticated;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'role_assignments') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.role_assignments;
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
