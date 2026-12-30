-- Leave decisions require Admin permission, a valid duration, no conflicting attendance, and unlocked payroll.
CREATE OR REPLACE FUNCTION private.rpc_staff(p_operation text, p_request jsonb, p_actor uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_branch public.branches%ROWTYPE;v_att public.attendance_records%ROWTYPE;v_leave public.leave_requests%ROWTYPE;v_advance public.salary_advances%ROWTYPE;
 v_salary public.salary_statements%ROWTYPE;v_terms public.staff_terms%ROWTYPE;v_ent public.leave_entitlements%ROWTYPE;v_repayment public.salary_advance_repayments%ROWTYPE;
 v_policy jsonb;v_policy_type jsonb;v_action text=p_request->>'action';v_reason text;v_staff uuid;v_branch_id uuid;v_id uuid;
 v_date date;v_month date;v_end date;v_day date;v_day_status text;v_paid_holiday boolean;v_absence numeric=0;v_units numeric;v_leave_units numeric;v_leave_pay text;
 v_lat numeric;v_lon numeric;v_accuracy numeric;v_distance double precision;v_days numeric;v_used numeric;v_amount bigint;v_remaining bigint;v_emi bigint;
 v_absence_deduction bigint;v_advance_total bigint=0;v_snapshot jsonb;v_before jsonb;v_repayments jsonb='[]'::jsonb;v_delivered integer;
BEGIN
 IF p_operation='submit_attendance_punch' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['branch_id','action','latitude','longitude','accuracy_m']);
   v_branch_id=(p_request->>'branch_id')::uuid;v_staff=p_actor;v_policy=private.rpc_policy('attendance');
   SELECT * INTO v_branch FROM public.branches WHERE id=v_branch_id AND is_active FOR SHARE;PERFORM private.rpc_require(FOUND,'branch_unavailable');
   PERFORM 1 FROM public.profiles WHERE id=v_staff FOR UPDATE;
   v_lat=(p_request->>'latitude')::numeric;v_lon=(p_request->>'longitude')::numeric;v_accuracy=(p_request->>'accuracy_m')::numeric;
   PERFORM private.rpc_require(v_lat BETWEEN -90 AND 90 AND v_lon BETWEEN -180 AND 180 AND v_accuracy>=0,'invalid_punch_location');
   PERFORM private.rpc_require((v_policy->>'max_accuracy_m')::numeric>0 AND (v_policy->>'max_accuracy_m')::numeric<'Infinity'::numeric AND (v_policy->>'geofence_radius_m')::numeric>0 AND (v_policy->>'geofence_radius_m')::numeric<'Infinity'::numeric AND (v_policy->>'max_shift_hours')::numeric>0 AND (v_policy->>'max_shift_hours')::numeric<'Infinity'::numeric,'policy_not_configured:attendance','55000');
   PERFORM private.rpc_require(v_accuracy<=(v_policy->>'max_accuracy_m')::numeric,'punch_location_not_accurate');
   v_distance=6371008.8*acos(least(1::double precision,greatest(-1::double precision,sin(radians(v_branch.latitude::double precision))*sin(radians(v_lat::double precision))+cos(radians(v_branch.latitude::double precision))*cos(radians(v_lat::double precision))*cos(radians((v_lon-v_branch.longitude)::double precision)))));
   PERFORM private.rpc_require(v_distance<=(v_policy->>'geofence_radius_m')::numeric,'punch_outside_branch_geofence');
   v_date=(now() AT TIME ZONE v_branch.timezone)::date;
   IF v_action='in' THEN
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.attendance_records WHERE staff_id=v_staff AND punch_in_at IS NOT NULL AND punch_out_at IS NULL),'open_punch_exists','23514');
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.leave_requests WHERE staff_id=v_staff AND status='approved' AND v_date BETWEEN starts_on AND ends_on),'approved_leave_conflict');
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.attendance_records WHERE staff_id=v_staff AND attendance_date=v_date),'attendance_day_exists');
     INSERT INTO public.attendance_records(staff_id,branch_id,attendance_date,day_status,source,punch_in_at,punch_in_latitude,punch_in_longitude,punch_in_accuracy_m,punch_in_request_id,recorded_by)
       VALUES(v_staff,v_branch_id,v_date,'present','punch',now(),v_lat,v_lon,v_accuracy,p_request_id,p_actor) RETURNING * INTO v_att;
   ELSIF v_action='out' THEN
     SELECT * INTO v_att FROM public.attendance_records WHERE staff_id=v_staff AND punch_in_at IS NOT NULL AND punch_out_at IS NULL FOR UPDATE;
     PERFORM private.rpc_require(FOUND AND v_att.branch_id=v_branch_id,'matching_open_punch_required');
     PERFORM private.rpc_require(now()>v_att.punch_in_at AND now()-v_att.punch_in_at<=make_interval(secs=>((v_policy->>'max_shift_hours')::numeric*3600)::integer),'punch_requires_manual_review');
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.salary_statements WHERE staff_id=v_staff AND pay_month=date_trunc('month',v_att.attendance_date)::date AND status IN ('published','paid')),'payroll_period_locked','55000');
     UPDATE public.attendance_records SET punch_out_at=now(),punch_out_latitude=v_lat,punch_out_longitude=v_lon,punch_out_accuracy_m=v_accuracy,punch_out_request_id=p_request_id,recorded_by=p_actor WHERE id=v_att.id RETURNING * INTO v_att;
   ELSE PERFORM private.rpc_require(false,'invalid_punch_action'); END IF;
   RETURN jsonb_build_object('attendance_id',v_att.id,'attendance_date',v_att.attendance_date,'version',v_att.version,'branch_id',v_att.branch_id);
 ELSIF p_operation='record_attendance_day' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['staff_id','branch_id','attendance_date','day_status','punch_in_at','punch_out_at','reason','expected_version']);
   v_staff=(p_request->>'staff_id')::uuid;v_branch_id=(p_request->>'branch_id')::uuid;v_reason=private.rpc_reason(p_request->>'reason');
   PERFORM 1 FROM public.profiles WHERE id=v_staff FOR UPDATE;SELECT * INTO v_branch FROM public.branches WHERE id=v_branch_id FOR SHARE;
   PERFORM private.rpc_require(private.is_active_staff(v_staff,v_branch_id),'active_branch_staff_required');
   v_date=(p_request->>'attendance_date')::date;v_day_status=p_request->>'day_status';
   PERFORM private.rpc_require(isfinite(v_date) AND v_date<=(now() AT TIME ZONE v_branch.timezone)::date AND v_day_status IN ('present','absent','half_day','leave'),'invalid_attendance_day');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.salary_statements WHERE staff_id=v_staff AND pay_month=date_trunc('month',v_date)::date AND status IN ('published','paid')),'payroll_period_locked','55000');
   PERFORM private.rpc_require((v_day_status='leave')=EXISTS(SELECT 1 FROM public.leave_requests WHERE staff_id=v_staff AND status='approved' AND v_date BETWEEN starts_on AND ends_on),'approved_leave_attendance_conflict');
   IF v_day_status IN ('present','half_day') THEN
     PERFORM private.rpc_require((p_request->>'punch_in_at')::timestamptz<(p_request->>'punch_out_at')::timestamptz AND ((p_request->>'punch_in_at')::timestamptz AT TIME ZONE v_branch.timezone)::date=v_date AND (p_request->>'punch_out_at')::timestamptz<=now(),'valid_completed_manual_shift_required');
   ELSE PERFORM private.rpc_require(p_request->>'punch_in_at' IS NULL AND p_request->>'punch_out_at' IS NULL,'absent_leave_days_cannot_invent_punches'); END IF;
   SELECT * INTO v_att FROM public.attendance_records WHERE staff_id=v_staff AND attendance_date=v_date FOR UPDATE;
   IF FOUND THEN
     PERFORM private.rpc_version((p_request->>'expected_version')::bigint,v_att.version);
     v_before=jsonb_build_object('day_status',v_att.day_status,'punch_in_at',v_att.punch_in_at,'punch_out_at',v_att.punch_out_at);
     PERFORM private.rpc_require(v_att.branch_id=v_branch_id,'attendance_branch_mismatch');
     UPDATE public.attendance_records SET day_status=v_day_status,source='manual',punch_in_at=CASE WHEN v_day_status IN ('present','half_day') THEN (p_request->>'punch_in_at')::timestamptz ELSE punch_in_at END,punch_out_at=CASE WHEN v_day_status IN ('present','half_day') THEN (p_request->>'punch_out_at')::timestamptz ELSE punch_out_at END,recorded_by=p_actor,correction_reason=v_reason WHERE id=v_att.id RETURNING * INTO v_att;
   ELSE
     PERFORM private.rpc_require(p_request->>'expected_version' IS NULL,'attendance_record_missing','40001');
     INSERT INTO public.attendance_records(staff_id,branch_id,attendance_date,day_status,source,punch_in_at,punch_out_at,recorded_by,correction_reason)
       VALUES(v_staff,v_branch_id,v_date,v_day_status,'manual',(p_request->>'punch_in_at')::timestamptz,(p_request->>'punch_out_at')::timestamptz,p_actor,v_reason) RETURNING * INTO v_att;
   END IF;
   INSERT INTO private.audit_events(actor_id,action,entity_type,entity_id,branch_id,module,reason,before_snapshot,after_snapshot,request_id)
     VALUES(p_actor,'attendance_corrected','attendance_records',v_att.id,v_branch_id,'staff',v_reason,v_before,jsonb_build_object('day_status',v_att.day_status,'punch_in_at',v_att.punch_in_at,'punch_out_at',v_att.punch_out_at),p_request_id);
   RETURN jsonb_build_object('attendance_id',v_att.id,'version',v_att.version,'branch_id',v_branch_id);
 ELSIF p_operation='review_leave_request' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['leave_request_id','action','reason','pay_treatment','expected_updated_at']);
   SELECT * INTO v_leave FROM public.leave_requests WHERE id=(p_request->>'leave_request_id')::uuid;
   PERFORM private.rpc_require(FOUND,'leave_request_unavailable','42501');
   PERFORM 1 FROM public.profiles WHERE id=v_leave.staff_id FOR UPDATE;
   SELECT * INTO v_leave FROM public.leave_requests WHERE id=v_leave.id FOR UPDATE;
   PERFORM private.rpc_require((p_request->>'expected_updated_at')::timestamptz=v_leave.updated_at,'stale_record_version','40001');v_reason=private.rpc_reason(p_request->>'reason');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.salary_statements s WHERE s.staff_id=v_leave.staff_id AND s.status IN ('published','paid') AND s.period_start<=v_leave.ends_on AND s.period_end>=v_leave.starts_on),'payroll_period_locked','55000');
   IF v_action='cancel' THEN
     PERFORM private.rpc_require(v_leave.status IN ('pending','approved'),'leave_not_cancellable');
     IF v_leave.staff_id=p_actor THEN PERFORM private.rpc_require(v_leave.status='pending','approved_leave_requires_staff_approval','42501'); END IF;
     UPDATE public.leave_requests SET status='cancelled',cancelled_by=p_actor,cancelled_at=now(),cancellation_reason=v_reason WHERE id=v_leave.id;
   ELSE
     PERFORM private.rpc_require(v_leave.status='pending' AND v_action IN ('approve','reject'),'invalid_leave_decision');
     PERFORM private.rpc_require(v_leave.staff_id<>p_actor,'self_approval_not_allowed','42501');
     IF v_action='approve' THEN
       v_leave_pay=p_request->>'pay_treatment';
       PERFORM private.rpc_require(v_leave_pay IN ('paid','unpaid'),'invalid_leave_pay_treatment');
       v_days=v_leave.ends_on-v_leave.starts_on+1;
       PERFORM private.rpc_require(v_leave.requested_days=v_days OR (v_days=1 AND v_leave.requested_days=0.5),'leave_day_count_mismatch');
       PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.attendance_records WHERE staff_id=v_leave.staff_id AND attendance_date BETWEEN v_leave.starts_on AND v_leave.ends_on AND day_status IN ('present','half_day')),'present_attendance_conflicts_with_leave');
     END IF;
     UPDATE public.leave_requests SET status=CASE v_action WHEN 'approve' THEN 'approved' ELSE 'rejected' END,
       pay_treatment=CASE WHEN v_action='approve' THEN v_leave_pay ELSE pay_treatment END,
       reviewed_by=p_actor,reviewed_at=now(),decision_reason=v_reason WHERE id=v_leave.id;
   END IF;
   RETURN jsonb_build_object('leave_request_id',v_leave.id,'status',CASE v_action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'cancelled' END,'branch_id',v_leave.branch_id);
 ELSIF p_operation='review_salary_advance' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['advance_id','action','approved_amount_paise','reason','disbursement_reference','disbursement_method','disbursement_date','disbursement_amount_paise','expected_updated_at']);
   SELECT * INTO v_advance FROM public.salary_advances WHERE id=(p_request->>'advance_id')::uuid;
   PERFORM 1 FROM public.profiles WHERE id=v_advance.staff_id FOR UPDATE;SELECT * INTO v_advance FROM public.salary_advances WHERE id=v_advance.id FOR UPDATE;
   PERFORM private.rpc_require((p_request->>'expected_updated_at')::timestamptz=v_advance.updated_at,'stale_record_version','40001');v_reason=private.rpc_reason(p_request->>'reason');
   PERFORM private.rpc_require(v_advance.staff_id<>p_actor,'self_approval_or_disbursement_not_allowed','42501');
   IF v_action='approve' THEN
     v_amount=(p_request->>'approved_amount_paise')::bigint;
     PERFORM private.rpc_require(v_advance.status='pending' AND v_amount>0 AND v_amount<=v_advance.requested_amount_paise AND v_advance.repayment_months>0,'advance_not_eligible_for_approval');
     UPDATE public.salary_advances SET status='approved',approved_amount_paise=v_amount,reviewed_by=p_actor,reviewed_at=now(),decision_reason=v_reason WHERE id=v_advance.id;
   ELSIF v_action='reject' THEN
     PERFORM private.rpc_require(v_advance.status='pending','advance_already_decided');UPDATE public.salary_advances SET status='rejected',reviewed_by=p_actor,reviewed_at=now(),decision_reason=v_reason WHERE id=v_advance.id;
   ELSIF v_action='disburse' THEN
     v_amount=(p_request->>'disbursement_amount_paise')::bigint;
     PERFORM private.rpc_require(v_advance.status='approved','approved_advance_required');
     PERFORM private.rpc_require(p_request->>'disbursement_method' IN ('cash','online'),'invalid_disbursement_method');
     v_date=(p_request->>'disbursement_date')::date;
     PERFORM private.rpc_require(isfinite(v_date) AND v_date<=(now() AT TIME ZONE 'Asia/Kolkata')::date,'invalid_disbursement_date');
     PERFORM private.rpc_require(v_amount>0 AND v_amount=v_advance.approved_amount_paise,'disbursement_must_match_approved_amount');
     UPDATE public.salary_advances SET status='disbursed',disbursed_at=now(),disbursement_reference=btrim(p_request->>'disbursement_reference'),disbursement_method=p_request->>'disbursement_method',disbursement_date=v_date,disbursement_amount_paise=v_amount WHERE id=v_advance.id;
   ELSE PERFORM private.rpc_require(false,'invalid_advance_action'); END IF;
   RETURN jsonb_build_object('advance_id',v_advance.id,'status',CASE v_action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'disbursed' END,'branch_id',v_advance.branch_id,'bank_transfer_performed',false);
 ELSIF p_operation='publish_salary_statement' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['staff_id','branch_id','pay_month','incentives_paise','attendance_bonus_paise','allowance_paise','pf_deduction_paise','manual_deduction_paise','reason','expected_updated_at']);
   v_staff=(p_request->>'staff_id')::uuid;v_branch_id=(p_request->>'branch_id')::uuid;v_month=(p_request->>'pay_month')::date;v_end=(v_month+interval '1 month')::date;
   PERFORM private.rpc_require(extract(day FROM v_month)=1,'pay_month_must_start_on_first');v_reason=private.rpc_reason(p_request->>'reason');v_policy=private.rpc_policy('payroll');
   PERFORM private.rpc_require(v_policy->>'absence_basis'='calendar_days' AND v_policy->>'rounding'='half_up_paise' AND v_policy->>'mid_month_terms'='reject' AND v_policy->>'unrecorded_days' IN ('ignore','reject')
      AND v_policy ?& ARRAY['paid_holiday_overrides_unpaid_leave','allow_current_month'] AND v_policy->>'advance_repayment'='equal_installments' AND v_policy->>'advance_first_deduction'='month_after_disbursement','policy_not_configured:payroll','55000');
   PERFORM private.rpc_require(private.rpc_policy('advances')->>'interest_bps'='0','unsupported_advance_interest_policy','55000');
   SELECT * INTO v_branch FROM public.branches WHERE id=v_branch_id FOR SHARE;
   PERFORM private.rpc_require(v_month<date_trunc('month',now() AT TIME ZONE v_branch.timezone)::date OR (v_policy->>'allow_current_month'='true' AND v_month=date_trunc('month',now() AT TIME ZONE v_branch.timezone)::date),'payroll_month_not_closed');
   PERFORM 1 FROM public.profiles WHERE id=v_staff FOR UPDATE;
   PERFORM private.rpc_require(private.is_active_staff(v_staff,v_branch_id),'active_branch_staff_required');
   PERFORM pg_advisory_xact_lock(hashtextextended('payroll:'||v_staff::text||':'||v_month::text,0));
   SELECT * INTO v_salary FROM public.salary_statements WHERE staff_id=v_staff AND pay_month=v_month FOR UPDATE;
   IF FOUND THEN PERFORM private.rpc_require(v_salary.status='draft' AND v_salary.branch_id=v_branch_id AND (p_request->>'expected_updated_at')::timestamptz=v_salary.updated_at,'salary_already_published_or_stale','40001'); END IF;
   SELECT * INTO v_terms FROM public.staff_terms WHERE staff_id=v_staff AND branch_id=v_branch_id AND employment_status='active' AND joined_on<=v_month
     AND effective_from<=(v_month::timestamp AT TIME ZONE v_branch.timezone) AND (effective_until IS NULL OR effective_until>=(v_end::timestamp AT TIME ZONE v_branch.timezone)) FOR SHARE;
   PERFORM private.rpc_require(FOUND AND v_terms.base_salary_paise IS NOT NULL,'full_month_employment_terms_required','55000');
   PERFORM 1 FROM public.attendance_records WHERE staff_id=v_staff AND attendance_date>=v_month AND attendance_date<v_end ORDER BY id FOR SHARE;
   PERFORM 1 FROM public.leave_requests WHERE staff_id=v_staff AND starts_on<v_end AND ends_on>=v_month ORDER BY id FOR SHARE;
   FOR v_day IN SELECT generate_series(v_month::timestamp,(v_end-1)::timestamp,interval '1 day')::date LOOP
     SELECT day_status INTO v_day_status FROM public.attendance_records WHERE staff_id=v_staff AND branch_id=v_branch_id AND attendance_date=v_day;
     SELECT pay_treatment,CASE WHEN starts_on=ends_on THEN requested_days ELSE 1 END INTO v_leave_pay,v_leave_units FROM public.leave_requests WHERE staff_id=v_staff AND status='approved' AND v_day BETWEEN starts_on AND ends_on;
     SELECT is_paid INTO v_paid_holiday FROM public.company_holidays WHERE holiday_date=v_day AND (branch_id IS NULL OR branch_id=v_branch_id) ORDER BY branch_id NULLS LAST LIMIT 1;
     v_units=CASE v_day_status WHEN 'absent' THEN 1 WHEN 'half_day' THEN 0.5 ELSE 0 END;
     IF v_leave_pay='unpaid' THEN v_units=greatest(v_units,v_leave_units); END IF;
     IF coalesce(v_paid_holiday,false) AND v_policy->>'paid_holiday_overrides_unpaid_leave'='true' THEN v_units=0; END IF;
     IF v_day_status IS NULL AND v_leave_pay IS NULL AND v_paid_holiday IS NULL THEN PERFORM private.rpc_require(v_policy->>'unrecorded_days'='ignore','payroll_attendance_incomplete','55000'); END IF;
     v_absence=v_absence+v_units;
   END LOOP;
   v_absence_deduction=round(v_terms.base_salary_paise::numeric*v_absence/(v_end-v_month))::bigint;
   v_snapshot=jsonb_build_object('policy',v_policy,'policy_source','organization_settings.business_policies.payroll','absence_days',v_absence,'calendar_days',v_end-v_month,'reason',v_reason,'employment_terms_id',v_terms.id);
   v_id=coalesce(v_salary.id,gen_random_uuid());
   FOR v_advance IN SELECT * FROM public.salary_advances WHERE staff_id=v_staff AND branch_id=v_branch_id AND status='disbursed' AND date_trunc('month',disbursed_at AT TIME ZONE v_branch.timezone)::date<v_month ORDER BY id FOR UPDATE LOOP
     SELECT v_advance.approved_amount_paise-coalesce(sum(CASE WHEN reverses_repayment_id IS NULL THEN amount_paise ELSE -amount_paise END),0) INTO v_remaining FROM public.salary_advance_repayments WHERE advance_id=v_advance.id;
     v_emi=least(v_remaining,ceil(v_advance.approved_amount_paise::numeric/v_advance.repayment_months)::bigint);
     IF v_emi>0 THEN v_advance_total=v_advance_total+v_emi;v_repayments=v_repayments||jsonb_build_array(jsonb_build_object('advance_id',v_advance.id,'amount_paise',v_emi)); END IF;
   END LOOP;
   PERFORM private.rpc_require((p_request->>'incentives_paise')::bigint>=0 AND (p_request->>'attendance_bonus_paise')::bigint>=0 AND (p_request->>'allowance_paise')::bigint>=0 AND (p_request->>'pf_deduction_paise')::bigint>=0 AND (p_request->>'manual_deduction_paise')::bigint>=0,'explicit_nonnegative_payroll_components_required');
   SELECT count(DISTINCT order_id) INTO v_delivered FROM public.order_fulfillments WHERE assigned_staff_id=v_staff AND branch_id=v_branch_id AND type='delivery' AND status='completed' AND completed_at>=(v_month::timestamp AT TIME ZONE v_branch.timezone) AND completed_at<(v_end::timestamp AT TIME ZONE v_branch.timezone);
   IF v_salary.id IS NULL THEN
     INSERT INTO public.salary_statements(id,staff_id,branch_id,employment_terms_id,pay_month,base_pay_paise,incentives_paise,attendance_bonus_paise,pf_deduction_paise,advance_deduction_paise,allowance_paise,manual_deduction_paise,absence_deduction_paise,delivered_order_count,calculation_snapshot)
       VALUES(v_id,v_staff,v_branch_id,v_terms.id,v_month,v_terms.base_salary_paise,(p_request->>'incentives_paise')::bigint,(p_request->>'attendance_bonus_paise')::bigint,(p_request->>'pf_deduction_paise')::bigint,v_advance_total,(p_request->>'allowance_paise')::bigint,(p_request->>'manual_deduction_paise')::bigint,v_absence_deduction,v_delivered,v_snapshot);
   ELSE
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.salary_advance_repayments WHERE salary_statement_id=v_id),'draft_has_existing_advance_deductions','55000');
     UPDATE public.salary_statements SET employment_terms_id=v_terms.id,base_pay_paise=v_terms.base_salary_paise,incentives_paise=(p_request->>'incentives_paise')::bigint,attendance_bonus_paise=(p_request->>'attendance_bonus_paise')::bigint,pf_deduction_paise=(p_request->>'pf_deduction_paise')::bigint,advance_deduction_paise=v_advance_total,allowance_paise=(p_request->>'allowance_paise')::bigint,manual_deduction_paise=(p_request->>'manual_deduction_paise')::bigint,absence_deduction_paise=v_absence_deduction,delivered_order_count=v_delivered,calculation_snapshot=v_snapshot WHERE id=v_id;
   END IF;
   FOR v_policy_type IN SELECT value FROM jsonb_array_elements(v_repayments) LOOP
     INSERT INTO public.salary_advance_repayments(advance_id,staff_id,branch_id,salary_statement_id,amount_paise,repaid_at,method,reference)
       VALUES((v_policy_type->>'advance_id')::uuid,v_staff,v_branch_id,v_id,(v_policy_type->>'amount_paise')::bigint,now(),'payroll',v_id::text);
     UPDATE public.salary_advances a SET status='settled' WHERE a.id=(v_policy_type->>'advance_id')::uuid AND a.approved_amount_paise=(SELECT coalesce(sum(CASE WHEN reverses_repayment_id IS NULL THEN amount_paise ELSE -amount_paise END),0) FROM public.salary_advance_repayments WHERE advance_id=a.id);
   END LOOP;
   UPDATE public.salary_statements SET status='published',published_by=p_actor,published_at=now() WHERE id=v_id RETURNING * INTO v_salary;
   RETURN jsonb_build_object('salary_statement_id',v_id,'status','published','net_pay_paise',v_salary.net_pay_paise,'advance_deduction_paise',v_advance_total,'absence_deduction_paise',v_absence_deduction,'branch_id',v_branch_id);
 ELSIF p_operation='record_salary_payout' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['salary_statement_id','method','reference','reason','expected_updated_at']);
   SELECT * INTO v_salary FROM public.salary_statements WHERE id=(p_request->>'salary_statement_id')::uuid;
   PERFORM 1 FROM public.profiles WHERE id=v_salary.staff_id FOR UPDATE;SELECT * INTO v_salary FROM public.salary_statements WHERE id=v_salary.id FOR UPDATE;
   PERFORM private.rpc_require(v_salary.status='published' AND (p_request->>'expected_updated_at')::timestamptz=v_salary.updated_at,'published_salary_required_or_stale','40001');
   PERFORM private.rpc_require(v_salary.net_pay_paise>0,'zero_net_salary_requires_approved_accounting_treatment','55000');
   PERFORM private.rpc_require(p_request->>'method' IN ('cash','upi','bank_transfer') AND length(btrim(p_request->>'reference')) BETWEEN 3 AND 120,'actual_salary_payment_reference_required');v_reason=private.rpc_reason(p_request->>'reason');
   UPDATE public.salary_statements SET status='paid',credited_at=now(),paid_by=p_actor,payment_reference=btrim(p_request->>'reference') WHERE id=v_salary.id;
   INSERT INTO public.expenses(branch_id,title,category,amount_paise,expense_date,payee_name,description,status,requested_by,reviewed_by,reviewed_at,paid_by,paid_at,payment_method,payment_reference,salary_statement_id)
     VALUES(v_salary.branch_id,'Salary '||v_salary.pay_month::text,'salary',v_salary.net_pay_paise,current_date,(SELECT full_name FROM public.profiles WHERE id=v_salary.staff_id),v_reason,'paid',p_actor,p_actor,now(),p_actor,now(),p_request->>'method',btrim(p_request->>'reference'),v_salary.id) RETURNING id INTO v_id;
   RETURN jsonb_build_object('salary_statement_id',v_salary.id,'expense_id',v_id,'status','paid','amount_paise',v_salary.net_pay_paise,'branch_id',v_salary.branch_id,'bank_transfer_performed',false);
 ELSIF p_operation='record_salary_advance_repayment' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['advance_id','action','amount_paise','method','reference','reason','repayment_id','expected_updated_at']);
   SELECT * INTO v_advance FROM public.salary_advances WHERE id=(p_request->>'advance_id')::uuid;
   PERFORM 1 FROM public.profiles WHERE id=v_advance.staff_id FOR UPDATE;SELECT * INTO v_advance FROM public.salary_advances WHERE id=v_advance.id FOR UPDATE;
   PERFORM private.rpc_require((p_request->>'expected_updated_at')::timestamptz=v_advance.updated_at,'stale_record_version','40001');v_reason=private.rpc_reason(p_request->>'reason');
   PERFORM private.rpc_require(v_advance.status IN ('disbursed','settled'),'disbursed_advance_required');
   IF v_action='reverse' THEN
     SELECT * INTO v_repayment FROM public.salary_advance_repayments WHERE id=(p_request->>'repayment_id')::uuid AND advance_id=v_advance.id FOR UPDATE;
     PERFORM private.rpc_require(FOUND AND v_repayment.salary_statement_id IS NULL AND v_repayment.reverses_repayment_id IS NULL,'standalone_repayment_required_for_reversal');
     PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.salary_advance_repayments WHERE reverses_repayment_id=v_repayment.id),'repayment_already_reversed');
     INSERT INTO public.salary_advance_repayments(advance_id,staff_id,branch_id,amount_paise,repaid_at,method,reference,reverses_repayment_id)
       VALUES(v_advance.id,v_advance.staff_id,v_advance.branch_id,v_repayment.amount_paise,now(),'reversal',v_reason,v_repayment.id) RETURNING id INTO v_id;
   ELSE
     PERFORM private.rpc_require(v_action='record' AND p_request->>'method' IN ('cash','bank_transfer') AND length(btrim(p_request->>'reference')) BETWEEN 3 AND 120,'invalid_advance_repayment');v_amount=(p_request->>'amount_paise')::bigint;
     SELECT v_advance.approved_amount_paise-coalesce(sum(CASE WHEN reverses_repayment_id IS NULL THEN amount_paise ELSE -amount_paise END),0) INTO v_remaining FROM public.salary_advance_repayments WHERE advance_id=v_advance.id;
     PERFORM private.rpc_require(v_amount>0 AND v_amount<=v_remaining,'repayment_exceeds_remaining_advance','23514');
     INSERT INTO public.salary_advance_repayments(advance_id,staff_id,branch_id,amount_paise,repaid_at,method,reference)
       VALUES(v_advance.id,v_advance.staff_id,v_advance.branch_id,v_amount,now(),p_request->>'method',btrim(p_request->>'reference')) RETURNING id INTO v_id;
   END IF;
   SELECT v_advance.approved_amount_paise-coalesce(sum(CASE WHEN reverses_repayment_id IS NULL THEN amount_paise ELSE -amount_paise END),0) INTO v_remaining FROM public.salary_advance_repayments WHERE advance_id=v_advance.id;
   UPDATE public.salary_advances SET status=CASE WHEN v_remaining=0 THEN 'settled' ELSE 'disbursed' END WHERE id=v_advance.id;
   RETURN jsonb_build_object('repayment_id',v_id,'advance_id',v_advance.id,'remaining_paise',v_remaining,'branch_id',v_advance.branch_id);
 END IF;
 PERFORM private.rpc_require(false,'unsupported_staff_operation');RETURN NULL;
