-- Rider bookings use the existing customer, service, order and fulfillment records.
-- These functions never grant the rider a CRM role or direct table write access.
CREATE FUNCTION public.partner_booking_services(p_branch_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.rpc_require(public.partner_crm_order_access(p_branch_id),
    'rider_order_access_required', '42501');
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,
      'unit',s.billing_unit,'rate_paise',s.unit_price_paise,
      'minimum_quantity',s.minimum_quantity,'tax_rate_bps',s.tax_rate_bps)
      ORDER BY s.category,s.name,s.id)
    FROM public.services s WHERE s.is_active), '[]'::jsonb);
END;
$$;

CREATE FUNCTION public.partner_booking_customer(p_branch_id uuid, p_phone text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE found_count integer; result jsonb;
BEGIN
  PERFORM private.rpc_require(public.partner_crm_order_access(p_branch_id),
    'rider_order_access_required', '42501');
  PERFORM private.rpc_require(p_phone ~ '^\+[1-9][0-9]{7,14}$', 'invalid_customer_phone');
  SELECT count(*) INTO found_count FROM public.profiles p
    JOIN public.customer_branches c ON c.customer_id=p.id
    WHERE c.branch_id=p_branch_id AND c.status='active' AND p.phone_e164=p_phone
      AND p.status='active' AND p.user_type='customer' AND p.merged_into_profile_id IS NULL;
  PERFORM private.rpc_require(found_count<=1,'ambiguous_customer_contact','23514');
  SELECT jsonb_build_object('id',p.id,'name',p.full_name,'phone',p.phone_e164,
      'address',coalesce((SELECT jsonb_build_object('line',a.address_line,
        'postal_code',a.postal_code,'latitude',a.latitude,'longitude',a.longitude)
        FROM public.customer_addresses a WHERE a.customer_id=p.id AND a.archived_at IS NULL
        ORDER BY a.is_default DESC,a.created_at DESC,a.id LIMIT 1), 'null'::jsonb))
    INTO result FROM public.profiles p JOIN public.customer_branches c ON c.customer_id=p.id
    WHERE c.branch_id=p_branch_id AND c.status='active' AND p.phone_e164=p_phone
      AND p.status='active' AND p.user_type='customer' AND p.merged_into_profile_id IS NULL;
  RETURN result;
END;
$$;

CREATE FUNCTION public.partner_create_booking(p_request jsonb, p_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := private.current_profile_id(); branch public.branches%ROWTYPE;
  city public.cities%ROWTYPE; customer public.profiles%ROWTYPE;
  account uuid; address_id uuid; slot public.branch_booking_slots%ROWTYPE;
  quote jsonb; body jsonb; line jsonb; saved private.idempotency_requests%ROWTYPE;
  result jsonb; v_order_id uuid := gen_random_uuid(); position_number integer;
  request_hash text; phone text; mode text; address_line text; postal text;
  lat numeric; lon numeric; quantity numeric; service public.services%ROWTYPE;
  matching integer;
BEGIN
  PERFORM private.rpc_require(actor IS NOT NULL AND p_request_id IS NOT NULL
    AND jsonb_typeof(p_request)='object','rider_order_access_required','42501');
  PERFORM private.rpc_keys(p_request,ARRAY['branch_id','phone','name','address','postal_code',
    'latitude','longitude','service_id','quantity','mode']);
  SELECT * INTO branch FROM public.branches WHERE id=(p_request->>'branch_id')::uuid AND is_active FOR SHARE;
  PERFORM private.rpc_require(FOUND AND public.partner_crm_order_access(branch.id),
    'rider_order_access_required','42501');
  phone := p_request->>'phone'; mode := p_request->>'mode';
  address_line := btrim(p_request->>'address'); postal := p_request->>'postal_code';
  lat := (p_request->>'latitude')::numeric; lon := (p_request->>'longitude')::numeric;
  quantity := (p_request->>'quantity')::numeric;
  PERFORM private.rpc_require(phone ~ '^\+91[6-9][0-9]{9}$'
    AND length(btrim(p_request->>'name')) BETWEEN 2 AND 160
    AND length(address_line) BETWEEN 8 AND 300 AND postal ~ '^[1-9][0-9]{5}$'
    AND mode IN ('doorstep','counter')
    AND quantity > 0 AND quantity <= 1000 AND quantity=round(quantity,3)
    AND (lat IS NULL)=(lon IS NULL)
    AND (lat IS NULL OR (lat BETWEEN -90 AND 90 AND lon BETWEEN -180 AND 180))
    AND (mode='counter' OR lat IS NOT NULL), 'invalid_rider_booking');
  SELECT * INTO service FROM public.services
    WHERE id=(p_request->>'service_id')::uuid AND is_active FOR SHARE;
  PERFORM private.rpc_require(FOUND AND quantity>=service.minimum_quantity
    AND (service.billing_unit='kg' OR quantity=trunc(quantity)),
    'service_quantity_unavailable','23514');
  request_hash := encode(extensions.digest(convert_to(p_request::text,'UTF8'),'sha256'),'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended('partner-booking:'||actor||':'||p_request_id,0));
  SELECT * INTO saved FROM private.idempotency_requests i
    WHERE i.actor_key=actor::text AND i.operation='partner_create_booking' AND i.request_key=p_request_id;
  IF FOUND THEN
    PERFORM private.rpc_require(saved.request_hash=request_hash,
      'idempotency_payload_mismatch','23514');
    RETURN saved.result_reference;
  END IF;
  SELECT * INTO city FROM public.cities WHERE id=branch.city_id AND is_active;
  PERFORM private.rpc_require(FOUND,'branch_city_unavailable','55000');
  PERFORM pg_advisory_xact_lock(hashtextextended('customer-contact:'||branch.id||':'||phone,0));
  SELECT count(*) INTO matching FROM public.profiles p
    WHERE p.phone_e164=phone AND p.status='active' AND p.user_type='customer'
      AND p.merged_into_profile_id IS NULL;
  PERFORM private.rpc_require(matching<=1,'ambiguous_customer_contact','23514');
  SELECT * INTO customer FROM public.profiles p WHERE p.phone_e164=phone
    AND p.status='active' AND p.user_type='customer' AND p.merged_into_profile_id IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.profiles(full_name,phone_e164)
      VALUES(btrim(p_request->>'name'),phone) RETURNING * INTO customer;
  END IF;
  INSERT INTO public.customer_branches(customer_id,branch_id,joined_on,created_by)
    VALUES(customer.id,branch.id,(now() AT TIME ZONE branch.timezone)::date,actor)
    ON CONFLICT(customer_id,branch_id) DO NOTHING;
  SELECT id INTO account FROM public.customer_branches
    WHERE customer_id=customer.id AND branch_id=branch.id AND status='active';
  PERFORM private.rpc_require(account IS NOT NULL,'customer_branch_unavailable','42501');
  PERFORM private.rpc_lock_customer(customer.id,branch.id);
  SELECT id INTO address_id FROM public.customer_addresses a
    WHERE a.customer_id=customer.id AND a.archived_at IS NULL
      AND a.address_line=address_line AND a.postal_code=postal
      AND (lat IS NULL OR (a.latitude=lat AND a.longitude=lon))
    ORDER BY a.is_default DESC,a.created_at DESC LIMIT 1;
  IF address_id IS NULL THEN
    INSERT INTO public.customer_addresses(customer_id,label,recipient_name,phone_e164,
      address_line,locality,city,state,postal_code,country_code,latitude,longitude,
      is_default,created_by,updated_by)
    VALUES(customer.id,'Rider booking',customer.full_name,phone,address_line,
      branch.area,city.name,city.state,postal,city.country_code,lat,lon,
      NOT EXISTS(SELECT 1 FROM public.customer_addresses a
        WHERE a.customer_id=customer.id AND a.is_default AND a.archived_at IS NULL),actor,actor)
    RETURNING id INTO address_id;
  END IF;
  SELECT * INTO slot FROM public.branch_booking_slots s
    WHERE s.branch_id=branch.id
      AND s.fulfillment_type=CASE mode WHEN 'doorstep' THEN 'pickup' ELSE 'counter_drop_off' END
      AND s.is_active AND s.cutoff_at>now() AND s.starts_at>now()
      AND (SELECT count(*) FROM public.order_fulfillments f
        WHERE f.booking_slot_id=s.id AND f.status NOT IN ('cancelled','rejected','failed','rescheduled'))<s.capacity
    ORDER BY s.starts_at,s.id LIMIT 1 FOR UPDATE OF s;
  PERFORM private.rpc_require(FOUND,'no_available_branch_booking_slot','55000');
  body := jsonb_build_object('branch_id',branch.id,'customer_id',customer.id,
    'handover_mode',mode,'address_id',address_id,'booking_slot_id',slot.id,
    'items',jsonb_build_array(jsonb_build_object('service_id',service.id,'quantity',quantity)),
    'bag_count',1,'source_application','partner');
  -- The existing quote function owns minimums, taxes, coupons and slot/area validation.
  quote := private.rpc_quote(body,customer.id);
  INSERT INTO public.orders(id,order_number,customer_id,branch_id,customer_branch_account_id,
    created_by,source_application,handover_mode,customer_snapshot,pickup_address_snapshot,
    delivery_address_snapshot,branch_snapshot,expected_ready_at,currency,bag_count)
  VALUES(v_order_id,'ZP-'||replace(v_order_id::text,'-',''),customer.id,branch.id,account,
    actor,'partner',mode,
    jsonb_build_object('full_name',customer.full_name,'phone_e164',customer.phone_e164,'email',customer.email),
    quote->'address_snapshot',quote->'address_snapshot',
    jsonb_build_object('id',branch.id,'code',branch.code,'name',branch.name,
      'address',branch.address,'phone_e164',branch.phone_e164,'gstin',branch.gstin),
    (quote->>'earliest_ready_at')::timestamptz,quote->>'currency',1);
  FOR line IN SELECT value FROM jsonb_array_elements(quote->'items') LOOP
    INSERT INTO public.order_items(order_id,service_id,line_type,description,service_code_snapshot,
      billing_unit,estimated_quantity,unit_price_paise,tax_rate_bps,amount_paise,position,minimum_quantity_snapshot)
    VALUES(v_order_id,(line->>'service_id')::uuid,line->>'line_type',line->>'description',
      line->>'code',line->>'billing_unit',(line->>'quantity')::numeric,
      (line->>'unit_price_paise')::bigint,(line->>'tax_rate_bps')::integer,
      (line->>'amount_paise')::bigint,(line->>'position')::integer,
      coalesce((line->>'minimum_quantity_snapshot')::numeric,0));
  END LOOP;
  SELECT coalesce(max(position),0)+1 INTO position_number FROM public.order_items WHERE order_id=v_order_id;
  IF (quote->>'discount_paise')::bigint>0 THEN
    INSERT INTO public.order_items(order_id,line_type,description,estimated_quantity,
      unit_price_paise,tax_rate_bps,amount_paise,position)
    VALUES(v_order_id,'discount','Order discount',1,0,0,-(quote->>'discount_paise')::bigint,position_number);
    position_number := position_number+1;
  END IF;
  IF (quote->>'tax_paise')::bigint>0 THEN
    INSERT INTO public.order_items(order_id,line_type,description,estimated_quantity,
      unit_price_paise,tax_rate_bps,amount_paise,position)
    VALUES(v_order_id,'tax','Tax',1,0,0,(quote->>'tax_paise')::bigint,position_number);
  END IF;
  INSERT INTO public.order_fulfillments(order_id,branch_id,type,attempt_number,
    booking_slot_id,scheduled_start,scheduled_end)
    VALUES(v_order_id,branch.id,CASE mode WHEN 'doorstep' THEN 'pickup' ELSE 'counter_drop_off' END,
      1,slot.id,slot.starts_at,slot.ends_at);
  PERFORM private.rpc_event(v_order_id,NULL,actor,p_request_id,'order_placed',NULL,'placed');
  SELECT jsonb_build_object('order_id',o.id,'order_number',o.order_number,
      'reference',coalesce(to_jsonb(o)->>'customer_reference',o.order_number),
      'total_paise',(quote->>'total_paise')::bigint,'status','placed')
    INTO result FROM public.orders o WHERE o.id=v_order_id;
  INSERT INTO private.idempotency_requests(actor_key,operation,request_key,request_hash,
    result_reference,expires_at)
    VALUES(actor::text,'partner_create_booking',p_request_id,request_hash,result,'infinity');
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.partner_booking_services(uuid),
  public.partner_booking_customer(uuid,text),public.partner_create_booking(jsonb,uuid)
  FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.partner_booking_services(uuid),
  public.partner_booking_customer(uuid,text),public.partner_create_booking(jsonb,uuid)
  TO authenticated;
NOTIFY pgrst, 'reload schema';
