-- Fix the boolean guard so Both may defer its delivery slot while Drop still requires one.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';

DO $crm_slot_guard$
DECLARE
  definition text;
  old_guard text := $old$    PERFORM private.rpc_require(mode='drop' AND delivery_slot IS NOT NULL,'no_delivery_booking_slot','22023');$old$;
  new_guard text := $new$    PERFORM private.rpc_require(mode<>'drop' OR delivery_slot IS NOT NULL,'no_delivery_booking_slot','22023');$new$;
BEGIN
  SELECT pg_get_functiondef('public.crm_assign_rider(jsonb,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition,old_guard)=0 THEN
    RAISE EXCEPTION 'CRM slot guard migration: crm_assign_rider changed';
  END IF;
  definition:=replace(definition,old_guard,new_guard);
  EXECUTE definition;
END
$crm_slot_guard$;

NOTIFY pgrst,'reload schema';
