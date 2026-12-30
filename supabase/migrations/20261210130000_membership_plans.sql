-- Admin-managed membership packages for the Customer Offers screen.
-- This adds only the package catalogue and guarded RPCs; existing offers,
-- authentication, RLS policies and order data are unchanged.
CREATE TABLE public.membership_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  branch_id uuid REFERENCES public.branches(id),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{3,32}$'),
  program_name text NOT NULL CHECK (length(btrim(program_name)) BETWEEN 2 AND 100),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 100),
  benefit text NOT NULL CHECK (length(btrim(benefit)) BETWEEN 2 AND 240),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 2 AND 1000),
  action_label text NOT NULL DEFAULT 'View plan' CHECK (length(btrim(action_label)) BETWEEN 2 AND 40),
  price_paise bigint NOT NULL CHECK (price_paise>0),
  billing_period_months smallint NOT NULL DEFAULT 1 CHECK (billing_period_months BETWEEN 1 AND 24),
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  sort_order integer NOT NULL DEFAULT 0,
  is_featured boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT false,
  CHECK (expires_at IS NULL OR expires_at>starts_at)
);
ALTER TABLE public.membership_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.membership_plans FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.membership_plans TO service_role;
CREATE INDEX membership_plans_customer_lookup ON public.membership_plans(is_active,starts_at,expires_at,sort_order,id);
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.membership_plans FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.membership_plans FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

CREATE OR REPLACE FUNCTION public.customer_membership_plans(
  p_branch_id uuid DEFAULT NULL,
  p_city_id uuid DEFAULT NULL,
  p_after_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_customer uuid; v_rows jsonb;
BEGIN
  v_customer=private.current_profile_id();
  PERFORM private.rpc_verified(v_customer);
  PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.profiles WHERE id=v_customer AND user_type='customer'),'customer_required','42501');
  SELECT coalesce(jsonb_agg(row_data ORDER BY id),'[]'::jsonb) INTO v_rows FROM (
    SELECT p.id,jsonb_build_object(
      'id',p.id,'code',p.code,'program_name',p.program_name,'name',p.name,
      'benefit',p.benefit,'description',p.description,'action_label',p.action_label,
      'price_paise',p.price_paise,'billing_period_months',p.billing_period_months,
      'starts_at',p.starts_at,'expires_at',p.expires_at,'sort_order',p.sort_order,
      'is_featured',p.is_featured
    ) AS row_data
    FROM public.membership_plans p
    WHERE p.is_active AND p.starts_at<=now() AND (p.expires_at IS NULL OR p.expires_at>now())
      AND (p_after_id IS NULL OR p.id>p_after_id)
      AND (
        p.branch_id IS NULL
        OR (p_branch_id IS NOT NULL AND p.branch_id=p_branch_id AND EXISTS(
          SELECT 1 FROM public.branches b WHERE b.id=p.branch_id AND b.is_active
        ))
        OR (p_city_id IS NOT NULL AND EXISTS(
          SELECT 1 FROM public.branches b WHERE b.id=p.branch_id AND b.city_id=p_city_id AND b.is_active
        ))
      )
    ORDER BY p.id LIMIT 200
  ) page;
  RETURN v_rows;
