-- The read RPC is STABLE and cannot invoke private.rpc_permission(), which
-- takes FOR SHARE locks. Use the equivalent non-locking permission predicate.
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
  IF NOT private.has_permission(v_assignment.branch_id, 'staff', 'manage', 'admin')
    OR NOT private.has_permission(v_assignment.branch_id, 'staff_accounts', 'manage_access', 'admin') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('enabled', v_assignment.crm_order_access,
    'updated_at', v_assignment.updated_at);
END;
$$;
NOTIFY pgrst, 'reload schema';
