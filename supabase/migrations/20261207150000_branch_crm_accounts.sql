-- Branch and CRM access use the existing RBAC and identity tables.
CREATE OR REPLACE FUNCTION private.require_crm_administrator() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT coalesce((public.admin_session()->>'allowed')::boolean,false) THEN
  RAISE EXCEPTION 'Administrator access required' USING ERRCODE='42501';
 END IF;
 RETURN private.current_profile_id();
END $$;
REVOKE ALL ON FUNCTION private.require_crm_administrator() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.crm_session() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('profileId',p.id,'name',p.full_name,'email',p.email,
 'branchIds',coalesce((SELECT jsonb_agg(DISTINCT m.branch_id) FROM public.role_assignments m
 JOIN public.roles r ON r.id=m.role_id AND r.status='active'
 JOIN public.branches b ON b.id=m.branch_id AND b.is_active
 JOIN public.role_permissions g ON g.role_id=r.id AND g.workspace='crm'
 WHERE m.profile_id=p.id AND m.is_active AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now())),'[]'::jsonb),
 'grants',coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('branchId',m.branch_id,'module',g.module,'action',g.action))
 FROM public.role_assignments m JOIN public.roles r ON r.id=m.role_id AND r.status='active'
 JOIN public.branches b ON b.id=m.branch_id AND b.is_active
 JOIN public.role_permissions g ON g.role_id=r.id AND g.workspace='crm'
 WHERE m.profile_id=p.id AND m.is_active AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now())),'[]'::jsonb))
 FROM public.profiles p JOIN auth.users u ON u.id=p.auth_user_id
 WHERE p.id=private.current_profile_id() AND p.identity_status='verified' AND u.email_confirmed_at IS NOT NULL
 AND NOT coalesce(u.is_anonymous,false) AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<now());
$$;

CREATE OR REPLACE FUNCTION public.branch_directory() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(b)||jsonb_build_object('city',c.name,'manager',coalesce((
 SELECT string_agg(DISTINCT p.full_name,', ' ORDER BY p.full_name)
 FROM public.role_assignments m JOIN public.profiles p ON p.id=m.profile_id AND p.status='active'
 JOIN public.roles r ON r.id=m.role_id AND r.status='active'
 WHERE m.branch_id=b.id AND m.is_active AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now())
 AND r.code='branch_manager'), 'Unassigned')) ORDER BY b.name),'[]'::jsonb)
 FROM public.branches b JOIN public.cities c ON c.id=b.city_id
 WHERE coalesce((public.admin_session()->>'allowed')::boolean,false)
 OR b.id IN (SELECT (jsonb_array_elements_text(public.crm_session()->'branchIds'))::uuid);
$$;

