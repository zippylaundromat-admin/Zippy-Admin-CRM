-- Operator-only bootstrap: create the Auth user through the Auth Admin API first.
-- No password, API key, RLS override or publicly callable privilege-granting function.
SET LOCAL lock_timeout = '5s';
DO $bootstrap$
DECLARE v_auth_id uuid; v_profile_id uuid; v_role_id uuid; existing_profile public.profiles%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('zippy:bootstrap:admin@gmail.com',0));
  IF (SELECT count(*) FROM auth.users WHERE lower(email)='admin@gmail.com') <> 1 THEN
    RAISE EXCEPTION 'Exactly one existing admin@gmail.com Auth identity is required';
  END IF;
  SELECT id INTO v_auth_id FROM auth.users WHERE lower(email)='admin@gmail.com'
    AND email_confirmed_at IS NOT NULL AND NOT coalesce(is_anonymous,false)
    AND (banned_until IS NULL OR banned_until < now());
  IF v_auth_id IS NULL THEN RAISE EXCEPTION 'Admin Auth identity must be confirmed and active'; END IF;
  SELECT * INTO existing_profile FROM public.profiles WHERE auth_user_id=v_auth_id FOR UPDATE;
  IF FOUND THEN
    IF existing_profile.status <> 'active' OR existing_profile.merged_into_profile_id IS NOT NULL
      OR lower(existing_profile.email) IS DISTINCT FROM 'admin@gmail.com' THEN
      RAISE EXCEPTION 'Existing Admin profile requires manual identity review';
    END IF;
    v_profile_id=existing_profile.id;
  ELSE
    IF EXISTS(SELECT 1 FROM public.profiles WHERE lower(email)='admin@gmail.com') THEN
      RAISE EXCEPTION 'Unlinked Admin profile requires manual identity review';
    END IF;
    INSERT INTO public.profiles(auth_user_id,full_name,email,status)
      VALUES(v_auth_id,'Super Admin','admin@gmail.com','active') RETURNING id INTO v_profile_id;
  END IF;
  SELECT id INTO v_role_id FROM public.access_roles WHERE code='super_admin' FOR UPDATE;
  IF FOUND THEN
    IF NOT EXISTS(SELECT 1 FROM public.access_roles WHERE id=v_role_id AND is_system_protected AND status='active') THEN
      RAISE EXCEPTION 'Existing Super Admin role requires manual review';
    END IF;
  ELSE
    INSERT INTO public.access_roles(code,name,description,status,is_system_protected,created_by)
      VALUES('super_admin','Super Admin','Operator-authorized global Admin bootstrap.','active',true,v_profile_id)
      RETURNING id INTO v_role_id;
  END IF;
  -- Full Super Admin authority in the Admin workspace only. CRM/Partner grants are untouched.
  INSERT INTO public.access_role_permissions(role_id,workspace,module,action)
    SELECT v_role_id,'admin',module,action
    FROM unnest(ARRAY['dashboard','customers','orders','billing','tracking','delivery','payments','wallet',
      'collections','expenses','staff','payroll','kyc','privacy','inventory','offers','reports','tasks',
      'franchise','permissions','audit','settings','service_desk','staff_accounts','content','branches','catalog']) module
    CROSS JOIN unnest(ARRAY['view','manage','approve','pay','refund','adjust','reconcile','export','manage_access']) action
    ON CONFLICT (role_id,workspace,module,action) DO NOTHING;
  IF EXISTS(SELECT 1 FROM public.staff_memberships m WHERE m.profile_id=v_profile_id AND m.role_id=v_role_id AND m.branch_id IS NULL
      AND (NOT m.is_active OR m.starts_at>now() OR (m.ends_at IS NOT NULL AND m.ends_at<=now()))) THEN
    RAISE EXCEPTION 'Existing global Admin membership is inactive; manual review required';
  END IF;
  INSERT INTO public.staff_memberships(profile_id,branch_id,role_id,is_active,granted_by)
    VALUES(v_profile_id,NULL,v_role_id,true,v_profile_id)
    ON CONFLICT (profile_id,branch_id,role_id) DO NOTHING;
END $bootstrap$;

CREATE FUNCTION public.admin_session() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT coalesce((
    SELECT jsonb_build_object('allowed',true,'profile_id',p.id,'name',p.full_name,'email',p.email)
    FROM public.profiles p JOIN auth.users u ON u.id=p.auth_user_id
    WHERE p.id=private.current_profile_id() AND lower(u.email)='admin@gmail.com'
      AND lower(p.email)='admin@gmail.com' AND u.email_confirmed_at IS NOT NULL
      AND NOT coalesce(u.is_anonymous,false) AND (u.banned_until IS NULL OR u.banned_until<now())
      AND private.has_permission(NULL::uuid,'permissions','manage_access','admin')
      AND EXISTS(SELECT 1 FROM public.staff_memberships m JOIN public.access_roles r ON r.id=m.role_id
        WHERE m.profile_id=p.id AND m.branch_id IS NULL AND m.is_active AND m.starts_at<=now()
          AND (m.ends_at IS NULL OR m.ends_at>now()) AND r.code='super_admin' AND r.is_system_protected AND r.status='active')
  ), jsonb_build_object('allowed',false))
$function$;
REVOKE ALL ON FUNCTION public.admin_session() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_session() TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
