-- Reject Rider identities after OTP verification, before linking or creating a Customer profile.
-- Use the existing live role assignment table for staff identity checks.
-- Link a verified Supabase phone identity to its existing customer record.
-- Never merge ambiguous records or take over a profile linked to another Auth user.
CREATE OR REPLACE FUNCTION public.customer_complete_phone_otp() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_phone text;
  v_confirmed timestamptz;
  v_profile public.profiles%ROWTYPE;
  v_count integer;
BEGIN
  IF v_auth IS NULL OR coalesce((auth.jwt()->>'is_anonymous')::boolean, false) THEN
    RAISE EXCEPTION 'authenticated_customer_required' USING ERRCODE = '42501';
  END IF;
  SELECT '+' || ltrim(u.phone, '+'), u.phone_confirmed_at
    INTO v_phone, v_confirmed
    FROM auth.users u
   WHERE u.id = v_auth AND u.deleted_at IS NULL
     AND (u.banned_until IS NULL OR u.banned_until <= now());
  IF v_confirmed IS NULL OR v_phone !~ '^\+[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'verified_phone_required' USING ERRCODE = '42501';
  END IF;
  IF auth.jwt()->>'session_id' !~ '^[0-9a-fA-F-]{36}$' OR NOT EXISTS (
    SELECT 1 FROM auth.sessions s WHERE s.id = (auth.jwt()->>'session_id')::uuid
      AND s.user_id = v_auth AND (s.not_after IS NULL OR s.not_after > now())
  ) THEN
    RAISE EXCEPTION 'active_auth_session_required' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('customer-otp:' || v_phone, 0));
  IF EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.role_assignments a ON a.profile_id = p.id
    JOIN public.roles r ON r.id = a.role_id
    WHERE (p.phone_e164 = v_phone OR p.auth_user_id = v_auth) AND r.code = 'rider'
  ) THEN
    RAISE EXCEPTION 'rider_customer_login_denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE auth_user_id = v_auth FOR UPDATE;
  IF FOUND AND (v_profile.phone_e164 IS DISTINCT FROM v_phone OR v_profile.status <> 'active'
      OR v_profile.merged_into_profile_id IS NOT NULL OR EXISTS (
        SELECT 1 FROM public.role_assignments m WHERE m.profile_id = v_profile.id
      )) THEN
    RAISE EXCEPTION 'customer_identity_conflict' USING ERRCODE = '42501';
  END IF;
  SELECT count(*) INTO v_count FROM public.profiles
    WHERE phone_e164 = v_phone AND status = 'active' AND merged_into_profile_id IS NULL;
  IF v_count > 1 THEN
    RAISE EXCEPTION 'customer_identity_review_required' USING ERRCODE = '23514';
  END IF;
  IF v_profile.id IS NULL THEN
    SELECT * INTO v_profile FROM public.profiles
     WHERE phone_e164 = v_phone AND status = 'active' AND merged_into_profile_id IS NULL FOR UPDATE;
    IF FOUND THEN
      IF v_profile.auth_user_id IS NOT NULL OR EXISTS (
        SELECT 1 FROM public.role_assignments m WHERE m.profile_id = v_profile.id
      ) THEN
        RAISE EXCEPTION 'customer_identity_conflict' USING ERRCODE = '42501';
      END IF;
      UPDATE public.profiles SET auth_user_id = v_auth, phone_verified_at = v_confirmed,
          identity_status = 'verified' WHERE id = v_profile.id;
      RETURN v_profile.id;
    END IF;
    INSERT INTO public.profiles(auth_user_id, full_name, phone_e164, phone_verified_at, identity_status)
      VALUES (v_auth, 'Customer', v_phone, v_confirmed, 'verified') RETURNING id INTO v_profile.id;
    RETURN v_profile.id;
  END IF;
  UPDATE public.profiles SET phone_verified_at = v_confirmed, identity_status = 'verified'
    WHERE id = v_profile.id AND (phone_verified_at IS DISTINCT FROM v_confirmed OR identity_status <> 'verified');
  RETURN v_profile.id;
END $$;

REVOKE ALL ON FUNCTION public.customer_complete_phone_otp() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_complete_phone_otp() TO authenticated;
