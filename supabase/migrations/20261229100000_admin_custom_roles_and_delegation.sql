-- Keep admin_session() reserved for the existing protected Super Admin workflows.
-- This session identifies branch-scoped custom Admin grants without changing CRM access.
CREATE OR REPLACE FUNCTION public.admin_workspace_session() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH actor AS (
    SELECT p.id, p.full_name, u.email
    FROM public.profiles p JOIN auth.users u ON u.id = p.auth_user_id
    WHERE p.id = private.current_profile_id() AND p.status = 'active'
      AND p.identity_status = 'verified' AND p.merged_into_profile_id IS NULL
      AND u.deleted_at IS NULL AND NOT coalesce(u.is_anonymous, false)
      AND (u.banned_until IS NULL OR u.banned_until <= now())
      AND u.email IS NOT NULL AND u.email_confirmed_at IS NOT NULL
  ), active_grants AS (
    SELECT a.id, a.branch_id, r.code, r.is_system_protected, g.module, g.action
    FROM actor p JOIN public.role_assignments a ON a.profile_id = p.id
    JOIN public.roles r ON r.id = a.role_id AND r.status = 'active'
    JOIN public.role_permissions g ON g.role_id = r.id AND g.workspace = 'admin'
    WHERE a.is_active AND a.starts_at <= now() AND (a.ends_at IS NULL OR a.ends_at > now())
  )
  SELECT CASE WHEN EXISTS(SELECT 1 FROM active_grants) THEN
    (SELECT jsonb_build_object(
      'allowed', true, 'profile_id', p.id, 'name', p.full_name, 'email', p.email,
      'superAdmin', EXISTS(SELECT 1 FROM active_grants WHERE branch_id IS NULL AND code = 'super_admin' AND is_system_protected),
      'branchIds', coalesce((SELECT jsonb_agg(DISTINCT branch_id) FROM active_grants WHERE branch_id IS NOT NULL), '[]'::jsonb),
      'grants', coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('branchId', branch_id, 'module', module, 'action', action)) FROM active_grants), '[]'::jsonb)
    ) FROM actor p)
    ELSE jsonb_build_object('allowed', false) END;
$$;
REVOKE ALL ON FUNCTION public.admin_workspace_session() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_workspace_session() TO authenticated;

-- Every role change checks the actor's access to both the old and new grants.
-- The protected global Super Admin assignment and cross-workspace roles cannot be reassigned here.
CREATE OR REPLACE FUNCTION public.admin_reassign_staff_role(
  p_assignment_id uuid, p_role_id uuid, p_expected_updated_at timestamptz, p_reason text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := private.current_profile_id();
  assignment public.role_assignments%ROWTYPE;
  target public.profiles%ROWTYPE;
  old_role public.roles%ROWTYPE;
  new_role public.roles%ROWTYPE;
  grant_row record;
BEGIN
  PERFORM private.rpc_reason(p_reason);
  PERFORM pg_advisory_xact_lock(hashtextextended('staff-access-management', 0));
  SELECT * INTO assignment FROM public.role_assignments WHERE id = p_assignment_id FOR UPDATE;
  IF NOT FOUND OR assignment.branch_id IS NULL THEN RAISE EXCEPTION 'Staff assignment unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM private.rpc_permission(assignment.branch_id, 'staff_accounts', 'manage_access', 'admin');
  PERFORM private.rpc_permission(assignment.branch_id, 'permissions', 'manage_access', 'admin');
  SELECT * INTO target FROM public.profiles WHERE id = assignment.profile_id FOR UPDATE;
  SELECT * INTO old_role FROM public.roles WHERE id = assignment.role_id FOR SHARE;
  SELECT * INTO new_role FROM public.roles WHERE id = p_role_id FOR SHARE;
  IF actor IS NULL OR old_role.id IS NULL OR new_role.id IS NULL
    OR target.id = actor OR target.status <> 'active' OR target.identity_status <> 'verified'
    OR target.merged_into_profile_id IS NOT NULL OR target.user_type = 'super_admin'
    OR old_role.is_system_protected OR new_role.is_system_protected OR new_role.status <> 'active'
    OR old_role.code = 'rider' OR new_role.code = 'rider'
    OR target.auth_user_id IS NULL OR old_role.id = new_role.id THEN
    RAISE EXCEPTION 'Protected or ineligible staff role' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = target.auth_user_id
    AND u.deleted_at IS NULL AND NOT coalesce(u.is_anonymous, false)
    AND (u.banned_until IS NULL OR u.banned_until <= now())
    AND (u.email_confirmed_at IS NOT NULL OR u.phone_confirmed_at IS NOT NULL))
    OR NOT EXISTS (SELECT 1 FROM public.branches b WHERE b.id = assignment.branch_id AND b.is_active) THEN
    RAISE EXCEPTION 'Staff account or branch is inactive' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.role_assignments a JOIN public.roles r ON r.id = a.role_id
    WHERE a.profile_id = target.id AND r.is_system_protected)
    OR EXISTS (SELECT 1 FROM public.role_permissions g WHERE g.role_id IN (old_role.id, new_role.id) AND g.workspace <> 'admin') THEN
    RAISE EXCEPTION 'Cross-workspace or protected assignment' USING ERRCODE = '42501';
  END IF;
  IF assignment.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Staff assignment changed; refresh before retrying' USING ERRCODE = '40001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.role_assignments WHERE profile_id = target.id
    AND branch_id = assignment.branch_id AND role_id = new_role.id AND id <> assignment.id) THEN
    RAISE EXCEPTION 'Requested role is already assigned to this staff member and branch' USING ERRCODE = '23505';
  END IF;
  FOR grant_row IN SELECT g.workspace, g.module, g.action FROM public.role_permissions g
    WHERE g.role_id IN (old_role.id, new_role.id) ORDER BY g.workspace, g.module, g.action FOR SHARE OF g LOOP
    PERFORM private.rpc_permission(assignment.branch_id, grant_row.module, grant_row.action, grant_row.workspace);
  END LOOP;
  UPDATE public.role_assignments SET role_id = new_role.id, granted_by = actor,
    updated_at = clock_timestamp() WHERE id = assignment.id;
  INSERT INTO private.audit_events(actor_id, action, entity_type, entity_id, branch_id, module, reason, redacted_details)
    VALUES(actor, 'staff_role_reassigned', 'role_assignment', assignment.id, assignment.branch_id,
      'permissions', btrim(p_reason), jsonb_build_object('previous_role_id', old_role.id, 'role_id', new_role.id));
