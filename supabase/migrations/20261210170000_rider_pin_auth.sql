CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE private.rider_pin_credentials (
  roster_id uuid PRIMARY KEY REFERENCES public.staff_invitation_drafts(id),
  profile_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id),
  assignment_id uuid NOT NULL UNIQUE REFERENCES public.role_assignments(id),
  pin_hash text NOT NULL,
  version uuid NOT NULL DEFAULT gen_random_uuid()
);
CREATE TABLE private.rider_pin_limits (
  bucket text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL
);
CREATE INDEX rider_pin_limits_expiry ON private.rider_pin_limits(expires_at);
ALTER TABLE private.rider_pin_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.rider_pin_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.rider_pin_credentials, private.rider_pin_limits FROM PUBLIC, anon, authenticated, service_role;

-- Rider Auth identities use a server-only login password. Self-service password,
-- email and phone changes must not create an alternate login path.
CREATE FUNCTION private.protect_rider_auth_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_TABLE_NAME = 'users' THEN
    IF OLD.raw_app_meta_data->>'zippy_rider_pin' = 'true' AND (
      NEW.encrypted_password IS DISTINCT FROM OLD.encrypted_password
      OR NEW.email IS DISTINCT FROM OLD.email OR NEW.phone IS DISTINCT FROM OLD.phone
      OR NEW.raw_app_meta_data->>'zippy_rider_pin' IS DISTINCT FROM 'true'
    ) THEN
      RAISE EXCEPTION 'Rider credentials can only be changed by the Rider PIN workflow.' USING ERRCODE = '42501';
    END IF;
  ELSIF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = NEW.user_id AND u.raw_app_meta_data->>'zippy_rider_pin' = 'true')
    AND (NEW.provider <> 'email' OR TG_OP = 'INSERT' AND EXISTS (
      SELECT 1 FROM auth.identities i WHERE i.user_id = NEW.user_id
    )) THEN
    RAISE EXCEPTION 'Rider accounts cannot link additional sign-in identities.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.protect_rider_auth_identity() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER protect_rider_auth_user BEFORE UPDATE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION private.protect_rider_auth_identity();
CREATE TRIGGER protect_rider_auth_link BEFORE INSERT OR UPDATE ON auth.identities
  FOR EACH ROW EXECUTE FUNCTION private.protect_rider_auth_identity();

-- Preserve every existing profile lookup condition and require a current
-- session only for identities provisioned by this feature.
CREATE OR REPLACE FUNCTION private.current_profile_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id FROM public.profiles p WHERE p.auth_user_id = (SELECT auth.uid())
    AND p.status = 'active' AND p.merged_into_profile_id IS NULL
    AND (
      NOT EXISTS (SELECT 1 FROM private.rider_pin_credentials c WHERE c.profile_id = p.id)
      OR EXISTS (SELECT 1 FROM auth.sessions s
        WHERE s.user_id = p.auth_user_id AND s.id::text = (SELECT auth.jwt()->>'session_id'))
    )
$$;

