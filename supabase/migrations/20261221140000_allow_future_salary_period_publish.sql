-- Allow an authorized admin to publish a valid salary period regardless of its end date.
-- Existing status, permission, version, amount and advance safeguards remain in place.
CREATE OR REPLACE FUNCTION public.publish_admin_salary_period(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_actor uuid := private.current_profile_id(); v_salary public.salary_statements%ROWTYPE;
BEGIN
  PERFORM private.rpc_verified(v_actor);
  PERFORM private.rpc_keys(p_request,ARRAY['salary_statement_id','expected_updated_at']);
  SELECT * INTO v_salary FROM public.salary_statements WHERE id=(p_request->>'salary_statement_id')::uuid FOR UPDATE;
  PERFORM private.rpc_require(FOUND,'salary_unavailable','42501');
  PERFORM private.rpc_permission(v_salary.branch_id,'payroll','approve','admin');
  PERFORM private.rpc_require(v_salary.status='draft' AND v_salary.updated_at=(p_request->>'expected_updated_at')::timestamptz,'salary_not_draft_or_stale','40001');
  PERFORM private.rpc_require(v_salary.net_pay_paise>0,'invalid_net_salary','23514');
  PERFORM private.rpc_require(NOT EXISTS (SELECT 1 FROM public.salary_advances a WHERE a.staff_id=v_salary.staff_id AND a.branch_id=v_salary.branch_id AND a.status='disbursed' AND a.approved_amount_paise>(SELECT coalesce(sum(CASE WHEN r.reverses_repayment_id IS NULL THEN r.amount_paise ELSE -r.amount_paise END),0) FROM public.salary_advance_repayments r WHERE r.advance_id=a.id)), 'active_advance_requires_repayment_review','55000');
  UPDATE public.salary_statements SET status='published',published_by=v_actor,published_at=now() WHERE id=v_salary.id RETURNING * INTO v_salary;
  RETURN jsonb_build_object('salary_statement_id',v_salary.id,'status','published','net_pay_paise',v_salary.net_pay_paise);
END $function$;
