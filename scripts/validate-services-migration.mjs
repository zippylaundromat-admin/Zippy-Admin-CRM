import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'

// Generates an operator-reviewed, transactional dry run. No query is executed here.
const migration = readFileSync(resolve('supabase/migrations/20261207120000_common_services.sql'), 'utf8')
const output = process.argv[2]
if (!output) throw new Error('Provide a temporary SQL output path.')
const validation = `
DO $validation$
DECLARE r record; before_row jsonb; definition text; test_id uuid = gen_random_uuid();
BEGIN
  IF (SELECT relkind FROM pg_class WHERE oid='public.services'::regclass) <> 'r' THEN RAISE EXCEPTION 'services must be a real table'; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.services'::regclass) THEN RAISE EXCEPTION 'Service RLS is disabled'; END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='services') <> 4 THEN RAISE EXCEPTION 'Missing service policies'; END IF;
  IF NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='public-assets' AND public AND 'image/webp'=ANY(allowed_mime_types)) THEN RAISE EXCEPTION 'Existing image bucket is incompatible'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid IN ('public.catalog_items'::regclass,'public.branch_catalog_prices'::regclass) AND relkind <> 'v') THEN RAISE EXCEPTION 'Legacy tables still exist'; END IF;
  FOR r IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname IN ('private','public') AND p.prokind='f' AND p.prosrc ~ 'public\\.(catalog_items|branch_catalog_prices)' LOOP
    RAISE EXCEPTION 'Unmigrated function dependency: %', r.oid::regprocedure;
  END LOOP;
  FOR r IN SELECT * FROM services_order_baseline LOOP
    SELECT to_jsonb(o)-'minimum_quantity_snapshot' INTO before_row FROM public.order_items o WHERE o.id=r.id;
    IF before_row IS DISTINCT FROM r.snapshot THEN RAISE EXCEPTION 'Historical order line changed: %', r.id; END IF;
  END LOOP;
  IF (SELECT count(*) FROM public.order_items) <> (SELECT count(*) FROM services_order_baseline) THEN RAISE EXCEPTION 'Order line count changed'; END IF;
  IF (SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) FROM public.orders o) IS DISTINCT FROM (SELECT snapshot FROM services_orders_baseline) THEN RAISE EXCEPTION 'Historical orders changed'; END IF;
  IF (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.schemaname,p.tablename,p.policyname) FROM pg_policies p WHERE p.tablename <> 'services' AND NOT(p.schemaname='public' AND p.tablename IN ('catalog_items','branch_catalog_prices'))) IS DISTINCT FROM (SELECT snapshot FROM services_policy_baseline) THEN RAISE EXCEPTION 'Unrelated RLS policies changed'; END IF;
  IF (SELECT jsonb_agg(to_jsonb(b) ORDER BY b.id) FROM storage.buckets b) IS DISTINCT FROM (SELECT snapshot FROM services_bucket_baseline) THEN RAISE EXCEPTION 'Storage bucket configuration changed'; END IF;
  IF private.has_permission(NULL::uuid,'catalog','manage') THEN RAISE EXCEPTION 'Operator unexpectedly has staff JWT permissions'; END IF;
  -- Exercise persistence and price isolation using the authorized migration operator;
  -- staff/browser authorization is checked separately and is never impersonated here.
  INSERT INTO public.services(id,code,name,category,description,billing_unit,unit_price_paise,minimum_quantity,turnaround_minutes,is_active)
    VALUES(test_id,'VALIDATE-' || upper(substr(replace(test_id::text,'-',''),1,8)),'Migration validation','Validation','Transactional migration validation only.','kg',10000,1,2880,false);
  UPDATE public.services SET unit_price_paise=12000 WHERE id=test_id;
  IF NOT EXISTS(SELECT 1 FROM public.services WHERE id=test_id AND unit_price_paise=12000) THEN RAISE EXCEPTION 'Common service price update failed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.catalog_items WHERE id=test_id) THEN RAISE EXCEPTION 'Compatibility catalogue read failed'; END IF;
  DELETE FROM public.services WHERE id=test_id;
END $validation$;
SET LOCAL ROLE anon;
DO $anon$
BEGIN
  IF coalesce((public.service_permissions()->>'can_manage')::boolean,true) THEN RAISE EXCEPTION 'Anonymous user can manage services'; END IF;
  BEGIN
    INSERT INTO public.services(code,name,category,description,billing_unit,unit_price_paise,minimum_quantity,turnaround_minutes)
      VALUES('DENIED','Denied service','Validation','This insertion must be denied.','kg',100,1,60);
    RAISE EXCEPTION 'Anonymous service insert was allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $anon$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $authenticated$
BEGIN
  IF coalesce((public.service_permissions()->>'can_manage')::boolean,true) THEN RAISE EXCEPTION 'Unassigned authenticated user can manage services'; END IF;
  BEGIN
    INSERT INTO public.services(id,code,name,category,description,billing_unit,unit_price_paise,minimum_quantity,turnaround_minutes)
      VALUES(gen_random_uuid(),'DENIED','Denied service','Validation','This insertion must be denied.','kg',100,1,60);
    RAISE EXCEPTION 'Unassigned authenticated service insert was allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $authenticated$;
RESET ROLE;
DO $quotation$
DECLARE city_id uuid=gen_random_uuid(); branch_a uuid=gen_random_uuid(); branch_b uuid=gen_random_uuid();
  actor_id uuid=gen_random_uuid(); service_id uuid=gen_random_uuid(); slot_a uuid=gen_random_uuid(); slot_b uuid=gen_random_uuid();
  appointment timestamptz=(date_trunc('day',now() AT TIME ZONE 'Asia/Kolkata')+interval '1 day 9 hours') AT TIME ZONE 'Asia/Kolkata';
  hours jsonb='{}'; request jsonb; quote_a jsonb; quote_b jsonb; placed jsonb; stored_line public.order_items%ROWTYPE;
BEGIN
  IF EXISTS(SELECT 1 FROM public.organization_settings) THEN
    RAISE EXCEPTION 'Quotation fixtures require an isolated empty organization configuration; validate against a preview database instead';
  END IF;
  -- All fixtures are operator-authorized and rolled back; no staff identity or session is created.
  INSERT INTO public.profiles(id,full_name,phone_e164) VALUES(actor_id,'Migration quote validation','+919876543210');
  INSERT INTO public.cities(id,name,state,state_code,country_code) VALUES(city_id,'Migration validation','Validation','KA','IN');
  FOR day_number IN 1..7 LOOP hours=hours||jsonb_build_object(day_number::text,jsonb_build_array(jsonb_build_object('opens','00:00','closes','23:59'))); END LOOP;
  INSERT INTO public.branches(id,city_id,code,name,area,address,phone_e164,latitude,longitude,opening_hours,payment_policy,is_active,booking_horizon_days)
    VALUES(branch_a,city_id,'VALIDATE-A','Validation A','Validation','Transactional validation only','+919876543210',0,0,hours,'{}',true,30),
      (branch_b,city_id,'VALIDATE-B','Validation B','Validation','Transactional validation only','+919876543210',0,0,hours,'{}',true,30);
  INSERT INTO public.organization_settings(business_name,operations_email,phone_e164,address,currency,timezone,updated_by,business_policies)
    VALUES('Migration validation','validation@example.com','+919876543210','Transactional validation only','INR','Asia/Kolkata',actor_id,
      jsonb_build_object('pricing',jsonb_build_object('tax_mode','exclusive','rounding','half_up_paise','automatic_coupon_id',NULL,'packaging_catalog_item_id',NULL,'cancelled_orders_consume_coupon',false)));
  INSERT INTO public.branch_booking_slots(id,branch_id,fulfillment_type,starts_at,ends_at,capacity,cutoff_at)
    VALUES(slot_a,branch_a,'counter_drop_off',appointment,appointment+interval '1 hour',10,appointment-interval '1 hour'),
      (slot_b,branch_b,'counter_drop_off',appointment,appointment+interval '1 hour',10,appointment-interval '1 hour');
  INSERT INTO public.services(id,code,name,category,description,billing_unit,unit_price_paise,minimum_quantity,turnaround_minutes,is_active)
    VALUES(service_id,'VALIDATE-QUOTE','Quote validation','Validation','Transactional quote validation only.','kg',10000,1,2880,true);
  request=jsonb_build_object('branch_id',branch_a,'customer_id',actor_id,'handover_mode','counter','booking_slot_id',slot_a,
    'items',jsonb_build_array(jsonb_build_object('catalog_item_id',service_id,'quantity',2)),'source_application','admin','bag_count',1);
  quote_a=private.rpc_quote(request,actor_id);
  quote_b=private.rpc_quote(request||jsonb_build_object('branch_id',branch_b,'booking_slot_id',slot_b),actor_id);
  IF quote_a->>'subtotal_paise'<>'20000' OR quote_a->>'subtotal_paise' IS DISTINCT FROM quote_b->>'subtotal_paise'
    OR quote_a->'items'->0->>'minimum_quantity_snapshot'<>'1' THEN RAISE EXCEPTION 'Common branch quotation or minimum snapshot failed'; END IF;
  placed=private.rpc_orders('place_order',request,actor_id,gen_random_uuid());
  SELECT * INTO stored_line FROM public.order_items WHERE order_id=(placed->>'order_id')::uuid AND catalog_item_id=service_id;
  IF NOT FOUND OR stored_line.unit_price_paise<>10000 OR stored_line.minimum_quantity_snapshot<>1 THEN RAISE EXCEPTION 'Order service snapshot failed'; END IF;
  UPDATE public.services SET unit_price_paise=15000,minimum_quantity=2 WHERE id=service_id;
  IF NOT EXISTS(SELECT 1 FROM public.order_items WHERE id=stored_line.id AND unit_price_paise=10000 AND minimum_quantity_snapshot=1 AND amount_paise=20000) THEN
    RAISE EXCEPTION 'Editing common pricing changed the historical order';
  END IF;
  IF (private.rpc_quote(request,actor_id)->>'subtotal_paise')::bigint<>30000 THEN RAISE EXCEPTION 'New quotes do not use current common pricing'; END IF;
  BEGIN
    DELETE FROM public.services WHERE id=service_id;
    RAISE EXCEPTION 'Referenced service deletion was allowed';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
END $quotation$;
SELECT 'PASS: migration structure, two-branch quotation, order placement, historical snapshots after repricing, referenced deletion protection, RLS boundaries, and bucket preservation; all changes rolled back' AS validation;
`
writeFileSync(output, `BEGIN;\nCREATE TEMP TABLE services_order_baseline AS SELECT id,to_jsonb(o) AS snapshot FROM public.order_items o;\nCREATE TEMP TABLE services_orders_baseline AS SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) AS snapshot FROM public.orders o;\nCREATE TEMP TABLE services_policy_baseline AS SELECT jsonb_agg(to_jsonb(p) ORDER BY p.schemaname,p.tablename,p.policyname) AS snapshot FROM pg_policies p WHERE p.tablename <> 'services' AND NOT(p.schemaname='public' AND p.tablename IN ('catalog_items','branch_catalog_prices'));\nCREATE TEMP TABLE services_bucket_baseline AS SELECT jsonb_agg(to_jsonb(b) ORDER BY b.id) AS snapshot FROM storage.buckets b;\n${migration}\n${validation}\nROLLBACK;\n`)
console.log(`Prepared rollback-only validation. Migration SHA-256: ${createHash('sha256').update(migration).digest('hex')}`)