-- The input is an Edge-only HMAC of the PIN. The database stores only bcrypt hashes.
CREATE FUNCTION public.admin_rider_pin_save(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor_auth uuid := (p_request->>'actor')::uuid;
  roster_id uuid := (p_request->>'id')::uuid;
  target_branch uuid := (p_request->>'branch_id')::uuid;
  candidate uuid := (p_request->>'auth_user_id')::uuid;
  rider_name text := btrim(p_request->>'name');
  mobile text := p_request->>'phone';
  proof text := p_request->>'proof';
  row_data public.staff_invitation_drafts%ROWTYPE;
  credential private.rider_pin_credentials%ROWTYPE;
  rider_role public.roles%ROWTYPE;
  profile uuid;
  assignment uuid;
  grant_row record;
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', actor_auth, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', actor_auth::text, true);
  IF (public.admin_session()->>'allowed')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('staff-access-management', 0));
  PERFORM private.rpc_permission(target_branch, 'staff', 'manage', 'admin');
  PERFORM 1 FROM public.branches b WHERE b.id = target_branch AND b.is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active branch.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO rider_role FROM public.roles r WHERE r.code = 'rider' AND r.status = 'active' AND NOT r.is_system_protected FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The Rider role is unavailable.' USING ERRCODE = '22023'; END IF;
  IF roster_id IS NOT NULL THEN
    SELECT * INTO row_data FROM public.staff_invitation_drafts d WHERE d.id = roster_id AND d.role_id = rider_role.id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Rider account is unavailable.' USING ERRCODE = '42501'; END IF;
    PERFORM private.rpc_permission(row_data.branch_id, 'staff', 'manage', 'admin');
    IF row_data.updated_at IS DISTINCT FROM (p_request->>'updated_at')::timestamptz THEN
      RAISE EXCEPTION 'The rider changed. Refresh and try again.' USING ERRCODE = '40001';
    END IF;
    SELECT c.* INTO credential FROM private.rider_pin_credentials c WHERE c.roster_id = row_data.id FOR UPDATE;
  END IF;
  IF rider_name IS NULL OR length(rider_name) NOT BETWEEN 2 AND 160 OR mobile IS NULL OR mobile !~ '^\+91[6-9][0-9]{9}$'
    OR (proof IS NOT NULL AND proof !~ '^[0-9a-f]{64}$') THEN
    RAISE EXCEPTION 'Enter a valid name, mobile number and PIN.' USING ERRCODE = '22023';
  END IF;
  IF roster_id IS NULL AND proof IS NULL THEN RAISE EXCEPTION 'A four-digit PIN is required.' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.phone_e164 = mobile
      AND p.merged_into_profile_id IS NULL AND p.id IS DISTINCT FROM credential.profile_id)
    OR EXISTS (SELECT 1 FROM public.staff_invitation_drafts d WHERE d.phone_e164 = mobile AND d.id IS DISTINCT FROM roster_id) THEN
    RAISE EXCEPTION 'This mobile number is already in use.' USING ERRCODE = '23505';
  END IF;
  IF credential.profile_id IS NULL AND proof IS NOT NULL THEN
    PERFORM private.rpc_permission(target_branch, 'staff_accounts', 'manage_access', 'admin');
    FOR grant_row IN SELECT * FROM public.role_permissions g WHERE g.role_id = rider_role.id ORDER BY g.id FOR SHARE LOOP
      PERFORM private.rpc_permission(target_branch, grant_row.module, grant_row.action, grant_row.workspace);
    END LOOP;
    IF candidate IS NULL THEN RETURN jsonb_build_object('needs_identity', true); END IF;
    PERFORM 1 FROM auth.users u WHERE u.id = candidate AND u.deleted_at IS NULL
      AND u.email_confirmed_at IS NOT NULL AND u.raw_app_meta_data->>'zippy_rider_pin' = 'true'
      AND u.raw_app_meta_data->>'provisioned_by' = actor_auth::text FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Rider identity is unavailable.' USING ERRCODE = '42501'; END IF;
  ELSIF candidate IS NOT NULL THEN
    RAISE EXCEPTION 'The rider changed. Refresh and try again.' USING ERRCODE = '40001';
  END IF;

  IF credential.profile_id IS NOT NULL THEN
    PERFORM private.rpc_permission(target_branch, 'staff_accounts', 'manage_access', 'admin');
    PERFORM private.rpc_permission(row_data.branch_id, 'staff_accounts', 'manage_access', 'admin');
    IF row_data.branch_id <> target_branch THEN
      RAISE EXCEPTION 'PIN-enabled riders must keep their assigned branch.' USING ERRCODE = '22023';
    END IF;
    PERFORM 1 FROM public.profiles p WHERE p.id = credential.profile_id AND p.user_type <> 'super_admin'
      AND p.merged_into_profile_id IS NULL AND p.status <> 'anonymized' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'This staff account is protected.' USING ERRCODE = '42501'; END IF;
    UPDATE public.profiles SET full_name = rider_name, phone_e164 = mobile WHERE id = credential.profile_id;
    IF proof IS NOT NULL OR row_data.phone_e164 <> mobile THEN
      UPDATE private.rider_pin_credentials c
        SET pin_hash = CASE WHEN proof IS NULL THEN c.pin_hash ELSE extensions.crypt(proof, extensions.gen_salt('bf', 12)) END,
            version = gen_random_uuid()
        WHERE c.roster_id = row_data.id;
      DELETE FROM auth.sessions s USING public.profiles p WHERE p.id = credential.profile_id AND s.user_id = p.auth_user_id;
    END IF;
  END IF;

  IF roster_id IS NULL THEN
    INSERT INTO public.staff_invitation_drafts (full_name, phone_e164, branch_id, role_id, created_by, is_roster, is_active)
      VALUES (rider_name, mobile, target_branch, rider_role.id, private.current_profile_id(), true, true)
      RETURNING id INTO roster_id;
  ELSE
    UPDATE public.staff_invitation_drafts d SET full_name = rider_name, phone_e164 = mobile,
      branch_id = target_branch, updated_at = clock_timestamp() WHERE d.id = roster_id;
  END IF;

  IF candidate IS NOT NULL THEN
    INSERT INTO public.profiles (auth_user_id, full_name, phone_e164, status)
      VALUES (candidate, rider_name, mobile, CASE WHEN roster_id = row_data.id AND row_data.is_roster AND NOT row_data.is_active
        THEN 'inactive' ELSE 'active' END) RETURNING id INTO profile;
    INSERT INTO public.role_assignments (profile_id, branch_id, role_id, granted_by, is_active)
      VALUES (profile, target_branch, rider_role.id, private.current_profile_id(),
        NOT coalesce(row_data.is_roster AND NOT row_data.is_active, false)) RETURNING id INTO assignment;
    INSERT INTO private.rider_pin_credentials (roster_id, profile_id, assignment_id, pin_hash)
      VALUES (roster_id, profile, assignment, extensions.crypt(proof, extensions.gen_salt('bf', 12)));
    UPDATE public.staff_invitation_drafts d SET is_roster = true,
      is_active = NOT coalesce(row_data.is_roster AND NOT row_data.is_active, false) WHERE d.id = roster_id;
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE FUNCTION private.take_rider_pin_attempt(p_bucket text, p_limit integer, p_window interval) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path = '' AS $$
  WITH charge AS (
    INSERT INTO private.rider_pin_limits AS r (bucket, expires_at, attempts)
    VALUES (p_bucket, statement_timestamp() + p_window, 1)
    ON CONFLICT (bucket) DO UPDATE SET
      attempts = CASE WHEN r.expires_at <= statement_timestamp() THEN 1 ELSE r.attempts + 1 END,
      expires_at = CASE WHEN r.expires_at <= statement_timestamp() THEN statement_timestamp() + p_window ELSE r.expires_at END
    WHERE r.expires_at <= statement_timestamp() OR r.attempts < p_limit
    RETURNING 1
  ) SELECT EXISTS (SELECT 1 FROM charge);
