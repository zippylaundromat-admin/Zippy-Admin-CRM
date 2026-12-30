CREATE OR REPLACE FUNCTION public.crm_staff_directory()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE actor uuid := private.current_profile_id();
BEGIN
  PERFORM private.rpc_require(actor IS NOT NULL, 'active_profile_required', '42501');
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', a.profile_id,
      'name', p.full_name,
      'phone', coalesce(p.phone_e164, ''),
      'email', coalesce(p.email, ''),
      'branch_id', a.branch_id,
      'branch_name', b.name,
      'role', r.name,
      'role_code', r.code,
      'active', a.is_active AND a.starts_at <= now() AND (a.ends_at IS NULL OR a.ends_at > now()) AND p.status = 'active' AND p.merged_into_profile_id IS NULL AND r.status = 'active',
      'rider_availability', t.rider_availability,
      'rider_capacity', coalesce(t.rider_capacity, 0)
    ) ORDER BY p.full_name, a.branch_id, r.name)
    FROM public.role_assignments a
    JOIN public.roles r ON r.id = a.role_id
    JOIN public.profiles p ON p.id = a.profile_id AND p.merged_into_profile_id IS NULL
    JOIN public.branches b ON b.id = a.branch_id
    LEFT JOIN public.staff_terms t ON t.staff_id = a.profile_id AND t.branch_id = a.branch_id
      AND t.employment_status = 'active'
      AND t.effective_from <= now()
      AND (t.effective_until IS NULL OR t.effective_until > now())
    WHERE private.has_permission(a.branch_id, 'staff', 'view', 'crm')
  ), '[]'::jsonb);
END
$function$;
REVOKE ALL ON FUNCTION public.crm_staff_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_staff_directory() TO authenticated;

DO $staff_terms_policy$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
     WHERE schemaname = 'public' AND tablename = 'staff_terms'
       AND policyname = 'staff_terms_crm_staff_view_authorized'
  ) THEN
    CREATE POLICY staff_terms_crm_staff_view_authorized
      ON public.staff_terms FOR SELECT TO authenticated
      USING (private.has_permission(branch_id, 'staff', 'view', 'crm'));
  END IF;
END
$staff_terms_policy$;

GRANT SELECT (id, staff_id, branch_id, employment_status, rider_capacity,
  rider_availability, effective_from, effective_until)
  ON public.staff_terms TO authenticated;

DO $realtime$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['role_assignments','staff_terms','attendance_records','leave_requests','company_holidays'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = target
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', target);
    END IF;
  END LOOP;
END
$realtime$;
NOTIFY pgrst, 'reload schema';
