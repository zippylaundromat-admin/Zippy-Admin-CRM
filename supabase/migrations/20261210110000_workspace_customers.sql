-- Additive customer directory. Existing tables, identities and RLS remain unchanged.
-- Follow the existing branch_directory pattern: a narrowly scoped authenticated
-- reader, including customers without branch relationships in Admin only.
CREATE OR REPLACE FUNCTION public.workspace_customers(p_workspace text,
 p_before_at timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_admin boolean; v_grants jsonb; v_rows jsonb;
BEGIN
 IF p_workspace IS NULL OR p_workspace NOT IN ('admin','crm') THEN
   RAISE EXCEPTION 'Invalid workspace' USING ERRCODE='22023';
 END IF;
 IF (p_before_at IS NULL)<>(p_before_id IS NULL) THEN
   RAISE EXCEPTION 'Incomplete cursor' USING ERRCODE='22023';
 END IF;
 v_admin=p_workspace='admin' AND coalesce((public.admin_session()->>'allowed')::boolean,false);
 IF p_workspace='admin' AND NOT v_admin THEN
   RAISE EXCEPTION 'Admin access denied' USING ERRCODE='42501';
 END IF;
 IF p_workspace='crm' THEN
   v_grants=public.crm_session()->'grants';
   IF v_grants IS NULL THEN RAISE EXCEPTION 'CRM access denied' USING ERRCODE='42501'; END IF;
 END IF;
 SELECT coalesce(jsonb_agg(row_data ORDER BY created_at DESC,id DESC),'[]'::jsonb) INTO v_rows
 FROM (
   SELECT p.id,p.created_at,jsonb_build_object('id',p.id,'created_at',p.created_at,
     'full_name',p.full_name,'phone_e164',p.phone_e164,'email',p.email,'status',p.status,
     'branches',accounts.rows,'addresses',coalesce((SELECT jsonb_agg(jsonb_build_object(
       'id',a.id,'label',a.label,'recipient',a.recipient_name,'phone',a.phone_e164,
       'street',concat_ws(', ',nullif(a.address_line,''),nullif(a.building,''),nullif(a.street,'')),
       'locality',a.locality,'city',a.city,'state',a.state,'pincode',a.postal_code,
       'landmark',a.landmark,'is_default',a.is_default) ORDER BY a.is_default DESC,a.created_at,a.id)
       FROM public.customer_addresses a WHERE a.customer_id=p.id AND a.archived_at IS NULL),'[]'::jsonb)) AS row_data
   FROM public.profiles p
   CROSS JOIN LATERAL (
     SELECT coalesce(jsonb_agg(jsonb_build_object('branch_id',a.branch_id,'segment',a.segment,
       'status',a.status,'joined_on',a.joined_on,'notes',a.internal_notes,
       'wallet_paise',private.rpc_wallet_available(p.id,a.branch_id,'INR'),
       'order_count',stats.order_count,'outstanding_paise',stats.outstanding_paise)
       ORDER BY a.joined_on,a.branch_id),'[]'::jsonb) AS rows
     FROM public.customer_branches a
     CROSS JOIN LATERAL (SELECT count(*) AS order_count,
       coalesce(sum(private.rpc_order_balance(o.id)),0) AS outstanding_paise
       FROM public.orders o WHERE o.customer_id=p.id AND o.branch_id=a.branch_id
       AND o.processing_status<>'cancelled') stats
     WHERE a.customer_id=p.id AND (v_admin OR EXISTS (
       SELECT 1 FROM jsonb_array_elements(coalesce(v_grants,'[]'::jsonb)) g
       WHERE g->>'branchId'=a.branch_id::text AND g->>'module'='customers'
       AND g->>'action' IN ('view','manage')))
   ) accounts
   WHERE p.user_type='customer' AND p.status<>'anonymized' AND p.identity_status<>'anonymized'
     AND p.merged_into_profile_id IS NULL
     AND (v_admin OR jsonb_array_length(accounts.rows)>0)
     AND (p_before_at IS NULL OR (p.created_at,p.id)<(p_before_at,p_before_id))
   ORDER BY p.created_at DESC,p.id DESC LIMIT 200
 ) page;
 RETURN v_rows;
END $$;
REVOKE ALL ON FUNCTION public.workspace_customers(text,timestamptz,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workspace_customers(text,timestamptz,uuid) TO authenticated;
