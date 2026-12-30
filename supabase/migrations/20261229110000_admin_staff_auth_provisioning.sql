-- Provision a confirmed Auth identity into an explicitly branch-scoped Admin role.
-- Auth user creation stays in the server-only Edge Function; this RPC owns all
-- profile and role assignment writes and applies the same delegation checks.
CREATE OR REPLACE FUNCTION public.admin_provision_staff_identity(
  p_auth_user_id uuid,
  p_name text,
  p_phone text,
  p_branch_id uuid,
  p_role_id uuid,
  p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := private.current_profile_id();
  actor_auth uuid := auth.uid();
  target_auth auth.users%ROWTYPE;
  target_email text;
  target_profile uuid;
  target_role public.roles%ROWTYPE;
  grant_row record;
BEGIN
  PERFORM private.rpc_reason(p_reason);
  IF actor IS NULL OR actor_auth IS NULL OR p_auth_user_id IS NULL
    OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 2 AND 160
    OR p_phone IS NULL OR p_phone !~ '^\+91[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION 'Invalid Admin staff details' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('staff-access-management', 0));
  PERFORM private.rpc_permission(p_branch_id, 'staff', 'manage', 'admin');
  PERFORM private.rpc_permission(p_branch_id, 'staff_accounts', 'manage_access', 'admin');
  PERFORM private.rpc_permission(p_branch_id, 'permissions', 'manage_access', 'admin');
  PERFORM 1 FROM public.branches b WHERE b.id = p_branch_id AND b.is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active branch' USING ERRCODE = '22023'; END IF;
  SELECT * INTO target_role FROM public.roles r
    WHERE r.id = p_role_id AND r.status = 'active' AND NOT r.is_system_protected FOR SHARE;
  IF NOT FOUND OR target_role.code = 'rider' THEN
    RAISE EXCEPTION 'Choose an active, non-protected Admin role' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.role_permissions g WHERE g.role_id = target_role.id AND g.workspace = 'admin')
    OR EXISTS (SELECT 1 FROM public.role_permissions g WHERE g.role_id = target_role.id AND g.workspace <> 'admin') THEN
    RAISE EXCEPTION 'Admin-only role required' USING ERRCODE = '42501';
  END IF;
  FOR grant_row IN SELECT g.workspace, g.module, g.action FROM public.role_permissions g
    WHERE g.role_id = target_role.id ORDER BY g.module, g.action FOR SHARE OF g LOOP
    PERFORM private.rpc_permission(p_branch_id, grant_row.module, grant_row.action, grant_row.workspace);
  END LOOP;
  SELECT * INTO target_auth FROM auth.users u WHERE u.id = p_auth_user_id FOR SHARE;
  IF NOT FOUND OR target_auth.deleted_at IS NOT NULL OR target_auth.email_confirmed_at IS NULL
    OR coalesce(target_auth.banned_until > now(), false) OR coalesce(target_auth.is_anonymous, false)
    OR target_auth.raw_app_meta_data->>'zippy_admin_staff_provisioned_by' IS DISTINCT FROM actor_auth::text
    OR target_auth.raw_app_meta_data->>'zippy_admin_staff_branch_id' IS DISTINCT FROM p_branch_id::text
    OR target_auth.raw_app_meta_data->>'zippy_admin_staff_role_id' IS DISTINCT FROM target_role.id::text THEN
    RAISE EXCEPTION 'Provisioned Auth identity is unavailable' USING ERRCODE = '42501';
  END IF;
  target_email := lower(btrim(target_auth.email));
  IF target_email IS NULL OR EXISTS (SELECT 1 FROM public.profiles p
    WHERE p.auth_user_id = target_auth.id OR lower(p.email) = target_email
      OR p.phone_e164 = p_phone AND p.merged_into_profile_id IS NULL)
    OR EXISTS (SELECT 1 FROM public.staff_invitation_drafts d WHERE d.phone_e164 = p_phone) THEN
    RAISE EXCEPTION 'Email or mobile number is already registered' USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.profiles(auth_user_id, full_name, phone_e164, email, identity_status, status)
    VALUES(target_auth.id, btrim(p_name), p_phone, target_email, 'verified', 'active')
    RETURNING id INTO target_profile;
  INSERT INTO public.role_assignments(profile_id, branch_id, role_id, granted_by, is_active)
    VALUES(target_profile, p_branch_id, target_role.id, actor, true);
  INSERT INTO private.audit_events(actor_id, action, entity_type, entity_id, branch_id, module, reason, redacted_details)
    VALUES(actor, 'admin_staff_account_provisioned', 'profile', target_profile, p_branch_id,
      'staff_accounts', btrim(p_reason), jsonb_build_object('role_id', target_role.id));
  RETURN target_profile;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_provision_staff_identity(uuid,text,text,uuid,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_provision_staff_identity(uuid,text,text,uuid,uuid,text) TO authenticated;
NOTIFY pgrst, 'reload schema';
