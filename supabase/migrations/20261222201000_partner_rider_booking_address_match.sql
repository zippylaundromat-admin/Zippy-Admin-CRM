-- Qualify the form value in the saved-address lookup to avoid PL/pgSQL
-- interpreting address_line as both a variable and a table column.
DO $$
DECLARE definition text := pg_get_functiondef('public.partner_create_booking(jsonb,uuid)'::regprocedure);
BEGIN
  IF (length(definition)-length(replace(definition,'a.address_line=address_line','')))
      / length('a.address_line=address_line') <> 1 THEN
    RAISE EXCEPTION 'Unexpected partner booking definition';
  END IF;
  EXECUTE replace(definition,'a.address_line=address_line',
    'a.address_line=btrim(p_request->>''address'')');
END;
$$;
NOTIFY pgrst, 'reload schema';
