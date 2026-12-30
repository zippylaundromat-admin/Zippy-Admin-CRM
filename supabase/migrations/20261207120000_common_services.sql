-- Run validation with this migration inside BEGIN ... ROLLBACK before applying.
-- This cutover targets the verified empty legacy catalogue. Abort if data appeared.
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.catalog_items, public.branch_catalog_prices, public.order_items,
  public.coupon_scopes IN ACCESS EXCLUSIVE MODE;

DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM public.catalog_items)
     OR EXISTS (SELECT 1 FROM public.branch_catalog_prices)
     OR EXISTS (SELECT 1 FROM public.order_items WHERE catalog_item_id IS NOT NULL OR price_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.coupon_scopes WHERE catalog_item_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Legacy catalogue changed: export and reconcile existing data before this empty-catalogue cutover';
  END IF;
END $guard$;

CREATE TABLE public.services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9-]{3,20}$'),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 80),
  category text NOT NULL CHECK (length(btrim(category)) BETWEEN 2 AND 50),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 8 AND 500),
  billing_unit text NOT NULL CHECK (billing_unit IN ('kg', 'piece', 'item')),
  unit_price_paise bigint NOT NULL CHECK (unit_price_paise BETWEEN 1 AND 10000000),
  minimum_quantity numeric NOT NULL CHECK (minimum_quantity BETWEEN 0.1 AND 1000
    AND CASE WHEN billing_unit = 'kg' THEN minimum_quantity = round(minimum_quantity, 1)
             ELSE minimum_quantity >= 1 AND minimum_quantity = trunc(minimum_quantity) END),
  turnaround_minutes integer NOT NULL CHECK (turnaround_minutes BETWEEN 60 AND 43200 AND turnaround_minutes % 60 = 0),
  tax_rate_bps integer NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  is_active boolean NOT NULL DEFAULT false,
  image_path text CHECK (image_path IS NULL OR image_path ~
    ('^services/' || id::text || '/[0-9a-f-]{36}\.webp$'))
);
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.services FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.services TO anon, authenticated;
GRANT INSERT (id, code, name, category, description, billing_unit, unit_price_paise,
  minimum_quantity, turnaround_minutes, is_active, image_path) ON public.services TO authenticated;
GRANT UPDATE (code, name, category, description, billing_unit, unit_price_paise,
  minimum_quantity, turnaround_minutes, is_active, image_path) ON public.services TO authenticated;
GRANT DELETE ON public.services TO authenticated;
GRANT ALL ON public.services TO service_role;

CREATE POLICY services_select_authorized ON public.services FOR SELECT TO anon, authenticated
  USING (is_active OR private.has_permission(NULL::uuid, 'catalog', 'view'));
CREATE POLICY services_insert_authorized ON public.services FOR INSERT TO authenticated
  WITH CHECK (private.has_permission(NULL::uuid, 'catalog', 'manage'));
CREATE POLICY services_update_authorized ON public.services FOR UPDATE TO authenticated
  USING (private.has_permission(NULL::uuid, 'catalog', 'manage'))
  WITH CHECK (private.has_permission(NULL::uuid, 'catalog', 'manage'));
CREATE POLICY services_delete_authorized ON public.services FOR DELETE TO authenticated
  USING (NOT is_active AND private.has_permission(NULL::uuid, 'catalog', 'manage'));

CREATE FUNCTION private.validate_service_record() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
    RAISE EXCEPTION 'Service identity is immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.image_path IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'public-assets' AND o.name = NEW.image_path
      AND o.metadata->>'mimetype' = 'image/webp'
      AND (o.metadata->>'size')::bigint BETWEEN 1 AND 307200
  ) THEN
    RAISE EXCEPTION 'Service image must be an uploaded WebP of at most 300 KB' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION private.validate_service_record() FROM PUBLIC;
CREATE TRIGGER validate_service_record BEFORE INSERT OR UPDATE ON public.services
  FOR EACH ROW EXECUTE FUNCTION private.validate_service_record();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.services FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.services FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

CREATE FUNCTION public.service_permissions() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
  SELECT jsonb_build_object(
    'schema_version', '20261207120000',
    'can_view', private.has_permission(NULL::uuid, 'catalog', 'view'),
    'can_manage', private.has_permission(NULL::uuid, 'catalog', 'manage'),
    'can_upload', private.has_permission(NULL::uuid, 'content', 'manage'))
