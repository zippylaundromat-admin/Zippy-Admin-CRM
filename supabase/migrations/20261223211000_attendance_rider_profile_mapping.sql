-- Resolve PIN roster entries to their existing rider profile in the attendance
-- settings response. Keep Staff Management's SECURITY INVOKER RPC unchanged.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $attendance_rider_profile_mapping$
DECLARE
  definition text := pg_get_functiondef('public.admin_attendance_settings(jsonb)'::regprocedure);
  old_id_expression text := $old_id$'id',d.payload->>'profile_id'$old_id$;
  old_branch_join text := $old_join$JOIN public.branches b ON b.id=(d.payload->>'branch_id')::uuid$old_join$;
  old_profile_filter text := $old_filter$d.payload->>'profile_id' IS NOT NULL
        AND private.has_permission(b.id,'settings','view','admin')$old_filter$;
BEGIN
  IF definition IS NULL
    OR strpos(definition, old_id_expression) = 0
    OR strpos(definition, old_branch_join) = 0
    OR strpos(definition, old_profile_filter) = 0 THEN
    RAISE EXCEPTION 'Attendance rider mapping guard: active settings RPC differs from reviewed version';
  END IF;

  definition := replace(definition, old_id_expression,
    $new_id$'id',coalesce(d.payload->>'profile_id',pin.profile_id::text)$new_id$);
  definition := replace(definition, old_branch_join,
    $new_join$JOIN public.branches b ON b.id=(d.payload->>'branch_id')::uuid
      LEFT JOIN private.rider_pin_credentials pin ON pin.roster_id=(d.payload->>'id')::uuid$new_join$);
  definition := replace(definition, old_profile_filter,
    $new_filter$coalesce(d.payload->>'profile_id',pin.profile_id::text) IS NOT NULL
        AND private.has_permission(b.id,'settings','view','admin')
        AND private.has_permission(b.id,'staff','view','admin')$new_filter$);
  EXECUTE definition;
END
$attendance_rider_profile_mapping$;

NOTIFY pgrst, 'reload schema';
COMMIT;
