-- Multiple punch sessions can share one attendance date; payroll must resolve
-- their day status deterministically while retaining the existing deductions.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $attendance_payroll$
DECLARE
  definition text := pg_get_functiondef('private.rpc_staff(text,jsonb,uuid,uuid)'::regprocedure);
  old_day_lookup text := 'SELECT day_status INTO v_day_status FROM public.attendance_records WHERE staff_id=v_staff AND branch_id=v_branch_id AND attendance_date=v_day;';
  new_day_lookup text := 'SELECT CASE WHEN count(*)=0 THEN NULL WHEN bool_or(day_status=''present'') THEN ''present'' WHEN bool_or(day_status=''half_day'') THEN ''half_day'' WHEN bool_or(day_status=''leave'') THEN ''leave'' ELSE ''absent'' END INTO v_day_status FROM public.attendance_records WHERE staff_id=v_staff AND branch_id=v_branch_id AND attendance_date=v_day;';
BEGIN
  IF definition IS NULL OR strpos(definition,old_day_lookup)=0 THEN
    RAISE EXCEPTION 'Attendance payroll migration guard: day status lookup changed';
  END IF;
  definition := replace(definition,old_day_lookup,new_day_lookup);
  EXECUTE definition;
END
$attendance_payroll$;

NOTIFY pgrst,'reload schema';
COMMIT;