END $function$;

-- Serialize leave review and salary publishing on the staff profile row. Charge
-- only approved unpaid leave days within this salary's exact date range.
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
  SELECT coalesce(sum(CASE WHEN l.requested_days=0.5 THEN 0.5 ELSE least(l.ends_on,v_salary.period_end)-greatest(l.starts_on,v_salary.period_start)+1 END),0)
    INTO v_unpaid_days
    FROM public.leave_requests l
    WHERE l.staff_id=v_salary.staff_id AND l.status='approved' AND l.pay_treatment='unpaid'
      AND l.starts_on<=v_salary.period_end AND l.ends_on>=v_salary.period_start;
  v_absence_deduction=round(v_salary.base_pay_paise::numeric*v_unpaid_days/(v_salary.period_end-v_salary.period_start+1))::bigint;
  PERFORM private.rpc_require(v_salary.net_pay_paise+v_salary.absence_deduction_paise-v_absence_deduction>0,'invalid_net_salary','23514');
  UPDATE public.salary_statements SET absence_deduction_paise=v_absence_deduction,
    status='published',published_by=v_actor,published_at=now() WHERE id=v_salary.id RETURNING * INTO v_salary;
  RETURN jsonb_build_object('salary_statement_id',v_salary.id,'status','published','net_pay_paise',v_salary.net_pay_paise,'absence_deduction_paise',v_absence_deduction);
END $function$;
