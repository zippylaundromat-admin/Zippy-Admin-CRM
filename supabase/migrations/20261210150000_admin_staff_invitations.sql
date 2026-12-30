-- A preview is a draft only. It grants no role assignment and sends no message.
INSERT INTO public.roles (code, name, description)
VALUES ('rider', 'Rider', 'Rider role for staff invitation drafts.')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE public.staff_invitation_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 2 AND 160),
  phone_e164 text NOT NULL UNIQUE CHECK (phone_e164 ~ '^\+91[6-9][0-9]{9}$'),
  email text CHECK (email IS NULL OR length(email) <= 254),
  branch_id uuid NOT NULL REFERENCES public.branches(id),
  role_id uuid NOT NULL REFERENCES public.roles(id),
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.staff_invitation_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_invitation_drafts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.staff_invitation_drafts TO authenticated;
CREATE POLICY staff_invitation_drafts_read ON public.staff_invitation_drafts
  FOR SELECT TO authenticated
  USING (private.has_permission(branch_id, 'staff', 'view', 'admin'));

CREATE FUNCTION public.admin_staff_directory() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(staff) ORDER BY staff.name, staff.id), '[]'::jsonb)
  FROM (
    SELECT a.id, a.profile_id, p.full_name AS name, p.phone_e164 AS phone, p.email, a.branch_id,
      r.id AS role_id, r.name AS role, r.code AS role_code, false AS draft,
      CASE WHEN a.is_active AND a.starts_at <= now() AND (a.ends_at IS NULL OR a.ends_at > now())
        AND p.status = 'active' AND r.status = 'active' THEN 'Active' ELSE 'Inactive' END AS status,
      t.base_salary_paise / 100.0 AS salary, t.joined_on, a.updated_at
    FROM public.role_assignments a
    JOIN public.profiles p ON p.id = a.profile_id AND p.merged_into_profile_id IS NULL
    JOIN public.roles r ON r.id = a.role_id
    LEFT JOIN LATERAL (
      SELECT terms.base_salary_paise, terms.joined_on
      FROM public.staff_terms terms
      WHERE terms.staff_id = a.profile_id AND terms.branch_id = a.branch_id
        AND private.has_permission(a.branch_id, 'payroll', 'view', 'admin')
        AND terms.effective_from <= now() AND (terms.effective_until IS NULL OR terms.effective_until > now())
      LIMIT 1
    ) t ON true
    WHERE private.has_permission(a.branch_id, 'staff', 'view', 'admin')
    UNION ALL
    SELECT d.id, NULL::uuid, d.full_name, d.phone_e164, d.email, d.branch_id, r.id, r.name, r.code,
      true, 'Invitation draft', NULL, NULL, d.updated_at
    FROM public.staff_invitation_drafts d
    JOIN public.roles r ON r.id = d.role_id
  ) staff;
$$;

CREATE FUNCTION public.save_admin_staff_invitation(
  p_id uuid, p_name text, p_phone text, p_branch_id uuid, p_role_id uuid,
  p_email text, p_expected_updated_at timestamptz
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := private.current_profile_id();
  old_draft public.staff_invitation_drafts%ROWTYPE;
  role_code text;
  normalized_email text := nullif(lower(btrim(p_email)), '');
BEGIN
  IF actor IS NULL OR NOT private.has_permission(p_branch_id, 'staff', 'manage', 'admin') THEN
    RAISE EXCEPTION 'Staff management permission is required for this branch.' USING ERRCODE = '42501';
  END IF;
  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 2 AND 160
    OR p_phone IS NULL OR p_phone !~ '^\+91[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION 'Enter a valid name and Indian mobile number.' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.branches WHERE id = p_branch_id AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active branch.' USING ERRCODE = '22023'; END IF;
  SELECT code INTO role_code FROM public.roles
    WHERE id = p_role_id AND status = 'active' AND NOT is_system_protected FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active staff role.' USING ERRCODE = '22023'; END IF;
  IF role_code = 'rider' THEN
    normalized_email := NULL;
  ELSIF normalized_email IS NULL OR length(normalized_email) > 254
    OR normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Enter a valid work email.' USING ERRCODE = '22023';
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT * INTO old_draft FROM public.staff_invitation_drafts WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR NOT private.has_permission(old_draft.branch_id, 'staff', 'manage', 'admin') THEN
      RAISE EXCEPTION 'Invitation draft is unavailable.' USING ERRCODE = '42501';
    END IF;
    IF old_draft.updated_at IS DISTINCT FROM p_expected_updated_at THEN
      RAISE EXCEPTION 'Invitation draft changed. Reopen it and try again.' USING ERRCODE = '40001';
    END IF;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.profiles WHERE phone_e164 = p_phone AND merged_into_profile_id IS NULL
  ) THEN
    RAISE EXCEPTION 'This mobile number is already registered.' USING ERRCODE = '23505';
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.staff_invitation_drafts (full_name, phone_e164, email, branch_id, role_id, created_by)
    VALUES (btrim(p_name), p_phone, normalized_email, p_branch_id, p_role_id, actor);
  ELSE
    UPDATE public.staff_invitation_drafts
    SET full_name = btrim(p_name), phone_e164 = p_phone, email = normalized_email,
        branch_id = p_branch_id, role_id = p_role_id, updated_at = clock_timestamp()
    WHERE id = p_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_staff_directory() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_admin_staff_invitation(uuid, text, text, uuid, uuid, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_staff_directory() TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_admin_staff_invitation(uuid, text, text, uuid, uuid, text, timestamptz) TO authenticated;
NOTIFY pgrst, 'reload schema';
