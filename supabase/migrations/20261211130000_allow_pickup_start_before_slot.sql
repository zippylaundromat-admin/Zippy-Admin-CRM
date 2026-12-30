-- Pickup departures may start before the appointment. Preserve every other
-- fulfillment transition, including the scheduled start gate for delivery.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure);
  previous text := $old$v_f.status='accepted' AND v_f.scheduled_start<=now(),'route_not_ready_to_start'$old$;
  replacement text := $new$v_f.status='accepted' AND (v_f.type='pickup' OR v_f.scheduled_start<=now()),'route_not_ready_to_start'$new$;
BEGIN
  IF (length(definition)-length(replace(definition,previous,'')))/length(previous)<>1 THEN
    RAISE EXCEPTION 'Unexpected fulfillment start rule';
  END IF;
  EXECUTE replace(definition,previous,replacement);
END;
$migration$;
