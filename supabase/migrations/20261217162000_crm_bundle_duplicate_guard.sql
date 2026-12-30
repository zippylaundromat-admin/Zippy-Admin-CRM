-- A completed leg is still a historical assignment. Do not create a second
-- pickup/drop pair when CRM requests the atomic Both mode.
DO $guard$
DECLARE
  definition text;
  old_clause text := $old$AND f.status IN ('pending','accepted','on_the_way','arrived','customer_handover')$old$;
  new_clause text := $new$AND f.status NOT IN ('cancelled','rejected','failed','rescheduled')$new$;
BEGIN
  SELECT pg_get_functiondef('public.crm_assign_rider(jsonb,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_clause)=0 THEN
    RAISE EXCEPTION 'CRM migration guard: bundle duplicate check changed';
  END IF;
  EXECUTE replace(definition,old_clause,new_clause);
END
$guard$;
