-- Admin payroll uses existing staff terms and salary statements. No new tables or grants.
UPDATE public.organization_settings
SET business_policies = jsonb_set(
  jsonb_set(business_policies, '{payroll}',
    '{"absence_basis":"calendar_days","rounding":"half_up_paise","mid_month_terms":"reject","unrecorded_days":"reject","paid_holiday_overrides_unpaid_leave":false,"allow_current_month":false,"advance_repayment":"equal_installments","advance_first_deduction":"month_after_disbursement"}'::jsonb, true),
  '{advances}', coalesce(business_policies->'advances','{}'::jsonb) || '{"interest_bps":"0"}'::jsonb, true)
WHERE singleton AND business_policies->'payroll' IS NULL;

CREATE FUNCTION public.save_admin_salary_draft(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_actor uuid := private.current_profile_id();
  v_staff uuid := (p_request->>'staff_id')::uuid;
  v_branch uuid := (p_request->>'branch_id')::uuid;
  v_month date := (p_request->>'pay_month')::date;
  v_terms public.staff_terms%ROWTYPE;
  v_salary public.salary_statements%ROWTYPE;
  v_base bigint := (p_request->>'base_pay_paise')::bigint;
  v_incentives bigint := (p_request->>'incentives_paise')::bigint;
  v_bonus bigint := (p_request->>'attendance_bonus_paise')::bigint;
  v_allowance bigint := (p_request->>'allowance_paise')::bigint;
  v_pf bigint := (p_request->>'pf_deduction_paise')::bigint;
  v_manual bigint := (p_request->>'manual_deduction_paise')::bigint;
BEGIN
  PERFORM private.rpc_verified(v_actor);
  PERFORM private.rpc_permission(v_branch,'payroll','manage','admin');
  PERFORM private.rpc_keys(p_request,ARRAY['staff_id','branch_id','pay_month','base_pay_paise','incentives_paise','attendance_bonus_paise','allowance_paise','pf_deduction_paise','manual_deduction_paise','expected_updated_at']);
  PERFORM private.rpc_require(v_month IS NOT NULL AND extract(day FROM v_month)=1 AND v_month<=date_trunc('month',current_date)::date,'invalid_pay_month');
  PERFORM private.rpc_require(v_base BETWEEN 1 AND 100000000 AND v_incentives BETWEEN 0 AND 100000000 AND v_bonus BETWEEN 0 AND 100000000 AND v_allowance BETWEEN 0 AND 100000000 AND v_pf BETWEEN 0 AND 100000000 AND v_manual BETWEEN 0 AND 100000000,'invalid_salary_amount');
  PERFORM private.rpc_require(v_base+v_incentives+v_bonus+v_allowance-v_pf-v_manual>0,'deductions_exceed_pay');
  PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.role_assignments a JOIN public.roles r ON r.id=a.role_id WHERE a.profile_id=v_staff AND a.branch_id=v_branch AND r.code='rider' AND a.is_active AND (a.ends_at IS NULL OR a.ends_at>now())),'active_branch_rider_required','42501');
  PERFORM pg_advisory_xact_lock(hashtextextended('payroll:'||v_staff::text||':'||v_month::text,0));
  SELECT * INTO v_salary FROM public.salary_statements WHERE staff_id=v_staff AND pay_month=v_month FOR UPDATE;
  PERFORM private.rpc_require(v_salary.id IS NULL OR (v_salary.status='draft' AND v_salary.branch_id=v_branch AND (p_request->>'expected_updated_at')::timestamptz=v_salary.updated_at),'salary_already_published_or_stale','40001');
  SELECT * INTO v_terms FROM public.staff_terms WHERE staff_id=v_staff AND branch_id=v_branch AND employment_status='active' AND joined_on<(v_month+interval '1 month')::date AND effective_from<((v_month+interval '1 month')::timestamp AT TIME ZONE (SELECT timezone FROM public.branches WHERE id=v_branch)) AND (effective_until IS NULL OR effective_until>(v_month::timestamp AT TIME ZONE (SELECT timezone FROM public.branches WHERE id=v_branch))) ORDER BY effective_from DESC LIMIT 1 FOR UPDATE;
  PERFORM private.rpc_require(FOUND,'employment_terms_required','55000');
  IF v_terms.base_salary_paise IS DISTINCT FROM v_base THEN
    PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.salary_statements WHERE employment_terms_id=v_terms.id AND status IN ('published','paid')),'salary_base_locked_after_publish','55000');
    UPDATE public.staff_terms SET base_salary_paise=v_base WHERE id=v_terms.id;
  END IF;
  IF v_salary.id IS NULL THEN
    INSERT INTO public.salary_statements(staff_id,branch_id,employment_terms_id,pay_month,base_pay_paise,incentives_paise,attendance_bonus_paise,allowance_paise,pf_deduction_paise,manual_deduction_paise,advance_deduction_paise,absence_deduction_paise,delivered_order_count,calculation_snapshot)
    VALUES(v_staff,v_branch,v_terms.id,v_month,v_base,v_incentives,v_bonus,v_allowance,v_pf,v_manual,0,0,0,jsonb_build_object('source','admin_draft')) RETURNING * INTO v_salary;
  ELSE
    UPDATE public.salary_statements SET base_pay_paise=v_base,incentives_paise=v_incentives,attendance_bonus_paise=v_bonus,allowance_paise=v_allowance,pf_deduction_paise=v_pf,manual_deduction_paise=v_manual WHERE id=v_salary.id RETURNING * INTO v_salary;
  END IF;
  RETURN jsonb_build_object('salary_statement_id',v_salary.id,'status',v_salary.status,'updated_at',v_salary.updated_at);
END $function$;
REVOKE ALL ON FUNCTION public.save_admin_salary_draft(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.save_admin_salary_draft(jsonb) TO authenticated;
