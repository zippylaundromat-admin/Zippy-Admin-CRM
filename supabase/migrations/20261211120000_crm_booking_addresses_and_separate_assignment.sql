-- Booking and dispatch are separate CRM permissions.
DO $migration$
DECLARE
  request_def text := pg_get_functiondef('private.crm_booking_request(jsonb,timestamptz)'::regprocedure);
  create_def text := pg_get_functiondef('public.crm_create_booking(jsonb,timestamptz,uuid,text,uuid)'::regprocedure);
  request_gate text := $old$  IF mode='doorstep' THEN
    PERFORM private.rpc_require(private.crm_delivery_branch_allowed(branch,'manage'),'crm_delivery_permission_required','42501');
  END IF;
$old$;
  rider_gate text := $old$  IF p_order->>'handover_mode'='doorstep' THEN
    PERFORM private.rpc_require(p_rider IS NOT NULL AND private.active_pin_rider(p_rider,branch),
      'choose_active_rider_in_branch','42501');
  ELSE
    PERFORM private.rpc_require(p_rider IS NULL,'counter_booking_has_no_rider');
  END IF;$old$;
BEGIN
  IF (length(request_def)-length(replace(request_def,request_gate,'')))/length(request_gate)<>1
    OR (length(create_def)-length(replace(create_def,rider_gate,'')))/length(rider_gate)<>1 THEN
    RAISE EXCEPTION 'Unexpected CRM booking definition';
  END IF;
  EXECUTE replace(request_def,request_gate,'');
  EXECUTE replace(create_def,rider_gate,$new$  PERFORM private.rpc_require(p_rider IS NULL,'assign_rider_after_booking');$new$);
END;
$migration$;

