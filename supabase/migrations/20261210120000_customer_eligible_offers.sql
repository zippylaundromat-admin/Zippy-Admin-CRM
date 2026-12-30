-- Shared Admin-managed coupons. No RLS policies, accounts or coupon data are changed.
CREATE OR REPLACE FUNCTION public.customer_eligible_offers(p_branch_id uuid DEFAULT NULL,
 p_city_id uuid DEFAULT NULL,p_service_ids uuid[] DEFAULT NULL,p_subtotal_paise bigint DEFAULT NULL,
 p_after_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_customer uuid; v_policy jsonb; v_cancelled boolean; v_rows jsonb; v_required uuid[];
BEGIN
 v_customer=private.current_profile_id();
 PERFORM private.rpc_verified(v_customer);
 PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.profiles WHERE id=v_customer AND user_type='customer'),'customer_required','42501');
 PERFORM private.rpc_require(p_subtotal_paise IS NULL OR p_subtotal_paise>=0,'invalid_subtotal');
 PERFORM private.rpc_require(coalesce(cardinality(p_service_ids),0)<=100,'too_many_services');
 v_policy=private.rpc_policy('pricing');
 PERFORM private.rpc_require(v_policy ? 'cancelled_orders_consume_coupon','policy_not_configured:pricing','55000');
 v_cancelled=(v_policy->>'cancelled_orders_consume_coupon')::boolean;
 IF v_policy->>'coupon_discount_basis' IS DISTINCT FROM 'billable_subtotal'
   OR (v_policy->>'automatic_coupon_id' IS NOT NULL AND v_policy->>'coupon_selection' IS DISTINCT FROM 'code_over_automatic') THEN RETURN '[]'::jsonb; END IF;
 v_required=p_service_ids;
 IF coalesce(cardinality(v_required),0)>0 AND v_policy->>'packaging_catalog_item_id' IS NOT NULL THEN
   v_required=array_append(v_required,(v_policy->>'packaging_catalog_item_id')::uuid);
 END IF;
 SELECT coalesce(jsonb_agg(row_data ORDER BY id),'[]'::jsonb) INTO v_rows FROM (
   SELECT c.id,jsonb_build_object('id',c.id,'code',c.code,'title',c.title,'starts_at',c.starts_at,'expires_at',c.expires_at,
     'discount_type',c.discount_type,'discount_amount_paise',c.discount_amount_paise,'discount_rate_bps',c.discount_rate_bps,
     'minimum_subtotal_paise',c.minimum_subtotal_paise,'maximum_discount_paise',c.maximum_discount_paise,
     'first_order_only',c.first_order_only,'eligible_scopes',eligible.rows) AS row_data
   FROM public.coupons c
   CROSS JOIN LATERAL (
     SELECT coalesce(jsonb_agg(jsonb_build_object('branch_id',b.id,'service_ids',services.ids,'services',services.names) ORDER BY b.id),'[]'::jsonb) AS rows
     FROM public.branches b
     CROSS JOIN LATERAL (
       SELECT array_agg(s.id ORDER BY s.id) AS ids,array_agg(s.name ORDER BY s.id) AS names FROM public.services s
       WHERE s.is_active AND EXISTS(SELECT 1 FROM public.coupon_scopes cs WHERE cs.coupon_id=c.id
         AND (cs.branch_id IS NULL OR cs.branch_id=b.id) AND (cs.service_id IS NULL OR cs.service_id=s.id))
     ) services
     WHERE b.is_active AND (p_branch_id IS NULL OR b.id=p_branch_id) AND (p_city_id IS NULL OR b.city_id=p_city_id)
       AND cardinality(services.ids)>0
       AND (coalesce(cardinality(v_required),0)=0 OR v_required<@services.ids)
   ) eligible
   WHERE c.is_active AND c.application_mode='code' AND c.stacking_policy='exclusive'
     AND c.starts_at<=now() AND c.expires_at>now() AND (p_after_id IS NULL OR c.id>p_after_id)
     AND jsonb_array_length(eligible.rows)>0
     AND (p_subtotal_paise IS NULL OR c.minimum_subtotal_paise<=p_subtotal_paise)
     AND (NOT c.first_order_only OR (v_policy->>'first_order_eligibility'='verified_profile'
       AND NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.customer_id=v_customer AND (o.processing_status<>'cancelled' OR v_cancelled))))
     AND (c.total_use_limit IS NULL OR c.total_use_limit>(SELECT count(*) FROM public.orders o WHERE o.coupon_id=c.id AND (o.processing_status<>'cancelled' OR v_cancelled)))
     AND (c.per_customer_limit IS NULL OR c.per_customer_limit>(SELECT count(*) FROM public.orders o WHERE o.coupon_id=c.id AND o.customer_id=v_customer AND (o.processing_status<>'cancelled' OR v_cancelled)))
   ORDER BY c.id LIMIT 200
 ) page;
 RETURN v_rows;
