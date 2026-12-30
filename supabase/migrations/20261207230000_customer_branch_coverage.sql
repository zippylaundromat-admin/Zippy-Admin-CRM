-- Public branch discovery is limited to fields required by the Customer App.
-- Distance and eligibility are calculated by PostGIS from the submitted point.
CREATE OR REPLACE FUNCTION public.customer_service_cities() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',c.id,'name',c.name,'state',c.state,'state_code',c.state_code,
    'country_code',c.country_code
  ) ORDER BY c.name,c.state,c.id),'[]'::jsonb)
  FROM public.cities c
  WHERE c.is_active AND EXISTS (
    SELECT 1 FROM public.branches b
    WHERE b.city_id=c.id AND b.is_active
  );
$$;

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
          'wallet_enabled',coalesce((b.payment_policy->>'wallet_enabled')::boolean,false),
          'wallet_percent',coalesce((b.payment_policy->>'wallet_percent')::integer,50),
          'wallet_minimum',coalesce((b.payment_policy->>'wallet_minimum')::integer,100),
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

CREATE OR REPLACE FUNCTION public.customer_booking_coverage(
  p_branch_id uuid,p_latitude double precision,p_longitude double precision
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_branch public.branches%ROWTYPE; v_distance_m double precision;
BEGIN
  IF p_branch_id IS NULL OR p_latitude IS NULL OR p_longitude IS NULL
    OR p_latitude NOT BETWEEN -90 AND 90 OR p_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Branch and valid address coordinates are required' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_branch FROM public.branches b
  WHERE b.id=p_branch_id AND b.is_active AND b.latitude IS NOT NULL AND b.longitude IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Branch unavailable' USING ERRCODE='55000'; END IF;
  v_distance_m=extensions.st_distance(
    extensions.st_setsrid(extensions.st_makepoint(v_branch.longitude,v_branch.latitude),4326)::extensions.geography,
    extensions.st_setsrid(extensions.st_makepoint(p_longitude,p_latitude),4326)::extensions.geography
  );
  RETURN jsonb_build_object(
    'branch_id',v_branch.id,'distance_m',v_distance_m,
    'service_radius_km',v_branch.service_radius_km,
    'eligible',v_distance_m<=v_branch.service_radius_km*1000
  );
END $$;

-- Enforce radius coverage on actual doorstep order inserts, independently of
-- the Customer App's display-time eligibility check. Historical rows are not
-- updated or revalidated.
CREATE OR REPLACE FUNCTION private.enforce_order_branch_radius() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_branch public.branches%ROWTYPE; v_lat double precision; v_lon double precision;
  v_address jsonb; v_distance_m double precision;
BEGIN
  IF NEW.handover_mode IS DISTINCT FROM 'doorstep' THEN RETURN NEW; END IF;
  v_address=coalesce(NEW.pickup_address_snapshot,NEW.delivery_address_snapshot);
  BEGIN
    v_lat=nullif(v_address->>'latitude','')::double precision;
    v_lon=nullif(v_address->>'longitude','')::double precision;
  EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
    RAISE EXCEPTION 'Address must have valid map coordinates' USING ERRCODE='23514';
  END;
  IF v_lat IS NULL OR v_lon IS NULL
    OR v_lat NOT BETWEEN -90 AND 90 OR v_lon NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Address must have valid map coordinates' USING ERRCODE='23514';
  END IF;
  SELECT * INTO v_branch FROM public.branches b
  WHERE b.id=NEW.branch_id AND b.is_active AND b.latitude IS NOT NULL AND b.longitude IS NOT NULL
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Branch unavailable for doorstep pickup' USING ERRCODE='55000'; END IF;
  v_distance_m=extensions.st_distance(
    extensions.st_setsrid(extensions.st_makepoint(v_branch.longitude,v_branch.latitude),4326)::extensions.geography,
    extensions.st_setsrid(extensions.st_makepoint(v_lon,v_lat),4326)::extensions.geography
  );
  IF v_distance_m>v_branch.service_radius_km*1000 THEN
    RAISE EXCEPTION 'Address is outside this branch service radius' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS enforce_order_branch_radius ON public.orders;
CREATE TRIGGER enforce_order_branch_radius
  BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION private.enforce_order_branch_radius();

REVOKE ALL ON FUNCTION public.customer_service_cities(),
  public.customer_service_branches(double precision,double precision,uuid),
  public.customer_booking_coverage(uuid,double precision,double precision)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.customer_service_cities(),
  public.customer_service_branches(double precision,double precision,uuid),
  public.customer_booking_coverage(uuid,double precision,double precision)
  TO anon,authenticated;
REVOKE ALL ON FUNCTION private.enforce_order_branch_radius() FROM PUBLIC,anon,authenticated;
NOTIFY pgrst,'reload schema';
