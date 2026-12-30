-- Cancelling approved paid leave does not change an admin-period salary
-- calculation: paid leave contributes no absence deduction. Keep the payroll
-- lock for unpaid leave and non-admin payroll sources whose impact is unknown.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $paid_leave_cancellation_lock$
DECLARE
  definition text := pg_get_functiondef('private.rpc_staff(text,jsonb,uuid,uuid)'::regprocedure);
  old_guard text := $old$
       AND (v_action IS DISTINCT FROM 'approve'
         OR (p_request->>'pay_treatment') IS DISTINCT FROM 'paid'
         OR (s.calculation_snapshot->>'source') IS DISTINCT FROM 'admin_period')$old$;
  new_guard text := $new$
       AND NOT (v_action='cancel' AND v_leave.status='approved' AND v_leave.pay_treatment='paid'
         AND (s.calculation_snapshot->>'source')='admin_period')
       AND (v_action IS DISTINCT FROM 'approve'
         OR (p_request->>'pay_treatment') IS DISTINCT FROM 'paid'
         OR (s.calculation_snapshot->>'source') IS DISTINCT FROM 'admin_period')$new$;
BEGIN
  IF definition IS NULL OR strpos(definition, old_guard)=0
    OR strpos(definition, 'UPDATE public.leave_requests SET status=''cancelled'',cancelled_by=p_actor')=0
    OR strpos(definition, 'v_leave.pay_treatment=''paid''')>0 THEN
    RAISE EXCEPTION 'Paid leave cancellation migration guard: active staff RPC differs from reviewed version';
  END IF;
  definition := replace(definition, old_guard, new_guard);
  EXECUTE definition;
END
$paid_leave_cancellation_lock$;

NOTIFY pgrst, 'reload schema';
COMMIT;
