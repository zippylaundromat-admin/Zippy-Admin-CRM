-- Use the existing authenticated delivery ownership guard for rider cash
-- collection; do not grant riders broad payments permissions.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('private.rpc_authorize(text,jsonb,uuid)'::regprocedure);
  old_fragment text := $old$IF NOT (FOUND AND private.can_access_fulfillment(v_f.id,'manage')) THEN
         PERFORM private.rpc_permission(v_branch,'payments','manage');$old$;
  new_fragment text := $new$IF NOT (FOUND AND private.owns_pin_delivery(v_f)) THEN
         PERFORM private.rpc_permission(v_branch,'payments','manage');$new$;
BEGIN
  IF definition IS NULL OR strpos(definition,old_fragment)=0 THEN
    RAISE EXCEPTION 'Cash owner guard migration: authorization shape changed';
  END IF;
  EXECUTE replace(definition,old_fragment,new_fragment);
END
$migration$;

NOTIFY pgrst,'reload schema';
