-- Let the Customer App reject a registered Rider before requesting a paid SMS.
-- The check reveals only Rider eligibility and reuses the existing private
-- attempt counter. The signed SMS hook independently enforces the same rule.
CREATE FUNCTION public.customer_otp_rider_number(p_phone text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_phone IS NULL OR p_phone !~ '^\+91[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION 'invalid_customer_phone' USING ERRCODE = '22023';
  END IF;
  IF NOT private.take_rider_pin_attempt(
    'customer-otp-eligibility:' || md5(p_phone), 10, interval '15 minutes'
  ) THEN
    RAISE EXCEPTION 'customer_otp_check_rate_limited' USING ERRCODE = '42900';
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.role_assignments a ON a.profile_id = p.id
    JOIN public.roles r ON r.id = a.role_id
    WHERE p.phone_e164 = p_phone AND r.code = 'rider'
  );
END $$;

REVOKE ALL ON FUNCTION public.customer_otp_rider_number(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.customer_otp_rider_number(text) TO anon, authenticated;