$$;

CREATE FUNCTION public.verify_rider_pin(p_phone text, p_proof text, p_phone_bucket text, p_ip_bucket text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  candidate record;
  salted_hash text := '$2a$12$DCq7YPn5Rq63x1Lad4cll.g59gVQq56YE4tPqM2bL6BJ8jBS6ILi';
  current_hash text;
BEGIN
  IF NOT private.take_rider_pin_attempt('ip:' || p_ip_bucket, 40, interval '15 minutes')
    OR NOT private.take_rider_pin_attempt('phone:' || p_phone_bucket, 5, interval '15 minutes') THEN
    RETURN jsonb_build_object('limited', true);
  END IF;
  DELETE FROM private.rider_pin_limits WHERE bucket IN (
    SELECT bucket FROM private.rider_pin_limits WHERE expires_at < now() - interval '1 hour' LIMIT 50
  );
  SELECT c.pin_hash, c.version, u.id AS auth_id, u.email INTO candidate
  FROM private.rider_pin_credentials c
  JOIN public.staff_invitation_drafts d ON d.id = c.roster_id AND d.is_active
  JOIN public.profiles p ON p.id = c.profile_id AND p.status = 'active' AND p.merged_into_profile_id IS NULL
  JOIN public.role_assignments a ON a.id = c.assignment_id AND a.is_active AND a.starts_at <= now() AND (a.ends_at IS NULL OR a.ends_at > now())
  JOIN public.roles r ON r.id = a.role_id AND r.code = 'rider' AND r.status = 'active'
  JOIN public.branches b ON b.id = d.branch_id AND b.is_active
  JOIN auth.users u ON u.id = p.auth_user_id AND u.deleted_at IS NULL AND u.raw_app_meta_data->>'zippy_rider_pin' = 'true'
  WHERE d.phone_e164 = p_phone AND a.branch_id = d.branch_id AND (u.banned_until IS NULL OR u.banned_until <= now());
  current_hash := extensions.crypt(p_proof, coalesce(candidate.pin_hash, salted_hash));
  IF candidate.auth_id IS NULL OR current_hash IS DISTINCT FROM candidate.pin_hash THEN RETURN '{}'::jsonb; END IF;
  RETURN jsonb_build_object('email', candidate.email, 'auth_id', candidate.auth_id, 'version', candidate.version);
END;
$$;

CREATE FUNCTION public.rider_pin_session_current(p_auth_id uuid, p_version uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM private.rider_pin_credentials c
    JOIN public.profiles p ON p.id = c.profile_id AND p.auth_user_id = p_auth_id AND p.status = 'active'
    JOIN public.staff_invitation_drafts d ON d.id = c.roster_id AND d.is_active
    JOIN public.role_assignments a ON a.id = c.assignment_id AND a.is_active
    WHERE c.version = p_version
  );
$$;

ALTER FUNCTION public.manage_admin_staff(jsonb) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.manage_admin_staff(jsonb) FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.manage_admin_staff(p_request jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  credential private.rider_pin_credentials%ROWTYPE;
  operation text := p_request->>'action';
  rider_branch uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('staff-access-management', 0));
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

CREATE FUNCTION private.is_pin_rider_assignment(p_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM private.rider_pin_credentials c WHERE c.assignment_id = p_id);
$$;
CREATE FUNCTION private.is_pin_rider_roster(p_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM private.rider_pin_credentials c WHERE c.roster_id = p_id);
$$;

-- Keep the existing directory result and row-level checks, using only the roster row for PIN accounts.
ALTER FUNCTION public.admin_staff_management_directory() RENAME TO admin_staff_management_base;
CREATE FUNCTION public.admin_staff_management_directory() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(
    e.payload || jsonb_build_object(
      'pin_enabled', private.is_pin_rider_roster((e.payload->>'id')::uuid),
      'can_delete', (e.payload->>'can_delete')::boolean AND NOT private.is_pin_rider_roster((e.payload->>'id')::uuid)
    ) ORDER BY e.payload->>'name', e.payload->>'id'), '[]'::jsonb)
  FROM jsonb_array_elements(public.admin_staff_management_base()) e(payload)
  WHERE NOT private.is_pin_rider_assignment((e.payload->>'id')::uuid);
$$;

REVOKE ALL ON FUNCTION public.admin_rider_pin_save(jsonb), public.verify_rider_pin(text,text,text,text),
  public.rider_pin_session_current(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_rider_pin_save(jsonb), public.verify_rider_pin(text,text,text,text),
  public.rider_pin_session_current(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION private.is_pin_rider_assignment(uuid), private.is_pin_rider_roster(uuid),
  public.admin_staff_management_directory(), public.manage_admin_staff(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_pin_rider_assignment(uuid), private.is_pin_rider_roster(uuid),
  public.admin_staff_management_directory(), public.manage_admin_staff(jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
