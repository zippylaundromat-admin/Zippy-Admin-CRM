-- The shared schema already provides rider name, sign-in mobile and contact email.
CREATE FUNCTION public.save_partner_rider_profile(p_branch_id uuid, p_name text, p_email text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  caller_profile uuid := private.current_profile_id();
  rider_roster uuid;
  rider_name text := btrim(p_name);
  contact_email text := nullif(btrim(p_email), '');
BEGIN
  IF caller_profile IS NULL
    OR (SELECT auth.jwt()->'app_metadata'->>'zippy_rider_pin') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'An authenticated rider session is required.' USING ERRCODE = '42501';
  END IF;
  IF rider_name IS NULL OR length(rider_name) NOT BETWEEN 2 AND 160
    OR (contact_email IS NOT NULL AND (
      length(contact_email) > 254 OR contact_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    )) THEN
    RAISE EXCEPTION 'Enter a valid name and contact email.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('staff-access-management', 0));
  SELECT d.id INTO rider_roster
  FROM private.rider_pin_credentials c
  JOIN public.staff_invitation_drafts d ON d.id = c.roster_id AND d.is_active AND d.is_roster
  JOIN public.role_assignments a ON a.id = c.assignment_id AND a.profile_id = c.profile_id
    AND a.branch_id = d.branch_id AND a.role_id = d.role_id
    AND a.is_active AND a.starts_at <= now() AND (a.ends_at IS NULL OR a.ends_at > now())
  JOIN public.roles r ON r.id = a.role_id AND r.code = 'rider' AND r.status = 'active'
  JOIN public.branches b ON b.id = a.branch_id AND b.is_active
  WHERE c.profile_id = caller_profile AND a.branch_id = p_branch_id
  FOR UPDATE OF d FOR SHARE OF a,r,b;
  IF NOT FOUND OR private.current_profile_id() IS DISTINCT FROM caller_profile THEN
    RAISE EXCEPTION 'The active rider branch could not be verified.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.profiles SET full_name = rider_name, email = contact_email
  WHERE id = caller_profile AND status = 'active' AND merged_into_profile_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The rider profile is unavailable.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.staff_invitation_drafts SET full_name = rider_name, updated_at = clock_timestamp()
  WHERE id = rider_roster;
  RETURN jsonb_build_object('full_name', rider_name, 'email', contact_email);
END;
$$;

REVOKE ALL ON FUNCTION public.save_partner_rider_profile(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_partner_rider_profile(uuid,text,text) TO authenticated;

-- PIN riders use the branch-checked RPC for profile writes. All existing
-- read policies and other account types retain their current policies.
CREATE POLICY profiles_pin_rider_update_via_rpc
  ON public.profiles AS RESTRICTIVE FOR UPDATE TO authenticated
  USING ((SELECT auth.jwt()->'app_metadata'->>'zippy_rider_pin') IS DISTINCT FROM 'true')
  WITH CHECK ((SELECT auth.jwt()->'app_metadata'->>'zippy_rider_pin') IS DISTINCT FROM 'true');

NOTIFY pgrst, 'reload schema';
