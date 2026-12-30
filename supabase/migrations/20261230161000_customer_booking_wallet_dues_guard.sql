-- Match the existing wallet RPC's zero-dues requirement, including adjustments.
DO $migration$
DECLARE v_definition text;
BEGIN
  SELECT pg_get_functiondef('public.place_order(jsonb,uuid)'::regprocedure)
    INTO v_definition;
  IF position('HAVING sum(amount_paise) > 0' in v_definition) = 0 THEN
    RAISE EXCEPTION 'unexpected_place_order_definition';
  END IF;
  EXECUTE replace(v_definition,
                  'HAVING sum(amount_paise) > 0',
                  'HAVING sum(amount_paise) <> 0');
END
$migration$;
