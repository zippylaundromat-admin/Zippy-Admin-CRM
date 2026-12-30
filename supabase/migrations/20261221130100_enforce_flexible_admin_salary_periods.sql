-- Enforce salary periods after the prior migration backfilled existing rows.
ALTER TABLE public.salary_statements
  ALTER COLUMN period_start SET NOT NULL,
  ALTER COLUMN period_end SET NOT NULL,
  ADD CONSTRAINT salary_period_dates_valid CHECK (period_start <= period_end AND period_end < period_start + 366);
ALTER TABLE public.salary_statements DROP CONSTRAINT salary_statements_staff_id_pay_month_key;
ALTER TABLE public.salary_statements ADD CONSTRAINT salary_periods_do_not_overlap
  EXCLUDE USING gist (staff_id WITH =, daterange(period_start, period_end + 1, '[)') WITH &&);

CREATE FUNCTION public.save_admin_salary_period(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_actor uuid := private.current_profile_id();
  v_staff uuid := (p_request->>'staff_id')::uuid;
  v_branch uuid := (p_request->>'branch_id')::uuid;
  v_start date := (p_request->>'period_start')::date;
  v_end date := (p_request->>'period_end')::date;
  v_id uuid := (p_request->>'salary_statement_id')::uuid;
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
  PERFORM private.rpc_permission(v_branch, 'payroll', 'manage', 'admin');
  PERFORM private.rpc_keys(p_request, ARRAY['salary_statement_id','staff_id','branch_id','period_start','period_end','base_pay_paise','incentives_paise','attendance_bonus_paise','allowance_paise','pf_deduction_paise','manual_deduction_paise','expected_updated_at']);
  PERFORM private.rpc_require(v_start IS NOT NULL AND v_end IS NOT NULL AND v_start <= v_end AND v_end < v_start + 366, 'invalid_salary_period');
  PERFORM private.rpc_require(v_base BETWEEN 1 AND 100000000 AND v_incentives BETWEEN 0 AND 100000000 AND v_bonus BETWEEN 0 AND 100000000 AND v_allowance BETWEEN 0 AND 100000000 AND v_pf BETWEEN 0 AND 100000000 AND v_manual BETWEEN 0 AND 100000000, 'invalid_salary_amount');
  PERFORM private.rpc_require(v_base + v_incentives + v_bonus + v_allowance > v_pf + v_manual, 'deductions_exceed_pay');
  PERFORM private.rpc_require(EXISTS (SELECT 1 FROM public.role_assignments a JOIN public.roles r ON r.id=a.role_id WHERE a.profile_id=v_staff AND a.branch_id=v_branch AND a.is_active AND r.code='rider' AND (a.ends_at IS NULL OR a.ends_at>now())), 'active_branch_rider_required', '42501');
  PERFORM pg_advisory_xact_lock(hashtextextended('salary-period:'||v_staff::text,0));
  IF v_id IS NOT NULL THEN
    SELECT * INTO v_salary FROM public.salary_statements WHERE id=v_id FOR UPDATE;
    PERFORM private.rpc_require(FOUND AND v_salary.staff_id=v_staff AND v_salary.branch_id=v_branch AND v_salary.status='draft' AND v_salary.updated_at=(p_request->>'expected_updated_at')::timestamptz, 'salary_unavailable_or_stale', '40001');
    PERFORM private.rpc_require(NOT EXISTS (SELECT 1 FROM public.salary_advance_repayments WHERE salary_statement_id=v_id), 'draft_has_advance_repayments', '55000');
  END IF;
  PERFORM private.rpc_require(NOT EXISTS (SELECT 1 FROM public.salary_statements s WHERE s.staff_id=v_staff AND s.id IS DISTINCT FROM v_id AND daterange(s.period_start,s.period_end+1,'[)') && daterange(v_start,v_end+1,'[)')), 'salary_period_overlaps', '23P01');
  SELECT * INTO v_terms FROM public.staff_terms t WHERE t.staff_id=v_staff AND t.branch_id=v_branch AND t.employment_status='active' AND t.joined_on<=v_end AND t.effective_from<((v_end+1)::timestamp AT TIME ZONE (SELECT timezone FROM public.branches WHERE id=v_branch)) AND (t.effective_until IS NULL OR t.effective_until>(v_start::timestamp AT TIME ZONE (SELECT timezone FROM public.branches WHERE id=v_branch))) ORDER BY t.effective_from DESC LIMIT 1 FOR UPDATE;
  PERFORM private.rpc_require(FOUND, 'employment_terms_required', '55000');
  IF v_terms.base_salary_paise IS NULL THEN UPDATE public.staff_terms SET base_salary_paise=v_base WHERE id=v_terms.id; END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.salary_statements(staff_id,branch_id,employment_terms_id,pay_month,period_start,period_end,base_pay_paise,incentives_paise,attendance_bonus_paise,allowance_paise,pf_deduction_paise,manual_deduction_paise,advance_deduction_paise,absence_deduction_paise,delivered_order_count,calculation_snapshot)
    VALUES(v_staff,v_branch,v_terms.id,date_trunc('month',v_start)::date,v_start,v_end,v_base,v_incentives,v_bonus,v_allowance,v_pf,v_manual,0,0,0,jsonb_build_object('source','admin_period','period_start',v_start,'period_end',v_end)) RETURNING * INTO v_salary;
  ELSE
    UPDATE public.salary_statements SET employment_terms_id=v_terms.id,pay_month=date_trunc('month',v_start)::date,period_start=v_start,period_end=v_end,base_pay_paise=v_base,incentives_paise=v_incentives,attendance_bonus_paise=v_bonus,allowance_paise=v_allowance,pf_deduction_paise=v_pf,manual_deduction_paise=v_manual,advance_deduction_paise=0,absence_deduction_paise=0,calculation_snapshot=jsonb_build_object('source','admin_period','period_start',v_start,'period_end',v_end) WHERE id=v_id RETURNING * INTO v_salary;
  END IF;
  RETURN jsonb_build_object('salary_statement_id',v_salary.id,'status',v_salary.status,'updated_at',v_salary.updated_at);
END $function$;
REVOKE ALL ON FUNCTION public.save_admin_salary_period(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.save_admin_salary_period(jsonb) TO authenticated;

CREATE FUNCTION public.publish_admin_salary_period(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_actor uuid := private.current_profile_id(); v_salary public.salary_statements%ROWTYPE;
BEGIN
  PERFORM private.rpc_verified(v_actor);
  PERFORM private.rpc_keys(p_request,ARRAY['salary_statement_id','expected_updated_at']);
  SELECT * INTO v_salary FROM public.salary_statements WHERE id=(p_request->>'salary_statement_id')::uuid FOR UPDATE;
  PERFORM private.rpc_require(FOUND,'salary_unavailable','42501');
  PERFORM private.rpc_permission(v_salary.branch_id,'payroll','approve','admin');
  PERFORM private.rpc_require(v_salary.status='draft' AND v_salary.updated_at=(p_request->>'expected_updated_at')::timestamptz,'salary_not_draft_or_stale','40001');
  PERFORM private.rpc_require(v_salary.period_end<=current_date,'salary_period_has_future_days','55000');
  PERFORM private.rpc_require(v_salary.net_pay_paise>0,'invalid_net_salary','23514');
  PERFORM private.rpc_require(NOT EXISTS (SELECT 1 FROM public.salary_advances a WHERE a.staff_id=v_salary.staff_id AND a.branch_id=v_salary.branch_id AND a.status='disbursed' AND a.approved_amount_paise>(SELECT coalesce(sum(CASE WHEN r.reverses_repayment_id IS NULL THEN r.amount_paise ELSE -r.amount_paise END),0) FROM public.salary_advance_repayments r WHERE r.advance_id=a.id)), 'active_advance_requires_repayment_review','55000');
  UPDATE public.salary_statements SET status='published',published_by=v_actor,published_at=now() WHERE id=v_salary.id RETURNING * INTO v_salary;
  RETURN jsonb_build_object('salary_statement_id',v_salary.id,'status','published','net_pay_paise',v_salary.net_pay_paise);
END $function$;
REVOKE ALL ON FUNCTION public.publish_admin_salary_period(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.publish_admin_salary_period(jsonb) TO authenticated;

CREATE FUNCTION public.record_admin_salary_payment(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_actor uuid := private.current_profile_id(); v_salary public.salary_statements%ROWTYPE;
  v_date date := (p_request->>'payment_date')::date; v_method text := p_request->>'method';
  v_amount bigint := (p_request->>'amount_paise')::bigint; v_reference text; v_paid_at timestamptz; v_expense uuid;
BEGIN
  PERFORM private.rpc_verified(v_actor);
  PERFORM private.rpc_keys(p_request,ARRAY['salary_statement_id','expected_updated_at','method','payment_date','amount_paise']);
  SELECT * INTO v_salary FROM public.salary_statements WHERE id=(p_request->>'salary_statement_id')::uuid FOR UPDATE;
  PERFORM private.rpc_require(FOUND,'salary_unavailable','42501');
  PERFORM private.rpc_permission(v_salary.branch_id,'payroll','pay','admin');
  PERFORM private.rpc_require(v_salary.status='published' AND v_salary.updated_at=(p_request->>'expected_updated_at')::timestamptz,'published_salary_required_or_stale','40001');
  PERFORM private.rpc_require(v_method IN ('cash','online') AND v_date BETWEEN v_salary.published_at::date AND current_date AND v_amount=v_salary.net_pay_paise AND v_amount>0,'invalid_payment_details','23514');
  PERFORM private.rpc_require(NOT EXISTS (SELECT 1 FROM public.expenses WHERE salary_statement_id=v_salary.id),'salary_already_paid','23505');
  v_reference='SALARY-'||v_salary.id::text;
  v_paid_at=(v_date::timestamp + interval '12 hours') AT TIME ZONE (SELECT timezone FROM public.branches WHERE id=v_salary.branch_id);
  UPDATE public.salary_statements SET status='paid',payment_date=v_date,credited_at=v_paid_at,paid_by=v_actor,payment_reference=v_reference WHERE id=v_salary.id;
  INSERT INTO public.expenses(branch_id,title,category,amount_paise,expense_date,payee_name,description,status,requested_by,reviewed_by,reviewed_at,paid_by,paid_at,payment_method,payment_reference,salary_statement_id)
    VALUES(v_salary.branch_id,'Salary '||v_salary.period_start||' to '||v_salary.period_end,'salary',v_amount,v_date,(SELECT full_name FROM public.profiles WHERE id=v_salary.staff_id),'Salary payment','paid',v_actor,v_actor,now(),v_actor,v_paid_at,CASE WHEN v_method='online' THEN 'bank_transfer' ELSE 'cash' END,v_reference,v_salary.id) RETURNING id INTO v_expense;
  RETURN jsonb_build_object('salary_statement_id',v_salary.id,'expense_id',v_expense,'status','paid','amount_paise',v_amount);
END $function$;
REVOKE ALL ON FUNCTION public.record_admin_salary_payment(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_admin_salary_payment(jsonb) TO authenticated;

-- Superseded monthly entry points could otherwise select an arbitrary row when a
-- rider has multiple nonoverlapping salary periods in the same calendar month.
REVOKE EXECUTE ON FUNCTION public.save_admin_salary_draft(jsonb) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.publish_salary_statement(jsonb,uuid) FROM authenticated;
