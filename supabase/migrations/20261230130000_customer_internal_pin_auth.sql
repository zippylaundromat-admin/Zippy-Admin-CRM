-- Narrow rate-limit gate for the Customer App's internal test PIN endpoint.
-- Reuses the existing private rider PIN attempt counter; creates no table and
-- exposes no direct access to authenticated or anonymous clients.
CREATE FUNCTION public.customer_internal_pin_rate_limit(p_phone_bucket text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required.' USING ERRCODE = '42501';
  END IF;
  IF p_phone_bucket IS NULL OR p_phone_bucket !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid rate-limit bucket.' USING ERRCODE = '22023';
  END IF;
  RETURN private.take_rider_pin_attempt(
    'customer-internal:' || p_phone_bucket,
    5,
    interval '15 minutes'
  );
END;
$$;
REVOKE ALL ON FUNCTION public.customer_internal_pin_rate_limit(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_internal_pin_rate_limit(text)
  TO service_role;
