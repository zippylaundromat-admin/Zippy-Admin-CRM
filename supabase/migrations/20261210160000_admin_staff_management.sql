-- Staff roster status is independent of sign-in access for phone-only staff.
-- Reuse the invitation registry so drafts and roster records share the mobile constraint.
ALTER TABLE public.staff_invitation_drafts
  ADD COLUMN is_roster boolean NOT NULL DEFAULT false,
  ADD COLUMN is_active boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT staff_registry_active_roster CHECK (is_roster OR NOT is_active);

CREATE TRIGGER audit_staff_registry_change
  AFTER INSERT OR UPDATE OR DELETE ON public.staff_invitation_drafts
  FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

-- Preserve the existing draft API for older callers while keeping roster edits
-- on the management endpoint.
ALTER FUNCTION public.save_admin_staff_invitation(uuid, text, text, uuid, uuid, text, timestamptz)
  SET SCHEMA private;
REVOKE ALL ON FUNCTION private.save_admin_staff_invitation(uuid, text, text, uuid, uuid, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.save_admin_staff_invitation(
  p_id uuid, p_name text, p_phone text, p_branch_id uuid, p_role_id uuid,
  p_email text, p_expected_updated_at timestamptz
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.rpc_permission(p_branch_id, 'staff', 'manage', 'admin');
  IF p_id IS NOT NULL THEN
    PERFORM 1 FROM public.staff_invitation_drafts d
      WHERE d.id = p_id AND NOT d.is_roster
        AND private.has_permission(d.branch_id, 'staff', 'manage', 'admin')
      FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invitation draft is unavailable.' USING ERRCODE = '42501'; END IF;
  END IF;
  PERFORM private.save_admin_staff_invitation(p_id, p_name, p_phone, p_branch_id, p_role_id, p_email, p_expected_updated_at);
END;
$$;
REVOKE ALL ON FUNCTION public.save_admin_staff_invitation(uuid, text, text, uuid, uuid, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_admin_staff_invitation(uuid, text, text, uuid, uuid, text, timestamptz) TO authenticated;

CREATE FUNCTION public.admin_staff_management_directory() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(
    entry.payload || jsonb_build_object(
      'status', CASE WHEN registry.is_roster THEN
        CASE WHEN registry.is_active THEN 'Active' ELSE 'Inactive' END
        ELSE entry.payload->>'status' END,
      'draft', coalesce(NOT registry.is_roster, false),
      'registry', registry.id IS NOT NULL,
      'can_manage', private.has_permission((entry.payload->>'branch_id')::uuid, 'staff', 'manage', 'admin')
        AND (entry.payload->>'branch_id') IS NOT NULL AND NOT staff_role.is_system_protected
        AND (registry.id IS NOT NULL OR (profile.id IS NOT NULL
          AND profile.id IS DISTINCT FROM private.current_profile_id()
          AND profile.user_type <> 'super_admin'
          AND private.has_permission((entry.payload->>'branch_id')::uuid, 'staff_accounts', 'manage_access', 'admin'))),
      'can_delete', registry.id IS NOT NULL AND NOT registry.is_active AND NOT staff_role.is_system_protected
        AND private.has_permission(registry.branch_id, 'staff', 'manage', 'admin'),
      'updated_at', coalesce(registry.updated_at::text, entry.payload->>'updated_at')
    ) ORDER BY entry.payload->>'name', entry.payload->>'id'), '[]'::jsonb)
  FROM jsonb_array_elements(public.admin_staff_directory()) entry(payload)
  JOIN public.roles staff_role ON staff_role.id = (entry.payload->>'role_id')::uuid
  LEFT JOIN public.staff_invitation_drafts registry ON (entry.payload->>'draft')::boolean
    AND registry.id = (entry.payload->>'id')::uuid
  LEFT JOIN public.profiles profile ON profile.id = (entry.payload->>'profile_id')::uuid;
$$;

CREATE FUNCTION public.manage_admin_staff(p_request jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := private.current_profile_id();
  staff_id uuid := (p_request->>'id')::uuid;
  target_branch uuid := (p_request->>'branch_id')::uuid;
  requested_role uuid := (p_request->>'role_id')::uuid;
  operation text := p_request->>'action';
  version timestamptz := (p_request->>'updated_at')::timestamptz;
  staff_name text := btrim(p_request->>'name');
  mobile text := p_request->>'phone';
  work_email text := nullif(lower(btrim(p_request->>'email')), '');
  registry public.staff_invitation_drafts%ROWTYPE;
  assignment public.role_assignments%ROWTYPE;
  person public.profiles%ROWTYPE;
  staff_role public.roles%ROWTYPE;
  grant_row record;
BEGIN
  IF actor IS NULL OR operation IS NULL OR operation NOT IN ('add','edit','activate','deactivate','delete') THEN
    RAISE EXCEPTION 'Invalid staff operation.' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('staff-access-management', 0));

  IF operation <> 'add' THEN
    IF staff_id IS NULL THEN RAISE EXCEPTION 'Staff record is unavailable.' USING ERRCODE = '42501'; END IF;
    SELECT * INTO registry FROM public.staff_invitation_drafts AS d WHERE d.id = staff_id FOR UPDATE;
    IF NOT FOUND THEN
      SELECT * INTO assignment FROM public.role_assignments AS a WHERE a.id = staff_id FOR UPDATE;
      IF NOT FOUND OR assignment.branch_id IS NULL THEN
        RAISE EXCEPTION 'Staff record is unavailable or protected.' USING ERRCODE = '42501';
      END IF;
      PERFORM private.rpc_permission(assignment.branch_id, 'staff', 'manage', 'admin');
      PERFORM private.rpc_permission(assignment.branch_id, 'staff_accounts', 'manage_access', 'admin');
      SELECT * INTO person FROM public.profiles AS p WHERE p.id = assignment.profile_id FOR UPDATE;
      SELECT * INTO staff_role FROM public.roles AS r WHERE r.id = assignment.role_id FOR SHARE;
      IF person.id = actor OR person.user_type = 'super_admin' OR staff_role.is_system_protected
        OR person.status = 'anonymized' OR person.merged_into_profile_id IS NOT NULL
        OR EXISTS (
          SELECT 1 FROM public.role_assignments a JOIN public.roles r ON r.id = a.role_id
          WHERE a.profile_id = person.id AND r.is_system_protected
        ) THEN
        RAISE EXCEPTION 'This staff account is protected.' USING ERRCODE = '42501';
      END IF;
      IF assignment.updated_at IS DISTINCT FROM version THEN
        RAISE EXCEPTION 'The staff record changed. Refresh and try again.' USING ERRCODE = '40001';
      END IF;
      IF operation = 'delete' THEN
        RAISE EXCEPTION 'Assigned accounts must be retained. Deactivate this assignment instead.' USING ERRCODE = '23514';
      ELSIF operation = 'edit' THEN
        IF staff_name IS NULL OR length(staff_name) NOT BETWEEN 2 AND 160 THEN
          RAISE EXCEPTION 'Enter a valid name.' USING ERRCODE = '22023';
        END IF;
        IF EXISTS (SELECT 1 FROM public.role_assignments a WHERE a.profile_id = person.id
          AND (a.branch_id IS NULL OR NOT private.has_permission(a.branch_id, 'staff', 'manage', 'admin')
            OR NOT private.has_permission(a.branch_id, 'staff_accounts', 'manage_access', 'admin')))
          OR EXISTS (SELECT 1 FROM public.customer_branches c WHERE c.customer_id = person.id) THEN
          RAISE EXCEPTION 'This shared profile must be edited through its account workflow.' USING ERRCODE = '42501';
        END IF;
        UPDATE public.profiles SET full_name = staff_name WHERE id = person.id;
        UPDATE public.role_assignments SET updated_at = clock_timestamp() WHERE profile_id = person.id;
        RETURN;
      END IF;

      -- Match the existing role grant flow, including delegation checks and verified identity.
      FOR grant_row IN SELECT * FROM public.role_permissions g WHERE g.role_id = staff_role.id ORDER BY g.id FOR SHARE LOOP
        PERFORM private.rpc_permission(assignment.branch_id, grant_row.module, grant_row.action, grant_row.workspace);
      END LOOP;
      IF operation = 'activate' THEN
        IF NOT EXISTS (SELECT 1 FROM public.branches b WHERE b.id = assignment.branch_id AND b.is_active)
          OR staff_role.status <> 'active' OR person.status <> 'active' OR person.identity_status <> 'verified'
          OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = person.auth_user_id AND u.deleted_at IS NULL
            AND NOT coalesce(u.is_anonymous, false) AND (u.banned_until IS NULL OR u.banned_until <= now())
            AND (u.email_confirmed_at IS NOT NULL OR u.phone_confirmed_at IS NOT NULL)) THEN
          RAISE EXCEPTION 'Activation requires an active branch, role and verified staff account.' USING ERRCODE = '42501';
        END IF;
        UPDATE public.role_assignments SET is_active = true, starts_at = now(), ends_at = NULL, granted_by = actor
          WHERE id = assignment.id;
      ELSE
        IF EXISTS (SELECT 1 FROM public.order_fulfillments f
          WHERE f.assigned_staff_id = person.id AND f.branch_id = assignment.branch_id
            AND f.status IN ('pending','accepted','on_the_way','arrived','customer_handover')) THEN
          RAISE EXCEPTION 'Resolve this staff member’s active delivery assignments before deactivating.' USING ERRCODE = '23514';
        END IF;
        UPDATE public.role_assignments SET is_active = false WHERE id = assignment.id;
      END IF;
      RETURN;
    END IF;
    PERFORM private.rpc_permission(registry.branch_id, 'staff', 'manage', 'admin');
    SELECT * INTO staff_role FROM public.roles AS r WHERE r.id = registry.role_id FOR SHARE;
    IF staff_role.is_system_protected THEN RAISE EXCEPTION 'This staff role is protected.' USING ERRCODE = '42501'; END IF;
    IF registry.updated_at IS DISTINCT FROM version THEN
      RAISE EXCEPTION 'The staff record changed. Refresh and try again.' USING ERRCODE = '40001';
    END IF;
    IF operation = 'delete' THEN
      IF registry.is_active THEN
        RAISE EXCEPTION 'Deactivate this roster record before deleting it.' USING ERRCODE = '23514';
      END IF;
      DELETE FROM public.staff_invitation_drafts d WHERE d.id = registry.id;
      RETURN;
    ELSIF operation IN ('activate','deactivate') THEN
      IF operation = 'activate' AND (staff_role.status <> 'active'
        OR NOT EXISTS (SELECT 1 FROM public.branches b WHERE b.id = registry.branch_id AND b.is_active)) THEN
        RAISE EXCEPTION 'Activation requires an active branch and role.' USING ERRCODE = '22023';
      END IF;
      UPDATE public.staff_invitation_drafts d SET is_roster = true,
        is_active = operation = 'activate', updated_at = clock_timestamp() WHERE d.id = registry.id;
      RETURN;
    END IF;
  END IF;

  PERFORM private.rpc_permission(target_branch, 'staff', 'manage', 'admin');
  PERFORM 1 FROM public.branches b WHERE b.id = target_branch AND b.is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active branch.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO staff_role FROM public.roles r WHERE r.id = requested_role AND r.status = 'active' FOR SHARE;
  IF NOT FOUND OR staff_role.is_system_protected THEN
    RAISE EXCEPTION 'Choose an active, non-protected staff role.' USING ERRCODE = '22023';
  END IF;
  IF staff_name IS NULL OR length(staff_name) NOT BETWEEN 2 AND 160 OR mobile IS NULL OR mobile !~ '^\+91[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION 'Enter a valid name and Indian mobile number.' USING ERRCODE = '22023';
  END IF;
  IF staff_role.code = 'rider' THEN
    work_email := NULL;
  ELSIF work_email IS NULL OR length(work_email) > 254 OR work_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Enter a valid work email.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.phone_e164 = mobile AND p.merged_into_profile_id IS NULL) THEN
    RAISE EXCEPTION 'This mobile number is already registered.' USING ERRCODE = '23505';
  END IF;
  IF operation = 'add' THEN
    INSERT INTO public.staff_invitation_drafts (full_name, phone_e164, email, branch_id, role_id, created_by, is_roster, is_active)
      VALUES (staff_name, mobile, work_email, target_branch, requested_role, actor, true, true);
  ELSE
    UPDATE public.staff_invitation_drafts d SET full_name = staff_name, phone_e164 = mobile,
      email = work_email, branch_id = target_branch,
      role_id = requested_role, updated_at = clock_timestamp() WHERE d.id = registry.id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_staff_management_directory(), public.manage_admin_staff(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_staff_management_directory(), public.manage_admin_staff(jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
