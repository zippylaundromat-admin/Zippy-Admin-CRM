-- Admin-only writes to existing rider entitlements and company holidays.
-- Existing table RLS, leave review, and payroll rules remain unchanged.
CREATE OR REPLACE FUNCTION public.save_rider_leave_limits(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_actor uuid := private.current_profile_id();
  v_staff uuid := (p_request->>'staff_id')::uuid;
  v_branch uuid := (p_request->>'branch_id')::uuid;
  v_year integer := (p_request->>'year')::integer;
  v_type text;
  v_days numeric;
BEGIN
  PERFORM private.rpc_verified(v_actor);
  PERFORM private.rpc_keys(p_request, ARRAY['staff_id','branch_id','year','casual','sick','paid_off']);
  PERFORM private.rpc_permission(v_branch,'staff','manage','admin');
  PERFORM private.rpc_require(v_year BETWEEN 2000 AND 2200,'invalid_leave_year','23514');
  PERFORM private.rpc_require(private.is_active_staff(v_staff,v_branch) AND EXISTS (
    SELECT 1 FROM public.role_assignments a JOIN public.roles r ON r.id=a.role_id
    WHERE a.profile_id=v_staff AND a.branch_id=v_branch AND a.is_active
      AND r.code='rider' AND r.status='active'
  ),'active_branch_rider_required','42501');
  PERFORM 1 FROM public.profiles WHERE id=v_staff FOR UPDATE;
  FOREACH v_type IN ARRAY ARRAY['casual','sick','paid_off'] LOOP
    PERFORM private.rpc_require(p_request ? v_type AND jsonb_typeof(p_request->v_type)='number','invalid_leave_limit','23514');
    v_days=(p_request->>v_type)::numeric;
    PERFORM private.rpc_require(v_days BETWEEN 0 AND 9999.99 AND v_days*2=trunc(v_days*2),'invalid_leave_limit','23514');
    INSERT INTO public.leave_entitlements(staff_id,branch_id,leave_type,year,allowance_days,carry_forward_days,adjustment_days)
      VALUES(v_staff,v_branch,v_type,v_year,v_days,0,0)
      ON CONFLICT (staff_id,leave_type,year) DO UPDATE SET allowance_days=EXCLUDED.allowance_days
      WHERE public.leave_entitlements.branch_id=v_branch;
    PERFORM private.rpc_require(FOUND,'leave_entitlement_branch_mismatch','42501');
  END LOOP;
  RETURN jsonb_build_object('staff_id',v_staff,'branch_id',v_branch,'year',v_year);
END $function$;
REVOKE ALL ON FUNCTION public.save_rider_leave_limits(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_rider_leave_limits(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.manage_company_holiday(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_actor uuid := private.current_profile_id();
  v_action text := p_request->>'action';
  v_branch uuid := (p_request->>'branch_id')::uuid;
  v_holiday public.company_holidays%ROWTYPE;
  v_date date;
  v_name text;
BEGIN
  PERFORM private.rpc_verified(v_actor);
  PERFORM private.rpc_keys(p_request,ARRAY['action','id','branch_id','holiday_date','name','is_paid','expected_updated_at']);
  PERFORM private.rpc_require(v_action IN ('create','update','delete'),'invalid_holiday_action','23514');
  IF v_action<>'create' THEN
    SELECT * INTO v_holiday FROM public.company_holidays WHERE id=(p_request->>'id')::uuid FOR UPDATE;
    PERFORM private.rpc_require(FOUND,'holiday_unavailable','42501');
    PERFORM private.rpc_permission(v_holiday.branch_id,'staff','manage','admin');
    PERFORM private.rpc_require(v_holiday.updated_at=(p_request->>'expected_updated_at')::timestamptz,'stale_record_version','40001');
  END IF;
  IF v_action='delete' THEN
    DELETE FROM public.company_holidays WHERE id=v_holiday.id;
    RETURN jsonb_build_object('id',v_holiday.id,'deleted',true);
  END IF;
  PERFORM private.rpc_permission(v_branch,'staff','manage','admin');
  v_date=(p_request->>'holiday_date')::date;
  v_name=btrim(p_request->>'name');
  PERFORM private.rpc_require(isfinite(v_date) AND length(v_name) BETWEEN 2 AND 120 AND jsonb_typeof(p_request->'is_paid')='boolean','invalid_holiday_details','23514');
  IF v_action='create' THEN
    INSERT INTO public.company_holidays(branch_id,holiday_date,name,is_paid)
      VALUES(v_branch,v_date,v_name,(p_request->>'is_paid')::boolean) RETURNING * INTO v_holiday;
  ELSE
    UPDATE public.company_holidays SET branch_id=v_branch,holiday_date=v_date,name=v_name,is_paid=(p_request->>'is_paid')::boolean
      WHERE id=v_holiday.id RETURNING * INTO v_holiday;
  END IF;
  RETURN jsonb_build_object('id',v_holiday.id,'updated_at',v_holiday.updated_at);
END $function$;
REVOKE ALL ON FUNCTION public.manage_company_holiday(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.manage_company_holiday(jsonb) TO authenticated;