END $$;
REVOKE ALL ON FUNCTION public.customer_membership_plans(uuid,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_membership_plans(uuid,uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_membership_plan_directory(p_after_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_rows jsonb;
BEGIN
  PERFORM private.rpc_require(private.has_permission(NULL::uuid,'offers','view','admin'),'permission_denied','42501');
  SELECT coalesce(jsonb_agg(row_data ORDER BY id),'[]'::jsonb) INTO v_rows FROM (
    SELECT p.id,to_jsonb(p)||jsonb_build_object('branch_name',coalesce(b.name,'All branches')) AS row_data
    FROM public.membership_plans p LEFT JOIN public.branches b ON b.id=p.branch_id
    WHERE p_after_id IS NULL OR p.id>p_after_id
    ORDER BY p.id LIMIT 200
  ) page;
  RETURN v_rows;
END $$;
REVOKE ALL ON FUNCTION public.admin_membership_plan_directory(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_membership_plan_directory(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_admin_membership_plan(p_input jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_id uuid; v_branch uuid; v_code text; v_program text; v_name text; v_benefit text;
  v_description text; v_action text; v_price bigint; v_months integer; v_start timestamptz;
  v_end timestamptz; v_sort integer; v_featured boolean; v_active boolean;
BEGIN
  PERFORM private.rpc_require(private.has_permission(NULL::uuid,'offers','manage','admin'),'permission_denied','42501');
  v_id=nullif(p_input->>'id','')::uuid;
  v_branch=nullif(p_input->>'branch_id','all')::uuid;
  v_code=upper(btrim(p_input->>'code')); v_program=btrim(p_input->>'program_name');
  v_name=btrim(p_input->>'name'); v_benefit=btrim(p_input->>'benefit');
  v_description=btrim(p_input->>'description'); v_action=btrim(coalesce(p_input->>'action_label','View plan'));
  v_price=(p_input->>'price_paise')::bigint; v_months=coalesce(nullif(p_input->>'billing_period_months','')::integer,1);
  v_start=(p_input->>'starts_at')::timestamptz; v_end=nullif(p_input->>'expires_at','')::timestamptz;
  v_sort=coalesce(nullif(p_input->>'sort_order','')::integer,0);
  v_featured=coalesce((p_input->>'is_featured')::boolean,false); v_active=coalesce((p_input->>'is_active')::boolean,true);
  PERFORM private.rpc_require(v_code ~ '^[A-Z0-9_-]{3,32}$','invalid_membership_code');
  PERFORM private.rpc_require(length(v_program) BETWEEN 2 AND 100,'invalid_membership_program');
  PERFORM private.rpc_require(length(v_name) BETWEEN 2 AND 100,'invalid_membership_name');
  PERFORM private.rpc_require(length(v_benefit) BETWEEN 2 AND 240,'invalid_membership_benefit');
  PERFORM private.rpc_require(length(v_description) BETWEEN 2 AND 1000,'invalid_membership_description');
  PERFORM private.rpc_require(length(v_action) BETWEEN 2 AND 40,'invalid_membership_action');
  PERFORM private.rpc_require(v_price>0 AND v_months BETWEEN 1 AND 24 AND v_start IS NOT NULL AND (v_end IS NULL OR v_end>v_start),'invalid_membership_pricing_or_dates');
  PERFORM private.rpc_require(v_sort BETWEEN -100000 AND 100000,'invalid_membership_order');
  IF v_branch IS NOT NULL THEN
    PERFORM 1 FROM public.branches WHERE id=v_branch AND is_active;
    PERFORM private.rpc_require(FOUND,'active_branch_required');
  END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.membership_plans(branch_id,code,program_name,name,benefit,description,action_label,price_paise,billing_period_months,starts_at,expires_at,sort_order,is_featured,is_active)
    VALUES(v_branch,v_code,v_program,v_name,v_benefit,v_description,v_action,v_price,v_months,v_start,v_end,v_sort,v_featured,v_active)
    RETURNING id INTO v_id;
  ELSE
    PERFORM 1 FROM public.membership_plans WHERE id=v_id FOR UPDATE;
    PERFORM private.rpc_require(FOUND,'membership_plan_unavailable');
    UPDATE public.membership_plans SET branch_id=v_branch,code=v_code,program_name=v_program,name=v_name,
      benefit=v_benefit,description=v_description,action_label=v_action,price_paise=v_price,
      billing_period_months=v_months,starts_at=v_start,expires_at=v_end,sort_order=v_sort,
      is_featured=v_featured,is_active=v_active WHERE id=v_id;
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.save_admin_membership_plan(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_admin_membership_plan(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_admin_membership_plan(p_plan_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM private.rpc_require(private.has_permission(NULL::uuid,'offers','manage','admin'),'permission_denied','42501');
  DELETE FROM public.membership_plans WHERE id=p_plan_id;
  PERFORM private.rpc_require(FOUND,'membership_plan_unavailable');
END $$;
REVOKE ALL ON FUNCTION public.delete_admin_membership_plan(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_admin_membership_plan(uuid) TO authenticated;

-- Preserve the existing Customer layout with initial live plans. Admin can edit
-- or deactivate these rows without changing the app code.
INSERT INTO public.membership_plans
  (code,program_name,name,benefit,description,action_label,price_paise,billing_period_months,starts_at,sort_order,is_featured,is_active)
VALUES
  ('SILVER_MONTHLY','Zippy Prime Silver','SILVER MONTHLY','15% Off All Orders + Free Express Pickup','10 Kg Wash + Fold & Free Standard Delivery','Switch Plan',69900,1,'2026-01-01 00:00:00+05:30',10,false,true),
  ('PLATINUM_FAMILY','Zippy Prime Silver','PLATINUM FAMILY','25% Off Dry Clean','35 Kg Wash + Iron + 25% Off Dry Clean','Upgrade Now',199900,1,'2026-01-01 00:00:00+05:30',20,true,true)
ON CONFLICT (code) DO NOTHING;

NOTIFY pgrst,'reload schema';