END;
$$;
REVOKE ALL ON FUNCTION public.admin_reassign_staff_role(uuid,uuid,timestamptz,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reassign_staff_role(uuid,uuid,timestamptz,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.manage_admin_staff(p_request jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  credential private.rider_pin_credentials%ROWTYPE;
  operation text := p_request->>'action';
  rider_branch uuid;
  requested_branch uuid;
  new_role public.roles%ROWTYPE;
  old_role public.roles%ROWTYPE;
  old_registry public.staff_invitation_drafts%ROWTYPE;
  permission_row record;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('staff-access-management', 0));
  -- A caller with staff:manage alone must not assign a role carrying stronger grants.
  IF operation IN ('add', 'edit') AND p_request->>'role_id' IS NOT NULL THEN
    requested_branch := (p_request->>'branch_id')::uuid;
    PERFORM private.rpc_permission(requested_branch, 'staff_accounts', 'manage_access', 'admin');
    PERFORM private.rpc_permission(requested_branch, 'permissions', 'manage_access', 'admin');
    SELECT * INTO new_role FROM public.roles WHERE id = (p_request->>'role_id')::uuid FOR SHARE;
    IF NOT FOUND OR new_role.is_system_protected OR new_role.status <> 'active' THEN
      RAISE EXCEPTION 'Protected or inactive role' USING ERRCODE = '42501';
    END IF;
    IF operation = 'edit' THEN
      SELECT * INTO old_registry FROM public.staff_invitation_drafts
        WHERE id = (p_request->>'id')::uuid FOR UPDATE;
      IF FOUND THEN
        PERFORM private.rpc_permission(old_registry.branch_id, 'staff_accounts', 'manage_access', 'admin');
        PERFORM private.rpc_permission(old_registry.branch_id, 'permissions', 'manage_access', 'admin');
        SELECT * INTO old_role FROM public.roles WHERE id = old_registry.role_id FOR SHARE;
      END IF;
    END IF;
    IF NOT coalesce((public.admin_session()->>'allowed')::boolean, false) THEN
      FOR permission_row IN SELECT workspace, module, action FROM public.role_permissions
        WHERE role_id IN (new_role.id, old_role.id) ORDER BY workspace, module, action FOR SHARE LOOP
        PERFORM private.rpc_permission(requested_branch, permission_row.module, permission_row.action, permission_row.workspace);
      END LOOP;
    END IF;
  END IF;

  SELECT c.* INTO credential FROM private.rider_pin_credentials c
    WHERE (p_request->>'id')::uuid IN (c.roster_id, c.assignment_id);
  IF NOT FOUND THEN
    PERFORM private.manage_admin_staff(p_request);
    RETURN;
  END IF;
  SELECT d.branch_id INTO rider_branch FROM public.staff_invitation_drafts d WHERE d.id = credential.roster_id;
  PERFORM private.rpc_permission(rider_branch, 'staff', 'manage', 'admin');
  PERFORM private.rpc_permission(rider_branch, 'staff_accounts', 'manage_access', 'admin');
  IF (p_request->>'id')::uuid IS DISTINCT FROM credential.roster_id OR operation IS NULL OR operation NOT IN ('activate', 'deactivate') THEN
    RAISE EXCEPTION 'Use the Rider editor for credentials. Linked identities must be retained.' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.profiles p WHERE p.id = credential.profile_id AND p.user_type <> 'super_admin'
    AND p.merged_into_profile_id IS NULL AND p.status <> 'anonymized' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This staff account is protected.' USING ERRCODE = '42501'; END IF;
  IF operation = 'deactivate' AND EXISTS (SELECT 1 FROM public.order_fulfillments f
      WHERE f.assigned_staff_id = credential.profile_id AND f.status IN ('pending','accepted','on_the_way','arrived','customer_handover')) THEN
    RAISE EXCEPTION 'Resolve active delivery assignments before deactivating.' USING ERRCODE = '23514';
  END IF;
  PERFORM private.manage_admin_staff(p_request);
  UPDATE public.role_assignments SET is_active = operation = 'activate' WHERE id = credential.assignment_id;
  UPDATE public.profiles SET status = CASE WHEN operation = 'activate' THEN 'active' ELSE 'inactive' END WHERE id = credential.profile_id;
  UPDATE private.rider_pin_credentials c SET version = gen_random_uuid() WHERE c.roster_id = credential.roster_id;
  IF operation = 'deactivate' THEN
    DELETE FROM auth.sessions s USING public.profiles p WHERE p.id = credential.profile_id AND s.user_id = p.auth_user_id;
  END IF;
END;
$$;
NOTIFY pgrst, 'reload schema';