END $$;
REVOKE ALL ON FUNCTION public.customer_eligible_offers(uuid,uuid,uuid[],bigint,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.customer_eligible_offers(uuid,uuid,uuid[],bigint,uuid) TO authenticated;

-- Exact usage counts and scope metadata for the unchanged Admin screens.
CREATE OR REPLACE FUNCTION public.admin_offer_directory(p_after_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_cancelled boolean; v_rows jsonb;
BEGIN
 PERFORM private.rpc_require(private.has_permission(NULL::uuid,'offers','view','admin'),'permission_denied','42501');
 SELECT coalesce((business_policies->'pricing'->>'cancelled_orders_consume_coupon')::boolean,false)
 INTO v_cancelled FROM public.organization_settings WHERE singleton;
 SELECT coalesce(jsonb_agg(row_data ORDER BY id),'[]'::jsonb) INTO v_rows FROM (
   SELECT c.id,to_jsonb(c)||jsonb_build_object('scopes',coalesce((SELECT jsonb_agg(jsonb_build_object('branch_id',s.branch_id,'service_id',s.service_id) ORDER BY s.id)
     FROM public.coupon_scopes s WHERE s.coupon_id=c.id),'[]'::jsonb),'used',(SELECT count(*) FROM public.orders o WHERE o.coupon_id=c.id AND (o.processing_status<>'cancelled' OR coalesce(v_cancelled,false)))) AS row_data
   FROM public.coupons c WHERE p_after_id IS NULL OR c.id>p_after_id ORDER BY c.id LIMIT 200
 ) page;
 RETURN v_rows;
END $$;
REVOKE ALL ON FUNCTION public.admin_offer_directory(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_offer_directory(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_admin_coupon(p_input jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid; v_branch uuid; v_type text; v_value numeric; v_max numeric; v_min numeric; v_total integer; v_start timestamptz; v_end timestamptz;
 v_original_branch uuid; v_scope_services uuid[]; v_scope_all_services boolean; v_had_scopes boolean; v_scope_service uuid;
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
 IF v_id IS NOT NULL THEN
   PERFORM 1 FROM public.coupons WHERE id=v_id FOR UPDATE;
   PERFORM private.rpc_require(FOUND,'offer_unavailable');
 END IF;
 IF v_id IS NOT NULL AND v_total IS NOT NULL THEN
   PERFORM private.rpc_require(v_total>=(SELECT count(*) FROM public.orders o WHERE o.coupon_id=v_id
     AND (o.processing_status<>'cancelled' OR coalesce((private.rpc_policy('pricing')->>'cancelled_orders_consume_coupon')::boolean,false))), 'usage_limit_below_recorded_uses');
 END IF;
 IF v_branch IS NOT NULL THEN PERFORM 1 FROM public.branches WHERE id=v_branch AND (is_active OR (v_id IS NOT NULL AND p_input->>'is_active'='false' AND EXISTS(SELECT 1 FROM public.coupon_scopes WHERE coupon_id=v_id AND branch_id=v_branch))); PERFORM private.rpc_require(FOUND,'active_branch_required'); END IF;
 IF v_id IS NULL THEN
  INSERT INTO public.coupons(code,title,starts_at,expires_at,discount_type,discount_amount_paise,discount_rate_bps,minimum_subtotal_paise,maximum_discount_paise,first_order_only,total_use_limit,per_customer_limit,application_mode,stacking_policy,is_active)
  VALUES(upper(btrim(p_input->>'code')),btrim(p_input->>'title'),v_start,v_end,v_type,CASE WHEN v_type='fixed' THEN round(v_value*100) END,CASE WHEN v_type='percentage' THEN round(v_value*100)::integer END,round(v_min),CASE WHEN v_type='percentage' THEN round(v_max) END,false,v_total,NULL,'code','exclusive',coalesce((p_input->>'is_active')::boolean,true)) RETURNING id INTO v_id;
 ELSE
  PERFORM 1 FROM public.coupons WHERE id=v_id FOR UPDATE;
  PERFORM private.rpc_require(FOUND,'offer_unavailable');
  IF EXISTS(SELECT 1 FROM public.orders WHERE coupon_id=v_id) THEN
   PERFORM private.rpc_require(v_type=(SELECT discount_type FROM public.coupons WHERE id=v_id),'discount_type_locked_after_use');
  END IF;
  SELECT CASE WHEN bool_or(branch_id IS NULL) OR count(DISTINCT branch_id)<>1 THEN NULL ELSE (array_agg(branch_id))[1] END
    INTO v_original_branch FROM public.coupon_scopes WHERE coupon_id=v_id;
  UPDATE public.coupons SET code=upper(btrim(p_input->>'code')),title=btrim(p_input->>'title'),starts_at=v_start,expires_at=v_end,
   discount_type=v_type,discount_amount_paise=CASE WHEN v_type='fixed' THEN round(v_value*100) END,
   discount_rate_bps=CASE WHEN v_type='percentage' THEN round(v_value*100)::integer END,
   minimum_subtotal_paise=round(v_min),maximum_discount_paise=CASE WHEN v_type='percentage' THEN round(v_max) END,
   total_use_limit=v_total,is_active=coalesce((p_input->>'is_active')::boolean,false)
   WHERE id=v_id;
  IF v_original_branch IS DISTINCT FROM v_branch THEN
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
  END IF; -- Rebuild scopes only for an explicit branch change.
 END IF;
 IF v_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.coupon_scopes WHERE coupon_id=v_id) THEN
  INSERT INTO public.coupon_scopes(coupon_id,branch_id,service_id) VALUES(v_id,v_branch,NULL);
 END IF;
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.save_admin_coupon(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_admin_coupon(jsonb) TO authenticated;


NOTIFY pgrst,'reload schema';