$function$;
REVOKE ALL ON FUNCTION public.service_permissions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.service_permissions() TO anon, authenticated;

-- Preserve order snapshots. New lines record agreed minimums rather than reading live prices later.
ALTER TABLE public.order_items ADD COLUMN minimum_quantity_snapshot numeric NOT NULL DEFAULT 0
  CHECK (minimum_quantity_snapshot >= 0);
ALTER TABLE public.order_items DROP CONSTRAINT order_items_catalog_item_id_fkey;
ALTER TABLE public.order_items DROP CONSTRAINT order_items_price_id_fkey;
ALTER TABLE public.order_items ADD CONSTRAINT order_items_service_id_fkey
  FOREIGN KEY (catalog_item_id) REFERENCES public.services(id) ON DELETE RESTRICT;
ALTER TABLE public.coupon_scopes DROP CONSTRAINT coupon_scopes_catalog_item_id_fkey;
ALTER TABLE public.coupon_scopes ADD CONSTRAINT coupon_scopes_service_id_fkey
  FOREIGN KEY (catalog_item_id) REFERENCES public.services(id) ON DELETE RESTRICT;

-- Exact function-body replacements refuse to overwrite an unexpectedly changed RPC.
DO $functions$
DECLARE definition text; original text; replacement text;
BEGIN
  definition := pg_get_functiondef('private.rpc_quote(jsonb,uuid)'::regprocedure);
  original := $old$SELECT p.id AS price_id,p.unit_price_paise,p.minimum_quantity,p.turnaround_minutes,p.tax_rate_bps,c.id AS item_id,c.name,c.code,c.kind,c.billing_unit
     INTO v_price FROM public.branch_catalog_prices p JOIN public.catalog_items c ON c.id=p.catalog_item_id
     WHERE p.branch_id=v_branch.id AND c.id=(v_item->>'catalog_item_id')::uuid AND c.is_active AND c.kind<>'category' AND p.is_active
       AND p.effective_from<=now() AND (p.effective_until IS NULL OR p.effective_until>now()) FOR SHARE OF p,c;$old$;
  replacement := $new$SELECT NULL::uuid AS price_id,s.unit_price_paise,s.minimum_quantity,s.turnaround_minutes,s.tax_rate_bps,s.id AS item_id,s.name,s.code,'service'::text AS kind,s.billing_unit
     INTO v_price FROM public.services s
     WHERE s.id=(v_item->>'catalog_item_id')::uuid AND s.is_active FOR SHARE OF s;$new$;
  IF strpos(definition, original) = 0 THEN RAISE EXCEPTION 'rpc_quote service lookup changed'; END IF;
  definition := replace(definition, original, replacement);
  original := $old$SELECT p.*,c.name,c.code,c.billing_unit INTO v_price FROM public.branch_catalog_prices p JOIN public.catalog_items c ON c.id=p.catalog_item_id
     WHERE p.branch_id=v_branch.id AND c.id=(v_policy->>'packaging_catalog_item_id')::uuid AND c.is_active AND p.is_active AND p.effective_from<=now() AND (p.effective_until IS NULL OR p.effective_until>now()) FOR SHARE OF p,c;$old$;
  replacement := $new$SELECT s.*,s.id AS catalog_item_id,NULL::uuid AS price_id INTO v_price FROM public.services s
     WHERE s.id=(v_policy->>'packaging_catalog_item_id')::uuid AND s.is_active FOR SHARE OF s;$new$;
  IF strpos(definition, original) = 0 THEN RAISE EXCEPTION 'rpc_quote packaging lookup changed'; END IF;
  definition := replace(definition, original, replacement);
  definition := replace(definition, $old$'price_id',v_price.id$old$, $new$'price_id',v_price.price_id$new$);
  definition := replace(definition, $old$'tax_rate_bps',v_price.tax_rate_bps,'amount_paise'$old$,
    $new$'minimum_quantity_snapshot',v_price.minimum_quantity,'tax_rate_bps',v_price.tax_rate_bps,'amount_paise'$new$);
  EXECUTE definition;

  definition := pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure);
  original := $old$IF v_line.price_id IS NOT NULL THEN PERFORM private.rpc_require(v_quantity>=(SELECT minimum_quantity FROM public.branch_catalog_prices WHERE id=v_line.price_id),'quantity_below_agreed_minimum'); END IF;$old$;
  replacement := $new$PERFORM private.rpc_require(v_quantity>=v_line.minimum_quantity_snapshot,'quantity_below_agreed_minimum');$new$;
  IF strpos(definition, original) = 0 THEN RAISE EXCEPTION 'rpc_orders minimum validation changed'; END IF;
  definition := replace(definition, original, replacement);
  original := $old$estimated_quantity,unit_price_paise,tax_rate_bps,amount_paise,position)
     VALUES(v_id,$old$;
  replacement := $new$estimated_quantity,unit_price_paise,tax_rate_bps,amount_paise,position,minimum_quantity_snapshot)
     VALUES(v_id,$new$;
  IF strpos(definition, original) = 0 THEN RAISE EXCEPTION 'rpc_orders insert columns changed'; END IF;
  definition := replace(definition, original, replacement);
  original := $old$(v_item->>'amount_paise')::bigint,(v_item->>'position')::integer);$old$;
  replacement := $new$(v_item->>'amount_paise')::bigint,(v_item->>'position')::integer,coalesce((v_item->>'minimum_quantity_snapshot')::numeric,0));$new$;
  IF strpos(definition, original) = 0 THEN RAISE EXCEPTION 'rpc_orders insert values changed'; END IF;
  definition := replace(definition, original, replacement);
  EXECUTE definition;

  definition := pg_get_functiondef('private.validate_record_relationships()'::regprocedure);
  original := substring(definition FROM strpos(definition, $text$  ELSIF TG_TABLE_NAME='catalog_items'$text$)
    FOR strpos(definition, $text$  ELSIF TG_TABLE_NAME='order_items'$text$) - strpos(definition, $text$  ELSIF TG_TABLE_NAME='catalog_items'$text$));
  IF original IS NULL OR original = '' THEN RAISE EXCEPTION 'Catalogue relationship validation changed'; END IF;
  definition := replace(definition, original, '');
  original := $old$    IF NEW.price_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.branch_catalog_prices p
      WHERE p.id=NEW.price_id AND p.branch_id=order_row.branch_id AND p.catalog_item_id=NEW.catalog_item_id) THEN
      RAISE EXCEPTION 'Order price must match its branch and catalog item' USING ERRCODE='23514';
    END IF;$old$;
  replacement := $new$    IF TG_OP='UPDATE' AND NEW.minimum_quantity_snapshot IS DISTINCT FROM OLD.minimum_quantity_snapshot THEN
      RAISE EXCEPTION 'Agreed order minimum is immutable' USING ERRCODE='23514';
    END IF;$new$;
  IF strpos(definition, original) = 0 THEN RAISE EXCEPTION 'Order price validation changed'; END IF;
  definition := replace(definition, original, replacement);
  EXECUTE definition;

  definition := pg_get_functiondef('private.rpc_admin(text,jsonb,uuid,uuid)'::regprocedure);
  original := $old$e.module IN ('catalog_items','branch_catalog_prices')$old$;
  IF strpos(definition, original) = 0 THEN RAISE EXCEPTION 'Catalogue audit mapping changed'; END IF;
  EXECUTE replace(definition, original, $new$e.module IN ('services','catalog_items','branch_catalog_prices')$new$);
