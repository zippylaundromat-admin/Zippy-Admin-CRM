-- Expose the fulfillment version to Partner App routes for optimistic RPC writes.
-- Security, rider scope and the existing assignment snapshot shape are preserved.
DO $migration$
DECLARE
  definition text;
  old_fragment text := $old$'assignment_version',f.assignment_version$old$;
  new_fragment text := $new$'assignment_version',f.assignment_version,'version',f.version$new$;
BEGIN
  SELECT pg_get_functiondef('public.partner_assignment_snapshot()'::regprocedure)
    INTO definition;
  IF definition IS NULL OR strpos(definition, old_fragment)=0 THEN
    RAISE EXCEPTION 'Partner snapshot migration guard: function shape changed';
  END IF;
  EXECUTE replace(definition, old_fragment, new_fragment);
END
$migration$;

NOTIFY pgrst,'reload schema';
