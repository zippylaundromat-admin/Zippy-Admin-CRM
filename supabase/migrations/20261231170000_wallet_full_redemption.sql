-- Full Customer wallet redemption is available at every branch. The existing
-- atomic place_order RPC still limits the debit to available wallet and order
-- balance, uses its existing idempotency key, and keeps the branch dues rule.
ALTER TABLE public.branches
  ALTER COLUMN payment_policy SET DEFAULT
    '{"cash_enabled":true,"cash_at_store_enabled":true,"cash_on_delivery_enabled":true,"online_enabled":false,"wallet_enabled":true,"wallet_percent_bps":10000,"wallet_minimum_balance_paise":0,"wallet_minimum_order_paise":0,"clear_dues_before_wallet":true}'::jsonb;

CREATE OR REPLACE FUNCTION private.enforce_full_branch_wallet_policy()
RETURNS trigger
LANGUAGE plpgsql
SET search_path=''
AS $$
DECLARE
  v_policy jsonb := coalesce(NEW.payment_policy, '{}'::jsonb);
  v_clear_dues jsonb;
BEGIN
  v_clear_dues := CASE
    WHEN jsonb_typeof(v_policy->'clear_dues_before_wallet') = 'boolean'
      THEN v_policy->'clear_dues_before_wallet'
    ELSE 'true'::jsonb
  END;

  NEW.payment_policy := v_policy || jsonb_build_object(
    'wallet_enabled', true,
    'wallet_percent_bps', 10000,
    'wallet_minimum_balance_paise', 0,
    'wallet_minimum_order_paise', 0,
    'clear_dues_before_wallet', v_clear_dues
  );
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION private.enforce_full_branch_wallet_policy()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS branches_full_wallet_policy_insert ON public.branches;
CREATE TRIGGER branches_full_wallet_policy_insert
  BEFORE INSERT ON public.branches
  FOR EACH ROW EXECUTE FUNCTION private.enforce_full_branch_wallet_policy();

DROP TRIGGER IF EXISTS branches_full_wallet_policy_update ON public.branches;
CREATE TRIGGER branches_full_wallet_policy_update
  BEFORE UPDATE OF payment_policy ON public.branches
  FOR EACH ROW EXECUTE FUNCTION private.enforce_full_branch_wallet_policy();

-- Preserve every other branch payment setting and each explicitly configured
-- clear_dues_before_wallet value while enabling full wallet redemption.
UPDATE public.branches
SET payment_policy = coalesce(payment_policy, '{}'::jsonb) || jsonb_build_object(
  'wallet_enabled', true,
  'wallet_percent_bps', 10000,
  'wallet_minimum_balance_paise', 0,
  'wallet_minimum_order_paise', 0,
  'clear_dues_before_wallet', CASE
    WHEN jsonb_typeof(payment_policy->'clear_dues_before_wallet') = 'boolean'
      THEN payment_policy->'clear_dues_before_wallet'
    ELSE 'true'::jsonb
  END
);

-- The Customer App parses the *_bps and *_paise keys. Keep the older aliases
-- in this response for compatibility while returning the configured limits.
CREATE OR REPLACE FUNCTION public.customer_service_branches(
  p_latitude double precision DEFAULT NULL,
  p_longitude double precision DEFAULT NULL,
  p_city_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_has_point boolean := p_latitude IS NOT NULL OR p_longitude IS NOT NULL;
BEGIN
  IF v_has_point AND (p_latitude IS NULL OR p_longitude IS NULL
    OR p_latitude NOT BETWEEN -90 AND 90 OR p_longitude NOT BETWEEN -180 AND 180) THEN
    RAISE EXCEPTION 'Invalid location coordinates' USING ERRCODE='22023';
  END IF;

  RETURN (
    WITH candidates AS (
      SELECT b.id,b.code,b.name,b.city_id,c.name AS city,c.state,
        b.area,b.address,b.phone_e164,b.latitude,b.longitude,
        b.service_radius_km,b.opening_hours,
        jsonb_build_object(
          'online_enabled',coalesce((b.payment_policy->>'online_enabled')::boolean,false),
          'cash_on_delivery_enabled',coalesce((b.payment_policy->>'cash_on_delivery_enabled')::boolean,true),
          'cash_at_store_enabled',coalesce((b.payment_policy->>'cash_at_store_enabled')::boolean,true),
          'wallet_enabled',coalesce((b.payment_policy->>'wallet_enabled')::boolean,true),
          'wallet_percent_bps',coalesce((b.payment_policy->>'wallet_percent_bps')::integer,10000),
          'wallet_minimum_balance_paise',coalesce((b.payment_policy->>'wallet_minimum_balance_paise')::bigint,0),
          'wallet_minimum_order_paise',coalesce((b.payment_policy->>'wallet_minimum_order_paise')::bigint,0),
          'wallet_percent',100,
          'wallet_minimum',0,
          'clear_dues_before_wallet',coalesce((b.payment_policy->>'clear_dues_before_wallet')::boolean,true)
        ) AS payment_policy,
        CASE WHEN v_has_point AND b.latitude IS NOT NULL AND b.longitude IS NOT NULL
          THEN extensions.st_distance(
            extensions.st_setsrid(extensions.st_makepoint(b.longitude,b.latitude),4326)::extensions.geography,
            extensions.st_setsrid(extensions.st_makepoint(p_longitude,p_latitude),4326)::extensions.geography
          ) ELSE NULL END AS distance_m
      FROM public.branches b
      JOIN public.cities c ON c.id=b.city_id
      WHERE b.is_active AND c.is_active AND (p_city_id IS NULL OR b.city_id=p_city_id)
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id',id,'code',code,'name',name,'city_id',city_id,'city',city,'state',state,
      'area',area,'address',address,'phone_e164',phone_e164,
      'latitude',latitude,'longitude',longitude,
      'service_radius_km',service_radius_km,'opening_hours',opening_hours,
      'payment_policy',payment_policy,
      'distance_m',distance_m,
      'eligible',CASE WHEN NOT v_has_point THEN true
        ELSE distance_m IS NOT NULL AND distance_m <= service_radius_km*1000 END
    ) ORDER BY distance_m NULLS LAST,name,id),'[]'::jsonb)
    FROM candidates
  );
END $$;

NOTIFY pgrst,'reload schema';