END $functions$;

-- RESTRICT proves there are no unhandled structural dependencies; never use CASCADE.
DROP TABLE public.branch_catalog_prices RESTRICT;
DROP TABLE public.catalog_items RESTRICT;

-- Existing read consumers retain their API shape, backed by the one services table.
-- No writes or independent pricing can occur through these compatibility views.
CREATE VIEW public.catalog_items WITH (security_invoker = true) AS
  SELECT id, created_at, updated_at, NULL::uuid AS parent_id, code, 'service'::text AS kind,
    name, description, billing_unit, '{}'::text[] AS features, image_path,
    NULL::text AS badge, 0 AS sort_order, is_active FROM public.services;
CREATE VIEW public.branch_catalog_prices WITH (security_invoker = true) AS
  SELECT md5(b.id::text || ':' || s.id::text)::uuid AS id, s.created_at, s.updated_at,
    b.id AS branch_id, s.id AS catalog_item_id, s.unit_price_paise, s.minimum_quantity,
    s.turnaround_minutes, s.tax_rate_bps, s.created_at AS effective_from,
    NULL::timestamptz AS effective_until, s.is_active FROM public.services s CROSS JOIN public.branches b;
REVOKE ALL ON public.catalog_items, public.branch_catalog_prices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.catalog_items, public.branch_catalog_prices TO anon, authenticated, service_role;
NOTIFY pgrst, 'reload schema';
