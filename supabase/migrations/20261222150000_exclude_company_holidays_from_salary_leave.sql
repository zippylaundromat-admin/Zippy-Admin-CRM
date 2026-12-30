CREATE OR REPLACE FUNCTION public.publish_admin_salary_period(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_actor uuid := private.current_profile_id();
  v_salary public.salary_statements%ROWTYPE;
  v_staff uuid;
  v_unpaid_days numeric;
  v_absence_deduction bigint;
BEGIN
  PERFORM private.rpc_verified(v_actor);
  PERFORM private.rpc_keys(p_request,ARRAY['salary_statement_id','expected_updated_at']);
  SELECT staff_id INTO v_staff FROM public.salary_statements WHERE id=(p_request->>'salary_statement_id')::uuid;
  PERFORM private.rpc_require(FOUND,'salary_unavailable','42501');
  PERFORM 1 FROM public.profiles WHERE id=v_staff FOR UPDATE;
  SELECT * INTO v_salary FROM public.salary_statements WHERE id=(p_request->>'salary_statement_id')::uuid FOR UPDATE;
  PERFORM private.rpc_require(FOUND AND v_salary.staff_id=v_staff,'salary_unavailable','42501');
  PERFORM private.rpc_permission(v_salary.branch_id,'payroll','approve','admin');
  PERFORM private.rpc_require(v_salary.status='draft' AND v_salary.updated_at=(p_request->>'expected_updated_at')::timestamptz,'salary_not_draft_or_stale','40001');
  PERFORM private.rpc_require(NOT EXISTS (SELECT 1 FROM public.salary_advances a WHERE a.staff_id=v_salary.staff_id AND a.branch_id=v_salary.branch_id AND a.status='disbursed' AND a.approved_amount_paise>(SELECT coalesce(sum(CASE WHEN r.reverses_repayment_id IS NULL THEN r.amount_paise ELSE -r.amount_paise END),0) FROM public.salary_advance_repayments r WHERE r.advance_id=a.id)), 'active_advance_requires_repayment_review','55000');
  SELECT coalesce(sum(CASE WHEN l.requested_days=0.5 THEN 0.5 ELSE 1 END),0)
    INTO v_unpaid_days
    FROM public.leave_requests l
    CROSS JOIN LATERAL generate_series(
      0, least(l.ends_on,v_salary.period_end)-greatest(l.starts_on,v_salary.period_start)
    ) AS leave_day(offset_days)
    WHERE l.staff_id=v_salary.staff_id AND l.status='approved' AND l.pay_treatment='unpaid'
      AND l.starts_on<=v_salary.period_end AND l.ends_on>=v_salary.period_start
      AND NOT EXISTS (
        SELECT 1 FROM public.company_holidays h
        WHERE h.holiday_date=greatest(l.starts_on,v_salary.period_start)+leave_day.offset_days
          AND (h.branch_id IS NULL OR h.branch_id=l.branch_id)
      );
  v_absence_deduction=round(v_salary.base_pay_paise::numeric*v_unpaid_days/(v_salary.period_end-v_salary.period_start+1))::bigint;
  PERFORM private.rpc_require(v_salary.net_pay_paise+v_salary.absence_deduction_paise-v_absence_deduction>0,'invalid_net_salary','23514');
  UPDATE public.salary_statements SET absence_deduction_paise=v_absence_deduction,
    status='published',published_by=v_actor,published_at=now() WHERE id=v_salary.id RETURNING * INTO v_salary;
  RETURN jsonb_build_object('salary_statement_id',v_salary.id,'status','published','net_pay_paise',v_salary.net_pay_paise,'absence_deduction_paise',v_absence_deduction);
END $function$;
