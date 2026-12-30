-- Optional location/tax metadata stays in the existing tables without fabricated values.
ALTER TABLE public.cities ALTER COLUMN state_code DROP NOT NULL;
ALTER TABLE public.branches ALTER COLUMN latitude DROP NOT NULL, ALTER COLUMN longitude DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.branch_directory() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(b)||jsonb_build_object('city',c.name,'state',c.state,'manager',coalesce((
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
DECLARE v_id uuid; v_old public.branches%ROWTYPE; v_city uuid; v_hours jsonb; v_first_window jsonb;
BEGIN
 PERFORM private.require_crm_administrator();
 v_id=nullif(p_input->>'id','')::uuid;
 IF v_id IS NOT NULL THEN
  SELECT * INTO STRICT v_old FROM public.branches WHERE id=v_id FOR UPDATE;
  IF v_old.updated_at IS DISTINCT FROM (p_input->>'updatedAt')::timestamptz THEN RAISE EXCEPTION 'Branch changed. Refresh and try again.' USING ERRCODE='40001'; END IF;
 END IF;
 IF NOT coalesce((p_input->>'phone') ~ '^[6-9][0-9]{9}$' AND p_input->>'status' IN ('Active','Paused') AND p_input->>'ownership' IN ('Company owned','Franchise'),false) THEN RAISE EXCEPTION 'Invalid branch contact or status'; END IF;
 IF NOT coalesce((p_input->>'opensAt') ~ '^[0-9]{2}:[0-9]{2}$' AND (p_input->>'closesAt') ~ '^[0-9]{2}:[0-9]{2}$' AND (p_input->>'opensAt')::time < (p_input->>'closesAt')::time,false) THEN RAISE EXCEPTION 'Closing time must be after opening time'; END IF;
 IF NOT coalesce(length(btrim(p_input->>'name')) BETWEEN 2 AND 70 AND length(btrim(p_input->>'address')) BETWEEN 10 AND 300 AND length(btrim(p_input->>'area')) BETWEEN 2 AND 80,false) THEN RAISE EXCEPTION 'Complete the branch name, area and address'; END IF;
 IF NOT coalesce(length(btrim(p_input->>'city')) BETWEEN 2 AND 80 AND length(btrim(p_input->>'cityState')) BETWEEN 2 AND 80,false) THEN
  RAISE EXCEPTION 'Enter the city and state';
 END IF;
 SELECT id INTO v_city FROM public.cities
 WHERE lower(btrim(name))=lower(btrim(p_input->>'city')) AND lower(btrim(state))=lower(btrim(p_input->>'cityState')) AND country_code='IN'
 ORDER BY is_active DESC,created_at,id LIMIT 1;
 IF v_city IS NULL THEN
  INSERT INTO public.cities(name,state,country_code) VALUES(btrim(p_input->>'city'),btrim(p_input->>'cityState'),'IN')
  ON CONFLICT(name,state,country_code) DO UPDATE SET name=excluded.name RETURNING id INTO v_city;
 END IF;
 PERFORM 1 FROM public.cities WHERE id=v_city AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active city'; END IF;
 IF p_input->>'ownership'='Franchise' AND length(btrim(p_input->>'franchiseOwner'))<2 THEN RAISE EXCEPTION 'Enter the franchise legal name'; END IF;
 IF v_id IS NULL THEN
  v_id=gen_random_uuid();
  INSERT INTO public.branches(id,city_id,code,name,area,address,phone_e164)
  VALUES(v_id,v_city,'BR-'||upper(left(replace(v_id::text,'-',''),12)),btrim(p_input->>'name'),btrim(p_input->>'area'),btrim(p_input->>'address'),'+91'||(p_input->>'phone'));
 END IF;
 -- Preserve existing weekly schedules when the time pickers have not changed.
 SELECT value->0 INTO v_first_window FROM jsonb_each(coalesce(v_old.opening_hours,'{}'::jsonb))
 WHERE jsonb_typeof(value)='array' AND value->0 IS NOT NULL ORDER BY key::integer LIMIT 1;
 IF v_first_window IS NOT NULL AND (v_first_window->>'opens')::time=(p_input->>'opensAt')::time
 AND (v_first_window->>'closes')::time=(p_input->>'closesAt')::time THEN
  v_hours=v_old.opening_hours;
 ELSIF v_first_window IS NOT NULL THEN
  -- Keep closed days closed when changing daily opening and closing times.
  SELECT jsonb_object_agg(key,CASE WHEN value->0 IS NULL THEN value ELSE jsonb_build_array(jsonb_build_object('opens',p_input->>'opensAt','closes',p_input->>'closesAt')) END)
  INTO v_hours FROM jsonb_each(v_old.opening_hours);
 ELSE
  SELECT jsonb_object_agg(d::text,jsonb_build_array(jsonb_build_object('opens',p_input->>'opensAt','closes',p_input->>'closesAt')))
  INTO v_hours FROM generate_series(1,7) d;
 END IF;
 UPDATE public.branches SET city_id=v_city,name=btrim(p_input->>'name'),area=btrim(p_input->>'area'),address=btrim(p_input->>'address'),
 phone_e164='+91'||(p_input->>'phone'),support_email=nullif(lower(btrim(p_input->>'email')),''),
 ownership_type=CASE WHEN p_input->>'ownership'='Franchise' THEN 'franchise' ELSE 'company' END,
 franchise_legal_name=nullif(p_input->>'franchiseOwner',''),royalty_rate_bps=round((p_input->>'royalty')::numeric*100)::integer,
 opened_on=(p_input->>'openedOn')::date,
 opening_hours=v_hours,
 payment_policy=coalesce(v_old.payment_policy,jsonb_build_object('cash_enabled',true,'cash_at_store_enabled',true,'cash_on_delivery_enabled',true,'online_enabled',false,'wallet_enabled',false)),
 is_active=(p_input->>'status'='Active') WHERE id=v_id;
 RETURN v_id;
END $$;
NOTIFY pgrst,'reload schema';
