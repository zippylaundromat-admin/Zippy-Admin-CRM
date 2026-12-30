-- PIN riders appear in the Admin directory under the roster ID. Resolve that
-- ID to the existing assignment without exposing private credential records.
CREATE OR REPLACE FUNCTION public.admin_rider_crm_order_access(p_assignment_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_id uuid;
  v_assignment public.role_assignments%ROWTYPE;
BEGIN
  SELECT coalesce((SELECT c.assignment_id FROM private.rider_pin_credentials c
    WHERE c.roster_id = p_assignment_id), p_assignment_id) INTO v_id;
  SELECT a.* INTO v_assignment FROM public.role_assignments a
    JOIN public.roles r ON r.id = a.role_id AND r.code = 'rider'
    WHERE a.id = v_id;
  IF NOT FOUND OR v_assignment.branch_id IS NULL THEN
    RAISE EXCEPTION 'Rider assignment unavailable.' USING ERRCODE = '42501';
  END IF;
  PERFORM private.rpc_permission(v_assignment.branch_id, 'staff', 'manage', 'admin');
  PERFORM private.rpc_permission(v_assignment.branch_id, 'staff_accounts', 'manage_access', 'admin');
  RETURN jsonb_build_object('enabled', v_assignment.crm_order_access,
    'updated_at', v_assignment.updated_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.set_rider_crm_order_access(
  p_assignment_id uuid, p_enabled boolean, p_expected_updated_at timestamptz
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_id uuid;
  v_assignment public.role_assignments%ROWTYPE;
BEGIN
  IF p_enabled IS NULL OR p_expected_updated_at IS NULL THEN
    RAISE EXCEPTION 'A value and version are required.' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce((SELECT c.assignment_id FROM private.rider_pin_credentials c
    WHERE c.roster_id = p_assignment_id), p_assignment_id) INTO v_id;
  SELECT a.* INTO v_assignment FROM public.role_assignments a
    JOIN public.roles r ON r.id = a.role_id AND r.code = 'rider' AND r.status = 'active'
    WHERE a.id = v_id FOR UPDATE OF a;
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
    WHERE id = v_id;
END;
$$;
NOTIFY pgrst, 'reload schema';
