-- Attendance settings already require the settings permission. Use that same
-- branch scope for rider-hour configuration instead of requiring Staff manage.
-- The rider list itself remains sourced from the RLS-protected staff directory.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $attendance_settings_scope$
DECLARE
  definition text := pg_get_functiondef('public.admin_attendance_settings(jsonb)'::regprocedure);
  staff_assignment_predicate text := 'private.has_permission(a.branch_id,''staff'',''manage'',''admin'')';
  staff_directory_predicate text := 'private.has_permission(b.id,''staff'',''manage'',''admin'')';
BEGIN
  IF definition IS NULL
    OR strpos(definition, staff_assignment_predicate) = 0
    OR strpos(definition, staff_directory_predicate) = 0 THEN
    RAISE EXCEPTION 'Attendance settings migration guard: active RPC differs from reviewed version';
  END IF;

  definition := replace(definition, staff_assignment_predicate,
    'private.has_permission(a.branch_id,''settings'',''manage'',''admin'')');
  definition := replace(definition, staff_directory_predicate,
    'private.has_permission(b.id,''settings'',''view'',''admin'')');
  EXECUTE definition;
END
$attendance_settings_scope$;

NOTIFY pgrst, 'reload schema';
COMMIT;
