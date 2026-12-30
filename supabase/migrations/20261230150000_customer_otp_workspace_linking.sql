-- Preserve one live identity per normalized phone across staff and customers.
-- Existing production data was checked for duplicate phone groups before deployment.
CREATE UNIQUE INDEX IF NOT EXISTS profiles_live_normalized_phone_unique
  ON public.profiles ((regexp_replace(phone_e164, '[^0-9]', '', 'g')))
  WHERE phone_e164 IS NOT NULL AND status <> 'anonymized' AND merged_into_profile_id IS NULL;

-- Admin customer profile maintenance. CRM grants and table RLS stay unchanged.
CREATE OR REPLACE FUNCTION public.admin_save_customer(p_input jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_actor uuid;
  v_customer public.profiles%ROWTYPE;
  v_branch public.branches%ROWTYPE;
  v_id uuid;
  v_address jsonb;
  v_address_id uuid;
  v_name text := btrim(p_input->>'name');
  v_digits text := regexp_replace(coalesce(p_input->>'phone', ''), '[^0-9]', '', 'g');
  v_phone text;
  v_matches integer;
  v_email text := lower(btrim(p_input->>'email'));
  v_segment text := lower(p_input->>'segment');
  v_status text := lower(p_input->>'status');
  v_notes text := btrim(coalesce(p_input->>'notes', ''));
BEGIN
  v_phone := CASE WHEN length(v_digits) = 12 AND left(v_digits, 2) = '91'
    THEN '+' || v_digits ELSE '+91' || v_digits END;
  IF NOT coalesce((public.admin_session()->>'allowed')::boolean, false) THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;
  v_actor := private.current_profile_id();
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 2 AND 80
     OR v_phone IS NULL OR v_phone !~ '^\+91[6-9][0-9]{9}$'
     OR v_email IS NULL OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     OR length(v_email) > 254 OR v_segment NOT IN ('regular','vip','corporate')
     OR v_status NOT IN ('active','inactive') OR length(v_notes) > 1000 THEN
    RAISE EXCEPTION 'Invalid customer details' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_branch FROM public.branches WHERE id = (p_input->>'branch_id')::uuid FOR SHARE;
  IF NOT FOUND OR (p_input->>'id' IS NULL AND NOT v_branch.is_active) THEN
    RAISE EXCEPTION 'Active branch required' USING ERRCODE = '22023';
  END IF;
  v_address := p_input->'address';
  IF (p_input->>'id' IS NULL OR coalesce((p_input->>'address_changed')::boolean, false)) AND (jsonb_typeof(v_address) <> 'object'
     OR length(btrim(coalesce(v_address->>'street',''))) < 8
     OR length(btrim(coalesce(v_address->>'locality',''))) < 2
     OR length(btrim(coalesce(v_address->>'city',''))) < 2
     OR length(btrim(coalesce(v_address->>'state',''))) < 2
     OR coalesce(v_address->>'pincode','') !~ '^[0-9]{6}$') THEN
    RAISE EXCEPTION 'Complete address and 6-digit PIN required' USING ERRCODE = '22023';
  END IF;
  IF p_input->>'id' IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('customer-otp:' || v_phone, 0));
    SELECT count(*) INTO v_matches FROM public.profiles p
      WHERE regexp_replace(p.phone_e164, '[^0-9]', '', 'g') = regexp_replace(v_phone, '[^0-9]', '', 'g')
        AND p.status <> 'anonymized' AND p.merged_into_profile_id IS NULL;
    IF v_matches > 1 THEN RAISE EXCEPTION 'Customer identity needs review' USING ERRCODE = '23514'; END IF;
    IF v_matches = 1 THEN
      SELECT * INTO v_customer FROM public.profiles p
        WHERE regexp_replace(p.phone_e164, '[^0-9]', '', 'g') = regexp_replace(v_phone, '[^0-9]', '', 'g')
          AND p.status <> 'anonymized' AND p.merged_into_profile_id IS NULL FOR UPDATE;
      v_id := v_customer.id;
      IF v_customer.user_type <> 'customer' OR v_customer.status <> 'active' THEN
        RAISE EXCEPTION 'This mobile belongs to an unavailable account' USING ERRCODE = '42501';
      END IF;
      IF EXISTS (SELECT 1 FROM public.customer_branches WHERE customer_id = v_id AND branch_id = v_branch.id) THEN
        RAISE EXCEPTION 'Customer already exists at this branch' USING ERRCODE = '23505';
      END IF;
      -- Preserve the verified identity and existing details; fill only placeholders.
      UPDATE public.profiles SET
        full_name = CASE WHEN full_name = 'Customer' THEN v_name ELSE full_name END,
        email = coalesce(email, v_email)
        WHERE id = v_id AND (full_name = 'Customer' OR email IS NULL);
    ELSE
      INSERT INTO public.profiles(full_name, phone_e164, email, status)
        VALUES (v_name, v_phone, v_email, v_status) RETURNING id INTO v_id;
    END IF;
    INSERT INTO public.customer_branches(customer_id, branch_id, segment, status, joined_on, internal_notes, created_by)
      VALUES (v_id, v_branch.id, v_segment, v_status, (now() AT TIME ZONE v_branch.timezone)::date, v_notes, v_actor);
  ELSE
    v_id := (p_input->>'id')::uuid;
    SELECT * INTO v_customer FROM public.profiles WHERE id = v_id AND user_type = 'customer'
      AND status <> 'anonymized' AND merged_into_profile_id IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Customer unavailable' USING ERRCODE = '42501'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.customer_branches WHERE customer_id = v_id AND branch_id = v_branch.id) THEN
      IF EXISTS (SELECT 1 FROM public.customer_branches WHERE customer_id = v_id) OR NOT v_branch.is_active THEN
        RAISE EXCEPTION 'Customer relationship unavailable' USING ERRCODE = '42501';
      END IF;
      INSERT INTO public.customer_branches(customer_id, branch_id, segment, status, joined_on, internal_notes, created_by)
        VALUES (v_id, v_branch.id, v_segment, v_status, (now() AT TIME ZONE v_branch.timezone)::date, v_notes, v_actor);
    END IF;
    IF v_customer.auth_user_id IS NOT NULL AND (v_customer.email IS DISTINCT FROM v_email OR v_customer.phone_e164 IS DISTINCT FROM v_phone) THEN
      RAISE EXCEPTION 'Sign-in contact cannot be changed from Admin Customers' USING ERRCODE = '42501';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('customer-otp:' || v_phone, 0));
    IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id <> v_id AND p.status <> 'anonymized'
               AND p.merged_into_profile_id IS NULL
               AND regexp_replace(p.phone_e164, '[^0-9]', '', 'g') = regexp_replace(v_phone, '[^0-9]', '', 'g')) THEN
      RAISE EXCEPTION 'Another profile already uses this mobile number' USING ERRCODE = '23505';
    END IF;
    UPDATE public.profiles SET full_name = v_name, email = v_email, phone_e164 = v_phone, status = v_status WHERE id = v_id;
    UPDATE public.customer_branches SET segment = v_segment, status = v_status, internal_notes = v_notes
      WHERE customer_id = v_id AND branch_id = v_branch.id;
  END IF;
  v_address_id := nullif(v_address->>'id', '')::uuid;
  IF p_input->>'id' IS NOT NULL AND NOT coalesce((p_input->>'address_changed')::boolean, false) THEN
    RETURN v_id;
  ELSIF v_address_id IS NOT NULL THEN
    UPDATE public.customer_addresses SET address_line = btrim(v_address->>'street'), building = '', street = '',
      locality = btrim(v_address->>'locality'), city = btrim(v_address->>'city'), state = btrim(v_address->>'state'),
      postal_code = v_address->>'pincode', recipient_name = v_name, phone_e164 = v_phone, updated_by = v_actor
      WHERE id = v_address_id AND customer_id = v_id AND archived_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Customer address unavailable' USING ERRCODE = '42501'; END IF;
  ELSE
    INSERT INTO public.customer_addresses(customer_id, label, recipient_name, phone_e164, address_line,
      locality, city, state, postal_code, country_code, is_default, created_by, updated_by)
      VALUES (v_id, 'Home', v_name, v_phone, btrim(v_address->>'street'), btrim(v_address->>'locality'),
        btrim(v_address->>'city'), btrim(v_address->>'state'), v_address->>'pincode', 'IN',
        NOT EXISTS (SELECT 1 FROM public.customer_addresses WHERE customer_id = v_id AND is_default AND archived_at IS NULL), v_actor, v_actor);
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.admin_save_customer(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_customer(jsonb) TO authenticated;


-- Staff may attach only a verified, branchless OTP customer to an authorized
-- CRM branch. Admin may also attach an existing customer from another branch.
CREATE FUNCTION public.workspace_link_verified_customer(p_branch uuid, p_phone text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_phone text := '+' || regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_profile public.profiles%ROWTYPE;
  v_branch public.branches%ROWTYPE;
  v_actor uuid;
  v_admin boolean;
BEGIN
  IF v_phone !~ '^\+91[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION 'Invalid mobile number' USING ERRCODE = '22023';
  END IF;
  v_actor := private.current_profile_id();
  v_admin := coalesce((public.admin_session()->>'allowed')::boolean, false);
  IF v_actor IS NULL OR (v_admin AND NOT private.has_permission(p_branch, 'customers', 'manage', 'admin'))
      OR (NOT v_admin AND NOT private.has_permission(p_branch, 'customers', 'manage', 'crm')) THEN
    RAISE EXCEPTION 'Customer management access denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_branch FROM public.branches WHERE id = p_branch AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active branch required' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('customer-otp:' || v_phone, 0));
  SELECT * INTO v_profile FROM public.profiles
    WHERE regexp_replace(phone_e164, '[^0-9]', '', 'g') = regexp_replace(v_phone, '[^0-9]', '', 'g')
      AND status <> 'anonymized' AND merged_into_profile_id IS NULL FOR UPDATE;
  IF NOT FOUND OR v_profile.user_type <> 'customer' OR v_profile.status <> 'active'
      OR v_profile.identity_status <> 'verified'
      OR v_profile.auth_user_id IS NULL OR v_profile.phone_verified_at IS NULL THEN
    RAISE EXCEPTION 'Verified customer unavailable' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.customer_branches WHERE customer_id = v_profile.id AND branch_id = p_branch) THEN
    RETURN v_profile.id;
  END IF;
  IF NOT v_admin AND EXISTS (SELECT 1 FROM public.customer_branches WHERE customer_id = v_profile.id) THEN
    RAISE EXCEPTION 'Customer is already assigned to a branch' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.customer_branches(customer_id, branch_id, joined_on, created_by)
    VALUES (v_profile.id, p_branch, (now() AT TIME ZONE v_branch.timezone)::date, v_actor);
  RETURN v_profile.id;
END $$;
REVOKE ALL ON FUNCTION public.workspace_link_verified_customer(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_link_verified_customer(uuid,text) TO authenticated;
