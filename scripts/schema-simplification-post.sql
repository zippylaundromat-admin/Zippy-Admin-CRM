CREATE FUNCTION pg_temp.normalized_schema_text(p_text text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE pair text[]; result text=p_text;
BEGIN
 FOREACH pair SLICE 1 IN ARRAY ARRAY[['access_roles','roles'],['access_role_permissions','role_permissions'],['staff_memberships','role_assignments'],['staff_employment_terms','staff_terms'],['customer_branch_accounts','customer_branches'],['work_tasks','tasks'],['franchise_royalty_statements','royalty_statements'],['franchise_royalty_receipts','royalty_receipts'],['catalog_item_id','service_id'],['catalog_code_snapshot','service_code_snapshot']] LOOP
  result=regexp_replace(result,'\m'||pair[1]||'\M',pair[2],'g');
 END LOOP;
 RETURN result;
END $f$;
DO $verify$
DECLARE t record; r record; expected jsonb; actual jsonb; total bigint; policy_record record;
BEGIN
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private') AND c.relkind IN ('r','p'))<>51 THEN RAISE EXCEPTION 'Unexpected application table count'; END IF;
 IF to_regclass('public.catalog_items') IS NOT NULL OR to_regclass('public.branch_catalog_prices') IS NOT NULL THEN RAISE EXCEPTION 'Legacy views remain'; END IF;
 FOR t IN SELECT * FROM simplification_tables LOOP
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=t.relid) THEN RAISE EXCEPTION 'RLS disabled for %',t.original_name; END IF;
  EXECUTE format('SELECT count(*) FROM %s',t.relid::regclass) INTO total;
  IF t.original_name='audit_events' THEN
   IF total<(SELECT count(*) FROM simplification_rows WHERE relid=t.relid) THEN RAISE EXCEPTION 'Audit rows lost'; END IF;
  ELSIF total<>(SELECT count(*) FROM simplification_rows WHERE relid=t.relid) THEN RAISE EXCEPTION 'Row count changed in %',t.original_name; END IF;
  FOR r IN SELECT * FROM simplification_rows WHERE relid=t.relid LOOP
   expected=r.data;
   EXECUTE format('SELECT to_jsonb(x) FROM %s x WHERE id=$1',t.relid::regclass) INTO actual USING r.id;
   IF t.original_name='profiles' THEN
    expected=expected-ARRAY['identity_status','updated_at']; actual=actual-ARRAY['user_type','identity_status','updated_at'];
   ELSIF t.original_name='order_items' THEN
    expected=(expected-ARRAY['price_id','catalog_item_id','catalog_code_snapshot'])||jsonb_build_object('service_id',expected->'catalog_item_id','service_code_snapshot',expected->'catalog_code_snapshot');
   ELSIF t.original_name='coupon_scopes' THEN expected=(expected-'catalog_item_id')||jsonb_build_object('service_id',expected->'catalog_item_id');
   END IF;
   IF expected IS DISTINCT FROM actual THEN RAISE EXCEPTION 'Unexpected row mutation in %: %',t.original_name,r.id; END IF;
  END LOOP;
 END LOOP;
 FOR policy_record IN SELECT * FROM simplification_policies LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_policies q WHERE q.schemaname=policy_record.schemaname AND q.tablename=pg_temp.normalized_schema_text(policy_record.tablename) AND q.policyname=policy_record.policyname AND q.permissive=policy_record.permissive AND q.roles=policy_record.roles AND q.cmd=policy_record.cmd AND q.qual IS NOT DISTINCT FROM pg_temp.normalized_schema_text(policy_record.qual) AND q.with_check IS NOT DISTINCT FROM pg_temp.normalized_schema_text(policy_record.with_check)) THEN RAISE EXCEPTION 'Policy changed: %',policy_record.policyname; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname IN ('public','private','storage'))<>(SELECT count(*) FROM simplification_policies) THEN RAISE EXCEPTION 'Policy count changed'; END IF;
 IF EXISTS(SELECT 1 FROM simplification_functions b JOIN pg_proc p ON p.oid=b.oid WHERE p.proowner IS DISTINCT FROM b.proowner OR p.proacl IS DISTINCT FROM b.proacl OR p.prosecdef IS DISTINCT FROM b.prosecdef OR p.proconfig IS DISTINCT FROM b.proconfig) THEN RAISE EXCEPTION 'Existing function security changed'; END IF;
 IF EXISTS(SELECT data FROM simplification_buckets EXCEPT SELECT to_jsonb(b) FROM storage.buckets b) OR EXISTS(SELECT to_jsonb(b) FROM storage.buckets b EXCEPT SELECT data FROM simplification_buckets) THEN RAISE EXCEPTION 'Bucket configuration changed'; END IF;
 IF has_column_privilege('authenticated','public.profiles','user_type','UPDATE') OR has_column_privilege('authenticated','public.profiles','user_type','INSERT') THEN RAISE EXCEPTION 'Profile type is client-writable'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id=p.auth_user_id WHERE lower(u.email)='admin@gmail.com' AND u.email_confirmed_at IS NOT NULL AND p.identity_status='verified' AND p.user_type='super_admin') THEN RAISE EXCEPTION 'Admin verification/classification failed'; END IF;
 IF EXISTS(SELECT 1 FROM public.profiles WHERE user_type IS DISTINCT FROM private.profile_user_type(id)) THEN RAISE EXCEPTION 'Incorrect profile classification'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private') AND p.prokind='f' AND p.prosrc ~ 'public\.(access_roles|access_role_permissions|staff_memberships|staff_employment_terms|customer_branch_accounts|work_tasks|franchise_royalty_statements|franchise_royalty_receipts|catalog_items|branch_catalog_prices)\M') THEN RAISE EXCEPTION 'Stale qualified function dependency'; END IF;
END $verify$;