CREATE OR REPLACE FUNCTION public.save_crm_branch(p_input jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid; v_old public.branches%ROWTYPE; v_city uuid;
BEGIN
 PERFORM private.require_crm_administrator();
 v_id=nullif(p_input->>'id','')::uuid;
 IF v_id IS NOT NULL THEN
  SELECT * INTO STRICT v_old FROM public.branches WHERE id=v_id FOR UPDATE;
  IF v_old.updated_at IS DISTINCT FROM (p_input->>'updatedAt')::timestamptz THEN RAISE EXCEPTION 'Branch changed. Refresh and try again.' USING ERRCODE='40001'; END IF;
 END IF;
 IF NOT coalesce((p_input->>'phone') ~ '^[6-9][0-9]{9}$' AND p_input->>'status' IN ('Active','Paused') AND p_input->>'ownership' IN ('Company owned','Franchise'),false) THEN RAISE EXCEPTION 'Invalid branch contact or status'; END IF;
 IF v_id IS NULL AND NOT coalesce((p_input->>'opensAt')::time < (p_input->>'closesAt')::time,false) THEN RAISE EXCEPTION 'Closing time must be after opening time'; END IF;
 IF NOT coalesce(length(btrim(p_input->>'name')) BETWEEN 2 AND 70 AND length(btrim(p_input->>'address')) BETWEEN 10 AND 300 AND length(btrim(p_input->>'area')) BETWEEN 2 AND 80,false) THEN RAISE EXCEPTION 'Complete the branch name, area and address'; END IF;
 v_city=nullif(p_input->>'cityId','')::uuid;
 IF v_city IS NULL THEN
  IF length(btrim(p_input->>'city'))<2 OR length(btrim(p_input->>'cityState'))<2 OR NOT coalesce(p_input->>'cityStateCode' ~ '^[0-9]{2}$',false) THEN RAISE EXCEPTION 'Enter the city, state and GST state code'; END IF;
  INSERT INTO public.cities(name,state,state_code,country_code) VALUES(btrim(p_input->>'city'),btrim(p_input->>'cityState'),p_input->>'cityStateCode','IN')
  ON CONFLICT(name,state,country_code) DO UPDATE SET name=excluded.name RETURNING id INTO v_city;
 END IF;
 PERFORM 1 FROM public.cities WHERE id=v_city AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active city'; END IF;
 IF p_input->>'ownership'='Franchise' AND length(btrim(p_input->>'franchiseOwner'))<2 THEN RAISE EXCEPTION 'Enter the franchise legal name'; END IF;
 IF v_id IS NULL THEN
  v_id=gen_random_uuid();
  INSERT INTO public.branches(id,city_id,code,name,area,address,phone_e164,latitude,longitude)
  VALUES(v_id,v_city,'BR-'||upper(left(replace(v_id::text,'-',''),12)),btrim(p_input->>'name'),btrim(p_input->>'area'),btrim(p_input->>'address'),'+91'||(p_input->>'phone'),(p_input->>'latitude')::numeric,(p_input->>'longitude')::numeric);
 END IF;
 UPDATE public.branches SET city_id=v_city,name=btrim(p_input->>'name'),area=btrim(p_input->>'area'),address=btrim(p_input->>'address'),
 phone_e164='+91'||(p_input->>'phone'),support_email=nullif(lower(btrim(p_input->>'email')),''),
 latitude=(p_input->>'latitude')::numeric,longitude=(p_input->>'longitude')::numeric,
 ownership_type=CASE WHEN p_input->>'ownership'='Franchise' THEN 'franchise' ELSE 'company' END,
 franchise_legal_name=nullif(p_input->>'franchiseOwner',''),royalty_rate_bps=round((p_input->>'royalty')::numeric*100)::integer,
 gstin=nullif(p_input->>'gst',''),opened_on=(p_input->>'openedOn')::date,
 opening_hours=coalesce(v_old.opening_hours,(SELECT jsonb_object_agg(d::text,jsonb_build_array(jsonb_build_object('opens',p_input->>'opensAt','closes',p_input->>'closesAt'))) FROM generate_series(1,7) d)),
 payment_policy=coalesce(v_old.payment_policy,jsonb_build_object('cash_enabled',true,'cash_at_store_enabled',true,'cash_on_delivery_enabled',true,'online_enabled',false,'wallet_enabled',false)),
 is_active=(p_input->>'status'='Active') WHERE id=v_id;
 RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION public.delete_crm_branch(p_id uuid,p_updated_at timestamptz) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM private.require_crm_administrator();
 PERFORM 1 FROM public.branches WHERE id=p_id AND NOT is_active AND updated_at=p_updated_at FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pause the branch and refresh before deleting'; END IF;
 -- Existing foreign keys and deletion triggers preserve all linked history.
 DELETE FROM public.branches WHERE id=p_id;
END $$;

CREATE OR REPLACE FUNCTION public.crm_account_directory() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM private.require_crm_administrator();
 RETURN jsonb_build_object('roles',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'code',r.code) ORDER BY r.name),'[]'::jsonb)
 FROM public.roles r WHERE r.status='active' AND NOT r.is_system_protected AND r.code IN ('branch_manager','crm_executive')
 AND EXISTS(SELECT 1 FROM public.role_permissions g WHERE g.role_id=r.id AND g.workspace='crm')
 AND NOT EXISTS(SELECT 1 FROM public.role_permissions g WHERE g.role_id=r.id AND g.workspace<>'crm')),
 'accounts',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'email',p.email,
 'roleId',(SELECT m.role_id FROM public.role_assignments m JOIN public.roles r ON r.id=m.role_id WHERE m.profile_id=p.id AND r.code IN ('branch_manager','crm_executive') ORDER BY m.ends_at NULLS FIRST,m.is_active DESC,m.updated_at DESC LIMIT 1),
 'branchIds',coalesce((SELECT jsonb_agg(DISTINCT m.branch_id) FROM public.role_assignments m JOIN public.roles r ON r.id=m.role_id WHERE m.profile_id=p.id AND m.ends_at IS NULL AND (m.is_active OR p.status='inactive') AND r.id=(SELECT m2.role_id FROM public.role_assignments m2 JOIN public.roles r2 ON r2.id=m2.role_id WHERE m2.profile_id=p.id AND r2.code IN ('branch_manager','crm_executive') ORDER BY m2.ends_at NULLS FIRST,m2.is_active DESC,m2.updated_at DESC LIMIT 1)),'[]'::jsonb),
 'workspace','CRM','status',CASE WHEN p.status='active' THEN 'Active' ELSE 'Inactive' END,'createdAt',p.created_at,'credentialUpdatedAt',u.updated_at) ORDER BY p.created_at DESC),'[]'::jsonb)
 FROM public.profiles p JOIN auth.users u ON u.id=p.auth_user_id
 WHERE p.id<>private.current_profile_id() AND NOT EXISTS(SELECT 1 FROM public.role_assignments m JOIN public.roles r ON r.id=m.role_id WHERE m.profile_id=p.id AND (m.branch_id IS NULL OR r.code NOT IN ('branch_manager','crm_executive')))
 AND EXISTS(SELECT 1 FROM public.role_assignments m JOIN public.roles r ON r.id=m.role_id WHERE m.profile_id=p.id AND r.code IN ('branch_manager','crm_executive'))));
END $$;

