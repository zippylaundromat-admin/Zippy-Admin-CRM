\set ON_ERROR_STOP on
BEGIN;
DO $isolation$ BEGIN IF current_database()<>'zippy_validation' THEN RAISE EXCEPTION 'This validation is restricted to the isolated local database'; END IF; END $isolation$;
CREATE TEMP TABLE validation_context(k text PRIMARY KEY,v jsonb);
CREATE FUNCTION pg_temp.require(p boolean,m text) RETURNS void LANGUAGE plpgsql AS $$BEGIN IF p IS DISTINCT FROM true THEN RAISE EXCEPTION 'Validation failed: %',m; END IF; END$$;
CREATE FUNCTION pg_temp.ctx(k text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT v FROM pg_temp.validation_context WHERE validation_context.k=$1$$;
CREATE FUNCTION pg_temp.actor(k text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN PERFORM set_config('request.jwt.claims',pg_temp.ctx(k)::text,true); END$$;
DO $grant$ BEGIN EXECUTE format('GRANT USAGE ON SCHEMA %I TO authenticated,anon,service_role',pg_my_temp_schema()::regnamespace); END $grant$;
GRANT EXECUTE ON FUNCTION pg_temp.require(boolean,text),pg_temp.ctx(text),pg_temp.actor(text) TO authenticated,anon,service_role;
INSERT INTO validation_context SELECT 'root',jsonb_build_object('sub',auth_user_id,'role','authenticated','is_anonymous',false,'session_id','40000000-0000-4000-8000-000000000099','exp',extract(epoch FROM now()+interval '1 hour')::bigint) FROM public.profiles WHERE user_type='super_admin';
SELECT pg_temp.require((SELECT count(*)=1 FROM validation_context WHERE k='root'),'one protected Super Admin');
SELECT pg_temp.require((SELECT identity_status='verified' FROM public.profiles WHERE auth_user_id=(pg_temp.ctx('root')->>'sub')::uuid),'verified Super Admin profile');
INSERT INTO auth.sessions(id,user_id,created_at,updated_at,aal) VALUES('40000000-0000-4000-8000-000000000099',(pg_temp.ctx('root')->>'sub')::uuid,now(),now(),'aal1');
INSERT INTO public.cities(id,name,state,state_code,country_code) VALUES('10000000-0000-4000-8000-000000000000','Validation city','Validation','KA','IN');
INSERT INTO public.branches(id,city_id,code,name,area,address,phone_e164,latitude,longitude,opening_hours,payment_policy,is_active,booking_horizon_days)
 SELECT id::uuid,'10000000-0000-4000-8000-000000000000',code,code,'Validation','Isolated validation only','+919876543210',0,0,
 '{"1":[{"opens":"00:00","closes":"23:59"}],"2":[{"opens":"00:00","closes":"23:59"}],"3":[{"opens":"00:00","closes":"23:59"}],"4":[{"opens":"00:00","closes":"23:59"}],"5":[{"opens":"00:00","closes":"23:59"}],"6":[{"opens":"00:00","closes":"23:59"}],"7":[{"opens":"00:00","closes":"23:59"}]}'::jsonb,'{}'::jsonb,true,30
 FROM (VALUES('10000000-0000-4000-8000-000000000001','VAL-A'),('10000000-0000-4000-8000-000000000002','VAL-B')) f(id,code);
INSERT INTO auth.users(id,email,role,aud,email_confirmed_at,is_anonymous) VALUES
 ('20000000-0000-4000-8000-000000000001','staff-a@validation.invalid','authenticated','authenticated',now(),false),
 ('20000000-0000-4000-8000-000000000002','staff-b@validation.invalid','authenticated','authenticated',now(),false),
 ('20000000-0000-4000-8000-000000000003','customer@validation.invalid','authenticated','authenticated',now(),false);
INSERT INTO public.profiles(id,auth_user_id,full_name,email,phone_e164,identity_status) VALUES
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Validation A','staff-a@validation.invalid','+919876543211','verified'),
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','Validation B','staff-b@validation.invalid','+919876543212','verified'),
 ('30000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000003','Validation customer','customer@validation.invalid','+919876543213','verified');
INSERT INTO auth.sessions(id,user_id,created_at,updated_at,aal)
 SELECT ('40000000-0000-4000-8000-00000000000'||n)::uuid,('20000000-0000-4000-8000-00000000000'||n)::uuid,now(),now(),'aal1' FROM generate_series(1,3) n;
INSERT INTO validation_context SELECT 'actor'||n,jsonb_build_object('sub','20000000-0000-4000-8000-00000000000'||n,'role','authenticated','is_anonymous',false,'session_id','40000000-0000-4000-8000-00000000000'||n,'exp',extract(epoch FROM now()+interval '1 hour')::bigint) FROM generate_series(1,3) n;
INSERT INTO public.roles(id,code,name,description,created_by) SELECT '50000000-0000-4000-8000-000000000001','validation_operator','Validation operator','Isolated branch role',id FROM public.profiles WHERE user_type='super_admin';
INSERT INTO public.role_permissions(role_id,workspace,module,action) SELECT '50000000-0000-4000-8000-000000000001','admin',m,a FROM unnest(ARRAY['orders','customers','staff','catalog']) m CROSS JOIN unnest(ARRAY['view','manage']) a;
INSERT INTO public.role_assignments(id,profile_id,branch_id,role_id,granted_by)
 SELECT ('60000000-0000-4000-8000-00000000000'||n)::uuid,('30000000-0000-4000-8000-00000000000'||n)::uuid,('10000000-0000-4000-8000-00000000000'||n)::uuid,'50000000-0000-4000-8000-000000000001',id FROM generate_series(1,2) n CROSS JOIN public.profiles WHERE user_type='super_admin';
INSERT INTO public.customer_branches(customer_id,branch_id,joined_on,created_by) SELECT '30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001',current_date,id FROM public.profiles WHERE user_type='super_admin';
SELECT pg_temp.require((SELECT user_type='staff' FROM public.profiles WHERE id='30000000-0000-4000-8000-000000000001'),'derived staff type');
SELECT pg_temp.require((SELECT user_type='customer' FROM public.profiles WHERE id='30000000-0000-4000-8000-000000000003'),'customer type');
SELECT pg_temp.actor('actor1');
SET LOCAL ROLE authenticated;
DO $branch$
BEGIN
 PERFORM pg_temp.require(private.has_permission('10000000-0000-4000-8000-000000000001','orders','manage','admin'),'assigned branch allowed');
 PERFORM pg_temp.require(NOT private.has_permission('10000000-0000-4000-8000-000000000002','orders','manage','admin'),'other branch denied');
 PERFORM pg_temp.require(NOT private.has_permission(NULL,'catalog','manage','admin'),'branch role cannot manage global catalogue');
 PERFORM pg_temp.require((SELECT count(*)=1 FROM public.role_assignments),'assignment RLS isolates staff');
 BEGIN UPDATE public.profiles SET user_type='super_admin' WHERE auth_user_id=auth.uid(); RAISE EXCEPTION 'Protected type update was allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.save_access_role('{"code":"escalation","name":"Escalation","status":"active","permissions":[]}'::jsonb,gen_random_uuid()); RAISE EXCEPTION 'Role delegation escalation allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $branch$;
RESET ROLE;
UPDATE public.role_assignments SET is_active=false WHERE id='60000000-0000-4000-8000-000000000001';
SELECT pg_temp.require(NOT private.has_permission('10000000-0000-4000-8000-000000000001','orders','manage','admin'),'revocation immediate');
UPDATE public.role_assignments SET is_active=true,starts_at=now()-interval '2 days',ends_at=now()-interval '1 day' WHERE id='60000000-0000-4000-8000-000000000001';
SELECT pg_temp.require(NOT private.has_permission('10000000-0000-4000-8000-000000000001','orders','manage','admin'),'expired assignment denied');
UPDATE public.role_assignments SET ends_at=NULL WHERE id='60000000-0000-4000-8000-000000000001';
DO $global$ BEGIN BEGIN INSERT INTO public.role_assignments(profile_id,role_id,granted_by) VALUES('30000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001'); RAISE EXCEPTION 'Nonprotected global membership allowed'; EXCEPTION WHEN check_violation THEN NULL; END; END $global$;
SELECT pg_temp.actor('root');
SET LOCAL ROLE authenticated;
SELECT pg_temp.require(public.admin_session()->>'allowed'='true','Admin session RPC');
SELECT pg_temp.require((public.service_permissions()->>'can_manage')::boolean AND (public.service_permissions()->>'can_upload')::boolean,'service/content RPC permissions');
SELECT pg_temp.require(private.has_permission('10000000-0000-4000-8000-000000000002','orders','manage','admin'),'global admin branch access');
SELECT pg_temp.require(NOT private.has_permission(NULL,'catalog','manage','crm'),'workspace grants unchanged');
INSERT INTO public.services(id,code,name,category,description,billing_unit,unit_price_paise,minimum_quantity,turnaround_minutes,is_active) VALUES('70000000-0000-4000-8000-000000000001','VAL-SERVICE','Validation service','Validation','Isolated common pricing validation','kg',10000,1,2880,true);
RESET ROLE;
INSERT INTO public.organization_settings(business_name,operations_email,phone_e164,address,currency,timezone,updated_by,business_policies)
 SELECT 'Validation','validation@example.invalid','+919876543210','Isolated validation','INR','Asia/Kolkata',id,
 '{"pricing":{"tax_mode":"exclusive","rounding":"half_up_paise","automatic_coupon_id":null,"packaging_catalog_item_id":null,"cancelled_orders_consume_coupon":false},"invoicing":{"tax_mode":"exclusive","rounding":"half_up_paise","require_gstin":false,"numbering_period":"calendar_year","invoice_prefix":"VAL","credit_note_prefix":"VCN"}}'::jsonb FROM public.profiles WHERE user_type='super_admin';
INSERT INTO public.branch_booking_slots(id,branch_id,fulfillment_type,starts_at,ends_at,capacity,cutoff_at)
 SELECT ('80000000-0000-4000-8000-00000000000'||n)::uuid,('10000000-0000-4000-8000-00000000000'||n)::uuid,'counter_drop_off',t,t+interval '1 hour',10,t-interval '1 hour' FROM generate_series(1,2) n CROSS JOIN (SELECT (date_trunc('day',now() AT TIME ZONE 'Asia/Kolkata')+interval '1 day 9 hours') AT TIME ZONE 'Asia/Kolkata' t) x;
INSERT INTO validation_context VALUES('request','{"branch_id":"10000000-0000-4000-8000-000000000001","customer_id":"30000000-0000-4000-8000-000000000003","handover_mode":"counter","booking_slot_id":"80000000-0000-4000-8000-000000000001","items":[{"catalog_item_id":"70000000-0000-4000-8000-000000000001","quantity":2}],"source_application":"admin","bag_count":1}');
GRANT SELECT ON validation_context TO authenticated,service_role;
SET LOCAL ROLE authenticated;
DO $orders$
DECLARE a jsonb;b jsonb;placed jsonb;line public.order_items%ROWTYPE;invoice jsonb;role_result jsonb;
BEGIN
 a=public.quote_order(pg_temp.ctx('request'),NULL);
 b=public.quote_order(jsonb_set(pg_temp.ctx('request'),'{items}','[{"service_id":"70000000-0000-4000-8000-000000000001","quantity":2}]'::jsonb),NULL);
 PERFORM pg_temp.require(a->>'subtotal_paise'='20000' AND a->>'subtotal_paise'=b->>'subtotal_paise','legacy/new service request equivalence');
 PERFORM pg_temp.require(a->'items'->0->>'catalog_item_id'=a->'items'->0->>'service_id','legacy response alias preserved');
 b=public.quote_order(pg_temp.ctx('request')||'{"branch_id":"10000000-0000-4000-8000-000000000002","booking_slot_id":"80000000-0000-4000-8000-000000000002"}'::jsonb,NULL);
 PERFORM pg_temp.require(a->>'subtotal_paise'=b->>'subtotal_paise','common pricing across branches');
 placed=public.place_order(pg_temp.ctx('request'),gen_random_uuid());
 SELECT * INTO line FROM public.order_items WHERE order_id=(placed->>'order_id')::uuid AND service_id='70000000-0000-4000-8000-000000000001';
 PERFORM pg_temp.require(FOUND AND line.unit_price_paise=10000 AND line.minimum_quantity_snapshot=1,'service snapshots stored');
 UPDATE public.services SET unit_price_paise=15000,minimum_quantity=2 WHERE id='70000000-0000-4000-8000-000000000001';
 PERFORM pg_temp.require((SELECT unit_price_paise=10000 AND minimum_quantity_snapshot=1 AND amount_paise=20000 FROM public.order_items WHERE id=line.id),'historical order unchanged after repricing');
 invoice=public.finalize_order_invoice(jsonb_build_object('order_id',placed->>'order_id','action','issue','expected_version',placed->'version','quantities',jsonb_build_array(jsonb_build_object('order_item_id',line.id,'actual_quantity',1))),gen_random_uuid());
 PERFORM pg_temp.require(invoice->>'total_paise'='10000','invoice uses agreed price and minimum');
 UPDATE public.services SET is_active=false WHERE id='70000000-0000-4000-8000-000000000001';
 BEGIN DELETE FROM public.services WHERE id='70000000-0000-4000-8000-000000000001'; RAISE EXCEPTION 'Referenced service deletion allowed'; EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN NULL; END;
 role_result=public.save_access_role('{"code":"validation_saved","name":"Validation saved","description":"Isolated role RPC","status":"active","reason":"Isolated validation","permissions":[{"workspace":"admin","module":"orders","action":"view"}]}'::jsonb,gen_random_uuid());
 PERFORM pg_temp.require(role_result->>'role_id' IS NOT NULL,'role-save RPC');
 PERFORM pg_temp.require((public.list_audit_events('{"limit":20}'::jsonb,NULL)->'events') IS NOT NULL,'audit RPC includes legacy and renamed tables');
END $orders$;
RESET ROLE;
DO $protected$
BEGIN
 BEGIN UPDATE public.roles SET name='Forbidden' WHERE is_system_protected; RAISE EXCEPTION 'Protected role changed'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN DELETE FROM public.roles WHERE is_system_protected; RAISE EXCEPTION 'Protected role deleted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN UPDATE public.role_assignments SET is_active=false WHERE branch_id IS NULL; SET CONSTRAINTS ALL IMMEDIATE; RAISE EXCEPTION 'Last Admin revoked'; EXCEPTION WHEN check_violation THEN NULL; END;
END $protected$;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $anon$
BEGIN
 PERFORM pg_temp.require(public.admin_session()->>'allowed'='false','anonymous Admin denied');
 BEGIN INSERT INTO public.services(code,name,category,description,billing_unit,unit_price_paise,minimum_quantity,turnaround_minutes) VALUES('DENIED','Denied','Validation','Must be denied','kg',100,1,60); RAISE EXCEPTION 'Anonymous service write allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $anon$;
RESET ROLE;
SELECT pg_temp.actor('root');
SET LOCAL ROLE authenticated;
DO $staff$ DECLARE result jsonb; BEGIN
 result=public.record_attendance_day(jsonb_build_object('staff_id','30000000-0000-4000-8000-000000000001','branch_id','10000000-0000-4000-8000-000000000001','attendance_date',current_date,'day_status','absent','reason','Isolated migration validation'),gen_random_uuid());
 PERFORM pg_temp.require(result->>'attendance_id' IS NOT NULL,'staff RPC after role/table renames');
END $staff$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
SET LOCAL ROLE service_role;
DO $edge$ DECLARE result jsonb; role_id uuid; BEGIN
 SELECT id INTO role_id FROM public.roles WHERE code='validation_saved';
 result=public.execute_edge_operation('manage_staff_access',jsonb_build_object('claims',pg_temp.ctx('root'),'request_id',gen_random_uuid(),'input',jsonb_build_object('action','grant','profile_id','30000000-0000-4000-8000-000000000002','branch_id','10000000-0000-4000-8000-000000000001','role_id',role_id,'reason','Isolated migration validation')));
 PERFORM pg_temp.require(result->>'membership_id' IS NOT NULL,'verified Super Admin staff-access RPC');
END $edge$;
RESET ROLE;
DO $compile$ DECLARE actor uuid; BEGIN
 SELECT id INTO actor FROM public.profiles WHERE user_type='super_admin';
 BEGIN PERFORM private.rpc_finance('schema_probe','{}',actor,NULL); RAISE EXCEPTION 'Unexpected finance probe success'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 BEGIN PERFORM private.rpc_staff('schema_probe','{}',actor,NULL); RAISE EXCEPTION 'Unexpected staff probe success'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
END $compile$;
SELECT 'PASS: branch/workspace RLS, protected profile type, revocation/expiry, protected/last Admin, service CRUD constraints, old/new RPC contracts, common pricing, order snapshots, invoice finalization, role-save and audit RPCs' AS result;
ROLLBACK;
