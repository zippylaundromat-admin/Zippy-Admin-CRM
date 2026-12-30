CREATE OR REPLACE FUNCTION public.save_admin_coupon(p_input jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid; v_branch uuid; v_type text; v_value numeric; v_max numeric; v_min numeric; v_total integer; v_start timestamptz; v_end timestamptz;
 v_scope_services uuid[]; v_scope_all_services boolean; v_had_scopes boolean; v_scope_service uuid;
BEGIN
 PERFORM private.rpc_require(private.has_permission(NULL::uuid,'offers','manage','admin'),'permission_denied','42501');
 v_id=nullif(p_input->>'id','')::uuid;
 v_branch=nullif(p_input->>'branch_id','all')::uuid;
 v_type=p_input->>'discount_type';
 v_value=(p_input->>'discount_value')::numeric; v_max=nullif(p_input->>'maximum_discount_paise','')::numeric;
 v_min=coalesce(nullif(p_input->>'minimum_subtotal_paise','')::numeric,0);
 v_total=nullif(p_input->>'total_use_limit','')::integer;
 v_start=(p_input->>'starts_at')::timestamptz; v_end=(p_input->>'expires_at')::timestamptz;
 PERFORM private.rpc_require(length(btrim(p_input->>'title')) BETWEEN 2 AND 100,'invalid_offer_title');
 PERFORM private.rpc_require(p_input->>'code' ~ '^[A-Z0-9_-]{3,32}$','invalid_offer_code');
 PERFORM private.rpc_require(v_type IN ('percentage','fixed') AND v_value>0 AND v_min>=0 AND v_start<v_end,'invalid_offer_discount_or_dates');
 IF v_type='percentage' THEN PERFORM private.rpc_require(v_value<=100,'percentage_over_100'); END IF;
 IF v_type='fixed' THEN PERFORM private.rpc_require(v_max IS NULL OR v_max=v_value,'fixed_discount_cap_must_match'); END IF;
 PERFORM private.rpc_require(v_max IS NULL OR v_max>0,'invalid_offer_maximum_discount');
 PERFORM private.rpc_require(v_total IS NULL OR v_total>0,'invalid_offer_usage_limit');
 IF v_branch IS NOT NULL THEN PERFORM 1 FROM public.branches WHERE id=v_branch AND is_active; PERFORM private.rpc_require(FOUND,'active_branch_required'); END IF;
 IF v_id IS NULL THEN
  INSERT INTO public.coupons(code,title,starts_at,expires_at,discount_type,discount_amount_paise,discount_rate_bps,minimum_subtotal_paise,maximum_discount_paise,first_order_only,total_use_limit,per_customer_limit,application_mode,stacking_policy,is_active)
  VALUES(upper(btrim(p_input->>'code')),btrim(p_input->>'title'),v_start,v_end,v_type,CASE WHEN v_type='fixed' THEN round(v_value) END,CASE WHEN v_type='percentage' THEN round(v_value*100)::integer END,round(v_min),CASE WHEN v_type='percentage' THEN round(v_max) END,false,v_total,NULL,'code','exclusive',coalesce((p_input->>'is_active')::boolean,true)) RETURNING id INTO v_id;
 ELSE
  PERFORM 1 FROM public.coupons WHERE id=v_id FOR UPDATE;
  PERFORM private.rpc_require(FOUND,'offer_unavailable');
  IF EXISTS(SELECT 1 FROM public.orders WHERE coupon_id=v_id) THEN
   PERFORM private.rpc_require(v_type=(SELECT discount_type FROM public.coupons WHERE id=v_id),'discount_type_locked_after_use');
  END IF;
  UPDATE public.coupons SET code=upper(btrim(p_input->>'code')),title=btrim(p_input->>'title'),starts_at=v_start,expires_at=v_end,
   discount_type=v_type,discount_amount_paise=CASE WHEN v_type='fixed' THEN round(v_value) END,
   discount_rate_bps=CASE WHEN v_type='percentage' THEN round(v_value*100)::integer END,
   minimum_subtotal_paise=round(v_min),maximum_discount_paise=CASE WHEN v_type='percentage' THEN round(v_max) END,
   total_use_limit=v_total,is_active=coalesce((p_input->>'is_active')::boolean,false)
   WHERE id=v_id;
  SELECT count(*)>0,coalesce(bool_or(service_id IS NULL),false),array_agg(DISTINCT service_id) FILTER (WHERE service_id IS NOT NULL)
   INTO v_had_scopes,v_scope_all_services,v_scope_services
   FROM public.coupon_scopes WHERE coupon_id=v_id;
  DELETE FROM public.coupon_scopes WHERE coupon_id=v_id;
  IF NOT v_had_scopes OR v_scope_all_services THEN
   INSERT INTO public.coupon_scopes(coupon_id,branch_id,service_id) VALUES(v_id,v_branch,NULL);
  END IF;
  IF v_scope_services IS NOT NULL THEN
   FOREACH v_scope_service IN ARRAY v_scope_services LOOP
    INSERT INTO public.coupon_scopes(coupon_id,branch_id,service_id) VALUES(v_id,v_branch,v_scope_service);
   END LOOP;
  END IF;
 END IF;
 IF v_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.coupon_scopes WHERE coupon_id=v_id) THEN
  INSERT INTO public.coupon_scopes(coupon_id,branch_id,service_id) VALUES(v_id,v_branch,NULL);
 END IF;
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.save_admin_coupon(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_admin_coupon(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_admin_coupon(p_coupon_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM private.rpc_require(private.has_permission(NULL::uuid,'offers','manage','admin'),'permission_denied','42501');
 PERFORM 1 FROM public.coupons WHERE id=p_coupon_id FOR UPDATE;
 PERFORM private.rpc_require(FOUND,'offer_unavailable');
 PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.orders WHERE coupon_id=p_coupon_id),'offer_has_recorded_orders');
 DELETE FROM public.coupon_scopes WHERE coupon_id=p_coupon_id;
 DELETE FROM public.coupons WHERE id=p_coupon_id;
END $$;
REVOKE ALL ON FUNCTION public.delete_admin_coupon(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.delete_admin_coupon(uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