CREATE OR REPLACE FUNCTION public.save_crm_account(p_input jsonb,p_auth_user_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid; v_id uuid; v_role uuid; v_branch uuid; v_email text; v_status text;
BEGIN
 v_actor=private.require_crm_administrator();
 PERFORM pg_advisory_xact_lock(hashtextextended('crm-account-provisioning',0));
 v_id=nullif(p_input->>'id','')::uuid; v_role=(p_input->>'roleId')::uuid;
 v_email=lower(btrim(p_input->>'email'));v_status=p_input->>'status';
 IF NOT coalesce(v_status IN ('Active','Inactive') AND length(btrim(p_input->>'name')) BETWEEN 2 AND 80 AND v_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$',false) THEN RAISE EXCEPTION 'Invalid account details'; END IF;
 PERFORM 1 FROM public.roles r WHERE r.id=v_role AND r.code IN ('branch_manager','crm_executive') AND r.status='active' AND NOT r.is_system_protected FOR SHARE;
 IF NOT FOUND OR jsonb_array_length(p_input->'branchIds')=0 THEN RAISE EXCEPTION 'Choose a CRM role and at least one branch'; END IF;
 IF EXISTS(SELECT 1 FROM public.role_permissions WHERE role_id=v_role AND workspace<>'crm') THEN RAISE EXCEPTION 'CRM-only role required'; END IF;
 FOR v_branch IN SELECT DISTINCT value::uuid FROM jsonb_array_elements_text(p_input->'branchIds') LOOP
  PERFORM 1 FROM public.branches WHERE id=v_branch AND (is_active OR v_status='Inactive') FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose active branches'; END IF;
 END LOOP;
 IF v_id IS NULL THEN
  PERFORM 1 FROM auth.users WHERE id=p_auth_user_id AND lower(email)=v_email AND email_confirmed_at IS NOT NULL AND deleted_at IS NULL AND raw_app_meta_data->>'crm_provisioned_by'=v_actor::text;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM public.profiles WHERE auth_user_id=p_auth_user_id OR lower(email)=v_email) THEN RAISE EXCEPTION 'Identity unavailable or email already in use'; END IF;
  INSERT INTO public.profiles(auth_user_id,full_name,email,identity_status,status) VALUES(p_auth_user_id,btrim(p_input->>'name'),v_email,'verified','active') RETURNING id INTO v_id;
 ELSE
  PERFORM 1 FROM public.profiles p WHERE p.id=v_id AND p.id<>v_actor AND p.auth_user_id=p_auth_user_id AND lower(p.email)=v_email
   AND EXISTS(SELECT 1 FROM public.role_assignments m JOIN public.roles r ON r.id=m.role_id WHERE m.profile_id=p.id AND r.code IN ('branch_manager','crm_executive')) FOR UPDATE;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM public.role_assignments m JOIN public.roles r ON r.id=m.role_id WHERE m.profile_id=v_id AND (m.branch_id IS NULL OR r.code NOT IN ('branch_manager','crm_executive'))) THEN RAISE EXCEPTION 'CRM account unavailable or has other access'; END IF;
 END IF;
 UPDATE public.profiles SET full_name=btrim(p_input->>'name'),status=lower(v_status) WHERE id=v_id;
 UPDATE public.role_assignments SET is_active=false,ends_at=now() WHERE profile_id=v_id;
 FOR v_branch IN SELECT DISTINCT value::uuid FROM jsonb_array_elements_text(p_input->'branchIds') LOOP
  INSERT INTO public.role_assignments(profile_id,branch_id,role_id,is_active,granted_by)
  VALUES(v_id,v_branch,v_role,v_status='Active',v_actor)
  ON CONFLICT(profile_id,branch_id,role_id) DO UPDATE SET is_active=excluded.is_active,starts_at=now(),ends_at=NULL,granted_by=v_actor;
 END LOOP;
 RETURN v_id;
END $$;

-- Seed definitions, never sample people, branches or credentials.
INSERT INTO public.roles(code,name,description) VALUES
 ('branch_manager','Branch Manager','Manage CRM operations at explicitly assigned branches.'),
 ('crm_executive','CRM Executive','Operate CRM at explicitly assigned branches.') ON CONFLICT(code) DO NOTHING;
INSERT INTO public.role_permissions(role_id,workspace,module,action)
 SELECT r.id,'crm',m.module,a.action FROM public.roles r
 CROSS JOIN unnest(ARRAY['dashboard','customers','orders','billing','tracking','delivery','payments','wallet','collections','expenses','staff','inventory','offers','reports','tasks']) m(module)
 CROSS JOIN unnest(ARRAY['view','manage']) a(action)
 WHERE r.code IN ('branch_manager','crm_executive')
 ON CONFLICT DO NOTHING;
REVOKE ALL ON FUNCTION public.crm_session(),public.branch_directory(),public.save_crm_branch(jsonb),public.delete_crm_branch(uuid,timestamptz),public.crm_account_directory(),public.save_crm_account(jsonb,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.crm_session(),public.branch_directory(),public.save_crm_branch(jsonb),public.delete_crm_branch(uuid,timestamptz),public.crm_account_directory(),public.save_crm_account(jsonb,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