CREATE FUNCTION public.crm_place_booking(p_order jsonb,p_appointment timestamptz,p_price_token text,p_request_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT public.crm_create_booking(p_order,p_appointment,NULL::uuid,p_price_token,p_request_id);
$$;
REVOKE ALL ON FUNCTION public.crm_place_booking(jsonb,timestamptz,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.crm_place_booking(jsonb,timestamptz,text,uuid) TO authenticated;

CREATE FUNCTION private.crm_booking_customer_allowed(p_branch uuid,p_customer uuid,p_action text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT private.crm_order_branch_allowed(p_branch,'orders','manage')
    AND private.crm_order_branch_allowed(p_branch,'customers',p_action)
    AND EXISTS (SELECT 1 FROM public.customer_branches a JOIN public.profiles p ON p.id=a.customer_id
      JOIN public.branches b ON b.id=a.branch_id
      WHERE a.branch_id=p_branch AND a.customer_id=p_customer AND a.status='active'
        AND b.is_active AND p.status='active' AND p.user_type='customer' AND p.merged_into_profile_id IS NULL);
$$;

CREATE FUNCTION private.crm_booking_address(a public.customer_addresses) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('id',a.id,'label',a.label,'recipient',a.recipient_name,'phone',a.phone_e164,
    'street',concat_ws(', ',nullif(a.address_line,''),nullif(a.building,''),nullif(a.street,'')),
    'locality',a.locality,'city',a.city,'state',a.state,'pincode',a.postal_code,
    'landmark',coalesce(a.landmark,''),'latitude',a.latitude,'longitude',a.longitude,'isDefault',a.is_default);
$$;

CREATE FUNCTION public.crm_booking_addresses(p_branch uuid,p_customer uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM private.rpc_require(private.crm_booking_customer_allowed(p_branch,p_customer,'view'),
    'customer_not_active_in_branch','42501');
  RETURN coalesce((SELECT jsonb_agg(private.crm_booking_address(a) ORDER BY a.is_default DESC,a.created_at,a.id)
    FROM public.customer_addresses a WHERE a.customer_id=p_customer AND a.archived_at IS NULL),'[]'::jsonb);
END;
$$;

CREATE FUNCTION public.crm_save_booking_address(p_branch uuid,p_customer uuid,p_id uuid,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  actor uuid := private.current_profile_id();
  a public.customer_addresses%ROWTYPE;
  result public.customer_addresses%ROWTYPE;
BEGIN
  PERFORM private.rpc_require(actor IS NOT NULL AND p_id IS NOT NULL
    AND private.crm_booking_customer_allowed(p_branch,p_customer,'manage'),
    'customer_address_access_denied','42501');
  PERFORM private.rpc_keys(p_data,ARRAY['label','recipient_name','phone_e164','address_line','locality','city','state',
    'postal_code','landmark','latitude','longitude']);
  a := jsonb_populate_record(NULL::public.customer_addresses,p_data);
  PERFORM private.rpc_require(length(btrim(a.label)) BETWEEN 1 AND 40
    AND length(btrim(a.recipient_name)) BETWEEN 2 AND 80
    AND a.phone_e164 ~ '^\+[1-9][0-9]{7,14}$'
    AND length(btrim(a.address_line)) BETWEEN 8 AND 300
    AND length(btrim(a.locality)) BETWEEN 1 AND 80
    AND length(btrim(a.city)) BETWEEN 1 AND 80 AND length(btrim(a.state)) BETWEEN 1 AND 80
    AND a.postal_code ~ '^[1-9][0-9]{5}$' AND length(coalesce(a.landmark,''))<=100
    AND a.latitude BETWEEN -90 AND 90 AND a.longitude BETWEEN -180 AND 180,'incomplete_booking_address');
  -- Use the same postcode or geofence predicate as the authoritative booking quote.
  PERFORM private.rpc_require(EXISTS (SELECT 1 FROM public.branch_service_areas s
    WHERE s.branch_id=p_branch AND s.is_active AND (a.postal_code=ANY(s.postal_codes)
      OR (s.boundary IS NOT NULL AND extensions.st_covers(s.boundary,
        extensions.st_setsrid(extensions.st_makepoint(a.longitude,a.latitude),4326)::extensions.geography)))),
    'address_outside_service_area');
  PERFORM 1 FROM public.profiles WHERE id=p_customer FOR UPDATE;
  INSERT INTO public.customer_addresses(id,customer_id,label,recipient_name,phone_e164,address_line,locality,city,state,
    postal_code,country_code,landmark,latitude,longitude,is_default,created_by,updated_by)
  VALUES(p_id,p_customer,btrim(a.label),btrim(a.recipient_name),a.phone_e164,btrim(a.address_line),btrim(a.locality),btrim(a.city),btrim(a.state),
    a.postal_code,'IN',nullif(btrim(a.landmark),''),a.latitude,a.longitude,
    NOT EXISTS (SELECT 1 FROM public.customer_addresses old WHERE old.customer_id=p_customer
      AND old.is_default AND old.archived_at IS NULL),actor,actor)
  ON CONFLICT (id) DO UPDATE SET label=EXCLUDED.label,recipient_name=EXCLUDED.recipient_name,phone_e164=EXCLUDED.phone_e164,
    address_line=EXCLUDED.address_line,building='',street='',locality=EXCLUDED.locality,city=EXCLUDED.city,
    state=EXCLUDED.state,postal_code=EXCLUDED.postal_code,landmark=EXCLUDED.landmark,latitude=EXCLUDED.latitude,
    longitude=EXCLUDED.longitude,updated_by=EXCLUDED.updated_by
  WHERE customer_addresses.customer_id=p_customer AND customer_addresses.archived_at IS NULL
    AND customer_addresses.country_code='IN'
  RETURNING * INTO result;
  PERFORM private.rpc_require(FOUND,'customer_address_access_denied','42501');
  RETURN private.crm_booking_address(result);
END;
$$;
REVOKE ALL ON FUNCTION private.crm_booking_customer_allowed(uuid,uuid,text),
  private.crm_booking_address(public.customer_addresses) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.crm_booking_addresses(uuid,uuid),
  public.crm_save_booking_address(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.crm_booking_addresses(uuid,uuid),
  public.crm_save_booking_address(uuid,uuid,uuid,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
