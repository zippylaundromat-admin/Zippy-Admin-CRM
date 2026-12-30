CREATE FUNCTION private.crm_order_branch_allowed(p_branch uuid,p_module text,p_action text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (
    SELECT 1 FROM jsonb_array_elements(coalesce(public.crm_session()->'grants','[]'::jsonb)) g
    WHERE g->>'branchId'=p_branch::text AND g->>'module'=p_module
      AND (g->>'action'=p_action OR (p_action='view' AND g->>'action'='manage'))
  );
$$;

CREATE FUNCTION private.crm_booking_request(p_order jsonb,p_appointment timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  branch uuid := (p_order->>'branch_id')::uuid;
  customer uuid := (p_order->>'customer_id')::uuid;
  slot uuid;
  mode text := p_order->>'handover_mode';
BEGIN
  PERFORM private.rpc_keys(p_order,ARRAY['branch_id','customer_id','handover_mode','address_id','items',
    'manual_discount_type','manual_discount_amount_paise','manual_discount_rate_bps','manual_discount_reason',
    'extra_charge_paise','extra_charge_reason','instructions','bag_count','requested_ready_at']);
  PERFORM private.rpc_require(private.crm_order_branch_allowed(branch,'orders','manage')
    AND private.crm_order_branch_allowed(branch,'customers','view'),'crm_branch_access_required','42501');
  PERFORM private.rpc_require(EXISTS (SELECT 1 FROM public.customer_branches a JOIN public.profiles p ON p.id=a.customer_id
    WHERE a.branch_id=branch AND a.customer_id=customer AND a.status='active'
      AND p.status='active' AND p.user_type='customer' AND p.merged_into_profile_id IS NULL),
    'customer_not_active_in_branch','42501');
  PERFORM private.rpc_require(mode IN ('doorstep','counter') AND (mode='counter' OR p_appointment IS NOT NULL),'booking_time_required');
  IF mode='doorstep' THEN
    PERFORM private.rpc_require(private.crm_delivery_branch_allowed(branch,'manage'),'crm_delivery_permission_required','42501');
  END IF;
  SELECT s.id INTO slot
    FROM public.branch_booking_slots s
    WHERE s.branch_id=branch AND s.fulfillment_type=CASE mode WHEN 'doorstep' THEN 'pickup' ELSE 'counter_drop_off' END
      AND s.is_active AND s.cutoff_at>now() AND s.starts_at>now()
      AND (p_appointment IS NULL OR (s.starts_at<=p_appointment AND s.ends_at>p_appointment))
      AND (SELECT count(*) FROM public.order_fulfillments f WHERE f.booking_slot_id=s.id
        AND f.status NOT IN ('cancelled','rejected','failed','rescheduled'))<s.capacity
    ORDER BY s.starts_at,s.id LIMIT 1;
  PERFORM private.rpc_require(slot IS NOT NULL,'no_available_branch_booking_slot');
  RETURN p_order||jsonb_build_object('source_application','crm','booking_slot_id',slot);
END;
$$;

CREATE FUNCTION private.crm_reviewed_quote(p_quote jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT encode(extensions.digest(convert_to(jsonb_build_array(p_quote->'items',p_quote->'coupon',
    p_quote->'subtotal_paise',p_quote->'discount_paise',p_quote->'tax_paise',p_quote->'total_paise',
    p_quote->'booking_slot_id',p_quote->'address_snapshot')::text,'UTF8'),'sha256'),'hex');
$$;

CREATE FUNCTION public.crm_quote_booking(p_order jsonb,p_appointment timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q jsonb;
BEGIN
  q := private.business_rpc('quote_order',private.crm_booking_request(p_order,p_appointment));
  RETURN q||jsonb_build_object('price_token',private.crm_reviewed_quote(q));
END;
$$;

CREATE FUNCTION public.crm_create_booking(p_order jsonb,p_appointment timestamptz,p_rider uuid,p_price_token text,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  actor text := auth.uid()::text;
  branch uuid := (p_order->>'branch_id')::uuid;
  request_hash text;
  saved private.idempotency_requests%ROWTYPE;
  request_body jsonb;
  quote jsonb;
  result jsonb;
  pickup public.order_fulfillments%ROWTYPE;
  created_order_id uuid;
BEGIN
  PERFORM private.rpc_require(actor IS NOT NULL AND p_request_id IS NOT NULL
    AND private.crm_order_branch_allowed(branch,'orders','manage')
    AND private.crm_order_branch_allowed(branch,'customers','view'),'crm_branch_access_required','42501');
  request_hash := encode(extensions.digest(convert_to(jsonb_build_array(p_order,p_appointment,p_rider,p_price_token)::text,'UTF8'),'sha256'),'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended('crm-booking:'||actor||':'||p_request_id,0));
  SELECT * INTO saved FROM private.idempotency_requests i
    WHERE i.actor_key=actor AND i.operation='crm_create_booking' AND i.request_key=p_request_id;
  IF FOUND THEN
    PERFORM private.rpc_require(saved.request_hash=request_hash,'idempotency_payload_mismatch','23514');
    RETURN saved.result_reference;
  END IF;
  request_body := private.crm_booking_request(p_order,p_appointment);
  IF p_order->>'handover_mode'='doorstep' THEN
    PERFORM private.rpc_require(p_rider IS NOT NULL AND private.active_pin_rider(p_rider,branch),
      'choose_active_rider_in_branch','42501');
  ELSE
    PERFORM private.rpc_require(p_rider IS NULL,'counter_booking_has_no_rider');
  END IF;
  -- Match place_order's customer/slot lock order before calculating the final quote.
  PERFORM 1 FROM public.profiles WHERE id=(p_order->>'customer_id')::uuid FOR UPDATE;
  PERFORM private.rpc_lock_customer((p_order->>'customer_id')::uuid,branch);
  IF p_rider IS NOT NULL THEN
    PERFORM 1 FROM public.profiles WHERE id=p_rider FOR UPDATE;
  END IF;
  quote := private.business_rpc('quote_order',request_body);
  PERFORM private.rpc_require(private.crm_reviewed_quote(quote)=p_price_token,'booking_quote_changed','40001');
  result := private.business_rpc('place_order',request_body,p_request_id);
  created_order_id := (result->>'order_id')::uuid;
  IF p_rider IS NOT NULL THEN
    SELECT f.* INTO STRICT pickup FROM public.order_fulfillments f WHERE f.order_id=created_order_id AND f.type='pickup';
    result := result||jsonb_build_object('assignment',private.business_rpc('assign_order_fulfillment',
      jsonb_build_object('order_id',created_order_id,'fulfillment_id',pickup.id,'type','pickup',
        'booking_slot_id',pickup.booking_slot_id,'assigned_staff_id',p_rider,
        'expected_order_version',(result->>'version')::bigint,'expected_version',pickup.version,
        'expected_assignment_version',pickup.assignment_version,'reason','Rider selected on CRM order creation'),p_request_id));
  END IF;
  SELECT result||jsonb_build_object('reference',coalesce(to_jsonb(o)->>'customer_reference',o.order_number))
    INTO result FROM public.orders o WHERE o.id=created_order_id;
  INSERT INTO private.idempotency_requests(actor_key,operation,request_key,request_hash,result_reference,expires_at)
    VALUES(actor,'crm_create_booking',p_request_id,request_hash,result,'infinity');
  RETURN result;
END;
$$;

CREATE FUNCTION public.crm_booking_riders(p_branch uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT coalesce(jsonb_agg(rider ORDER BY rider->>'name',rider->>'id'),'[]'::jsonb)
  FROM jsonb_array_elements(public.crm_delivery_workspace()->'riders') rider
  WHERE private.crm_order_branch_allowed(p_branch,'orders','manage')
    AND private.crm_delivery_branch_allowed(p_branch,'manage')
    AND rider->>'branch_id'=p_branch::text AND (rider->>'available')::boolean
    AND (SELECT count(*) FROM public.order_fulfillments f WHERE f.assigned_staff_id=(rider->>'id')::uuid
      AND f.status IN ('pending','accepted','on_the_way','arrived','customer_handover'))<(rider->>'capacity')::int;
$$;

REVOKE ALL ON FUNCTION private.crm_order_branch_allowed(uuid,text,text),
  private.crm_booking_request(jsonb,timestamptz),private.crm_reviewed_quote(jsonb)
  FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.crm_quote_booking(jsonb,timestamptz),
  public.crm_create_booking(jsonb,timestamptz,uuid,text,uuid),public.crm_booking_riders(uuid)
  FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.crm_quote_booking(jsonb,timestamptz),
  public.crm_create_booking(jsonb,timestamptz,uuid,text,uuid),public.crm_booking_riders(uuid)
  TO authenticated;

-- Deliver scoped invalidations through the existing recipient-only notification policy.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime'
    AND schemaname='public' AND tablename='notifications') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
