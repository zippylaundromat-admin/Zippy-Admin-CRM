-- Service-only transactional bridge for the six Edge Functions. No credentials or policy values.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
ALTER TABLE private.integration_jobs
 ADD COLUMN request_hash text CHECK (request_hash ~ '^[0-9a-f]{64}$'),
 ADD COLUMN result_reference jsonb,
 ADD COLUMN lease_token uuid;
CREATE INDEX integration_jobs_aggregate ON private.integration_jobs(aggregate_type,aggregate_id,kind);
-- Freeze customer identity access while an approved deletion is in progress.
CREATE OR REPLACE FUNCTION private.current_profile_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p.id FROM public.profiles p WHERE p.auth_user_id=(SELECT auth.uid()) AND p.status='active' AND p.merged_into_profile_id IS NULL
 AND NOT EXISTS(SELECT 1 FROM public.privacy_requests r WHERE r.profile_id=p.id AND r.status='processing')
$$;
CREATE OR REPLACE FUNCTION private.rpc_lock_customer(p_customer_id uuid,p_branch_id uuid) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.profiles p WHERE p.id=p_customer_id AND p.status='active' AND p.merged_into_profile_id IS NULL FOR UPDATE;
 PERFORM private.rpc_require(FOUND,'record_unavailable','42501');
 PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.privacy_requests r WHERE r.profile_id=p_customer_id AND r.status='processing'),'account_deletion_in_progress','55000');
 PERFORM 1 FROM public.customer_branch_accounts a WHERE a.customer_id=p_customer_id AND a.branch_id=p_branch_id AND a.status='active' FOR UPDATE;
 PERFORM private.rpc_require(FOUND,'customer_branch_unavailable','42501');
END $$;

CREATE FUNCTION private.edge_backend_operation(p_operation text,p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 v_input jsonb=p_request->'input'; v_claims jsonb=p_request->'claims'; v_previous_claims text=current_setting('request.jwt.claims',true);
 v_actor uuid; v_auth uuid; v_branch uuid; v_target public.profiles%ROWTYPE; v_role public.access_roles%ROWTYPE; v_permission record;
 v_membership public.staff_memberships%ROWTYPE; v_job private.integration_jobs%ROWTYPE; v_payment public.payments%ROWTYPE; v_original public.payments%ROWTYPE;
 v_order public.orders%ROWTYPE; v_privacy public.privacy_requests%ROWTYPE; v_notification public.notifications%ROWTYPE;
 v_policy jsonb; v_result jsonb; v_data jsonb; v_hash text; v_key text; v_request_id uuid; v_id uuid; v_lease uuid;
 v_amount bigint; v_remaining bigint; v_reversal record; v_method text; v_provider text; v_event text; v_action text;
 v_old_status text;
BEGIN
 PERFORM private.rpc_require(auth.role()='service_role','service_only','42501');
 PERFORM private.rpc_require(jsonb_typeof(p_request)='object' AND octet_length(p_request::text)<=65536,'invalid_request');
 PERFORM private.rpc_require(p_operation=ANY(ARRAY['manage_staff_access','prepare_payment_session','finish_payment_session','prepare_payment_refund','finish_payment_refund','apply_payment_event','claim_notification','finish_notification','prepare_account_deletion','finish_account_deletion']),'unknown_edge_operation');
 IF p_operation IN ('manage_staff_access','prepare_payment_session','prepare_payment_refund') THEN
   PERFORM private.rpc_require(jsonb_typeof(v_claims)='object' AND v_claims->>'role'='authenticated' AND NOT coalesce((v_claims->>'is_anonymous')::boolean,false),'user_session_required','42501');
   v_auth=(v_claims->>'sub')::uuid;
   PERFORM 1 FROM auth.users WHERE id=v_auth AND deleted_at IS NULL AND (banned_until IS NULL OR banned_until<=now()) FOR SHARE;
   PERFORM private.rpc_require(FOUND,'active_auth_user_required','42501');
   PERFORM 1 FROM auth.sessions WHERE id=(v_claims->>'session_id')::uuid AND user_id=v_auth AND (not_after IS NULL OR not_after>now()) FOR SHARE;
   PERFORM private.rpc_require(FOUND,'active_auth_session_required','42501');
   PERFORM private.rpc_require((v_claims->>'exp')::bigint>extract(epoch FROM now()),'expired_session','42501');
   PERFORM set_config('request.jwt.claims',v_claims::text,true);
   v_actor=private.current_profile_id(); PERFORM private.rpc_require(v_actor IS NOT NULL,'active_profile_required','42501');
   PERFORM private.rpc_verified(v_actor);
   v_request_id=(p_request->>'request_id')::uuid; PERFORM private.rpc_require(v_request_id IS NOT NULL,'request_id_required');
   v_hash=encode(extensions.digest(convert_to(v_input::text,'UTF8'),'sha256'),'hex');
   v_key='edge:'||p_operation||':'||v_auth::text||':'||v_request_id::text;
   PERFORM pg_advisory_xact_lock(hashtextextended(v_key,0));
 END IF;

 IF p_operation='manage_staff_access' THEN
   PERFORM private.rpc_keys(v_input,ARRAY['action','profile_id','branch_id','role_id','reason','expected_updated_at','ends_at']);
   v_action=v_input->>'action'; v_branch=(v_input->>'branch_id')::uuid;
   PERFORM private.rpc_require(v_action IN ('grant','revoke'),'unsupported_access_action');
   PERFORM private.rpc_require(v_branch IS NOT NULL,'global_protected_access_requires_separate_bootstrap','55000');
   PERFORM private.rpc_permission(v_branch,'staff_accounts','manage_access');
   PERFORM pg_advisory_xact_lock(hashtextextended('staff-access-management',0));
   SELECT * INTO v_target FROM public.profiles WHERE id=(v_input->>'profile_id')::uuid FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND v_target.id<>v_actor AND v_target.status='active' AND v_target.identity_status='verified' AND v_target.auth_user_id IS NOT NULL,'eligible_independent_staff_profile_required','42501');
   PERFORM 1 FROM auth.users WHERE id=v_target.auth_user_id AND deleted_at IS NULL AND (banned_until IS NULL OR banned_until<=now()) AND (email_confirmed_at IS NOT NULL OR phone_confirmed_at IS NOT NULL) FOR SHARE;
   PERFORM private.rpc_require(FOUND,'verified_staff_auth_user_required','42501');
   IF v_branch IS NOT NULL THEN PERFORM 1 FROM public.branches WHERE id=v_branch AND is_active FOR SHARE; PERFORM private.rpc_require(FOUND,'active_branch_required'); END IF;
   SELECT * INTO v_role FROM public.access_roles WHERE id=(v_input->>'role_id')::uuid FOR SHARE;
   PERFORM private.rpc_require(FOUND AND v_role.status='active' AND NOT v_role.is_system_protected,'protected_or_inactive_role','42501');
   FOR v_permission IN SELECT * FROM public.access_role_permissions WHERE role_id=v_role.id ORDER BY id FOR SHARE LOOP
     PERFORM private.rpc_permission(v_branch,v_permission.module,v_permission.action,v_permission.workspace);
   END LOOP;
   SELECT * INTO v_job FROM private.integration_jobs WHERE deduplication_key=v_key FOR UPDATE;
   IF FOUND THEN PERFORM private.rpc_require(v_job.request_hash=v_hash,'idempotency_payload_mismatch','23514');v_result=v_job.result_reference;
   ELSE
     SELECT * INTO v_membership FROM public.staff_memberships WHERE profile_id=v_target.id AND branch_id IS NOT DISTINCT FROM v_branch AND role_id=v_role.id FOR UPDATE;
     IF FOUND THEN
       PERFORM private.rpc_require((v_input->>'expected_updated_at')::timestamptz=v_membership.updated_at,'stale_membership','40001');
       IF v_action='revoke' THEN UPDATE public.staff_memberships SET is_active=false WHERE id=v_membership.id;
       ELSE
         PERFORM private.rpc_require(v_input->>'ends_at' IS NULL OR (v_input->>'ends_at')::timestamptz>now(),'invalid_membership_end');
         UPDATE public.staff_memberships SET is_active=true,starts_at=now(),ends_at=(v_input->>'ends_at')::timestamptz,granted_by=v_actor WHERE id=v_membership.id;
       END IF;
       v_id=v_membership.id;
     ELSE
       PERFORM private.rpc_require(v_action='grant' AND v_input->>'expected_updated_at' IS NULL,'membership_unavailable');
       PERFORM private.rpc_require(v_input->>'ends_at' IS NULL OR (v_input->>'ends_at')::timestamptz>now(),'invalid_membership_end');
       INSERT INTO public.staff_memberships(profile_id,branch_id,role_id,granted_by,ends_at) VALUES(v_target.id,v_branch,v_role.id,v_actor,(v_input->>'ends_at')::timestamptz) RETURNING id INTO v_id;
     END IF;
     PERFORM private.rpc_reason(v_input->>'reason');
     SELECT jsonb_build_object('membership_id',id,'is_active',is_active,'updated_at',updated_at) INTO v_result FROM public.staff_memberships WHERE id=v_id;
     INSERT INTO private.integration_jobs(kind,deduplication_key,aggregate_type,aggregate_id,request_hash,result_reference,status,completed_at)
       VALUES('manage_staff_access',v_key,'staff_membership',v_id,v_hash,v_result,'completed',now());
     INSERT INTO private.audit_events(actor_id,action,entity_type,entity_id,branch_id,request_id,module,reason,redacted_details)
       VALUES(v_actor,'staff_access_'||v_action,'staff_membership',v_id,v_branch,v_request_id,'staff_accounts',v_input->>'reason',jsonb_build_object('profile_id',v_target.id,'role_id',v_role.id));
   END IF;

 ELSIF p_operation IN ('prepare_payment_session','prepare_payment_refund') THEN
   IF p_operation='prepare_payment_session' THEN
     PERFORM private.rpc_keys(v_input,ARRAY['order_id','method']);
     SELECT * INTO v_order FROM public.orders WHERE id=(v_input->>'order_id')::uuid;
     PERFORM private.rpc_require(FOUND,'order_unavailable','42501');
     IF v_order.customer_id<>v_actor THEN PERFORM private.rpc_permission(v_order.branch_id,'payments','manage'); END IF;
   ELSE
     PERFORM private.rpc_keys(v_input,ARRAY['payment_id','amount_paise','reason']);
     SELECT * INTO v_original FROM public.payments WHERE id=(v_input->>'payment_id')::uuid;
     PERFORM private.rpc_require(FOUND,'payment_unavailable','42501');
     PERFORM private.rpc_permission(v_original.branch_id,'payments','refund');
     SELECT * INTO v_order FROM public.orders WHERE id=v_original.order_id;
   END IF;
   v_policy=private.rpc_policy('payments'); v_provider=v_policy->>'provider';
   PERFORM private.rpc_require(v_provider ~ '^[a-z][a-z0-9_]{1,63}$','payment_provider_not_configured','55000');
   SELECT * INTO v_job FROM private.integration_jobs WHERE deduplication_key=v_key FOR UPDATE;
   IF FOUND THEN
     PERFORM private.rpc_require(v_job.request_hash=v_hash AND v_job.provider=v_provider,'idempotency_payload_or_provider_mismatch','23514');
     IF v_job.status='completed' THEN v_result=jsonb_build_object('completed',true,'result',v_job.result_reference);
     ELSE
       PERFORM private.rpc_require(v_job.status IN ('pending','failed') OR (v_job.status='processing' AND v_job.locked_until<now()),'operation_in_progress','40001');
       v_lease=gen_random_uuid(); UPDATE private.integration_jobs SET status='processing',attempts=attempts+1,locked_until=now()+interval '90 seconds',lease_token=v_lease WHERE id=v_job.id;
       SELECT * INTO v_payment FROM public.payments WHERE id=v_job.aggregate_id;
       PERFORM private.rpc_require(v_payment.status='pending','payment_not_pending');
       v_result=jsonb_build_object('completed',false,'job_id',v_job.id,'lease_token',v_lease,'payment',to_jsonb(v_payment));
     END IF;
   ELSE
     IF p_operation='prepare_payment_session' THEN
       PERFORM private.rpc_lock_customer(v_order.customer_id,v_order.branch_id);
       SELECT * INTO v_order FROM public.orders WHERE id=v_order.id FOR UPDATE;
       PERFORM private.rpc_require(v_order.processing_status<>'cancelled' AND v_order.pricing_status='finalized','finalized_live_order_required');
       PERFORM private.rpc_require(v_policy->>'session_amount_mode'='full_due','session_amount_policy_not_configured','55000');
       PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.branches WHERE id=v_order.branch_id AND is_active AND payment_policy->>'online_enabled'='true'),'online_payments_disabled','55000');
       v_method=v_input->>'method';
       PERFORM private.rpc_require(v_method IN ('upi','card','bank_transfer') AND v_policy->'allowed_methods' ? v_method,'payment_method_not_configured','55000');
       v_amount=private.rpc_order_due(v_order.id);PERFORM private.rpc_require(v_amount>0,'nothing_due');
       PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.payments WHERE order_id=v_order.id AND purpose='order' AND collection_source='gateway' AND status='pending'),'pending_gateway_payment_exists','40001');
       INSERT INTO public.payments(customer_id,branch_id,order_id,purpose,method,amount_paise,currency,provider,collection_source,recorded_by,idempotency_key)
         VALUES(v_order.customer_id,v_order.branch_id,v_order.id,'order',v_method,v_amount,v_order.currency,v_provider,'gateway',v_actor,v_key) RETURNING * INTO v_payment;
     ELSE
       PERFORM private.rpc_lock_customer(v_original.customer_id,v_original.branch_id);
       PERFORM 1 FROM public.orders WHERE id=v_original.order_id FOR UPDATE;
       SELECT * INTO v_original FROM public.payments WHERE id=v_original.id FOR UPDATE;
       PERFORM private.rpc_require(v_original.status='succeeded' AND v_original.collection_source='gateway' AND v_original.purpose='order' AND v_original.provider=v_provider AND v_original.provider_payment_id IS NOT NULL,'eligible_gateway_payment_required');
       PERFORM private.rpc_require(v_policy->>'refund_mode'='manual_approved' AND v_policy->>'refund_destination'='original_method','refund_policy_not_configured','55000');
       v_amount=(v_input->>'amount_paise')::bigint;PERFORM private.rpc_require(v_amount>0,'positive_refund_required');PERFORM private.rpc_reason(v_input->>'reason');
       SELECT v_original.amount_paise-coalesce(sum(amount_paise),0) INTO v_remaining FROM public.payments WHERE original_payment_id=v_original.id AND status IN ('pending','succeeded');
       PERFORM private.rpc_require(v_amount<=v_remaining,'refund_exceeds_unreserved_amount','23514');
       PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.invoices WHERE order_id=v_order.id AND document_type='credit_note' AND status='issued'),'issued_credit_note_required','55000');
       SELECT coalesce(sum(total_paise),0)-coalesce((SELECT sum(amount_paise) FROM public.payments WHERE order_id=v_order.id AND purpose='refund' AND status IN ('pending','succeeded')),0)
         INTO v_remaining FROM public.invoices WHERE order_id=v_order.id AND document_type='credit_note' AND status='issued';
       PERFORM private.rpc_require(v_amount<=v_remaining,'refund_exceeds_credit_note','23514');
       INSERT INTO public.payments(customer_id,branch_id,order_id,purpose,method,amount_paise,currency,provider,collection_source,recorded_by,idempotency_key,original_payment_id,refund_destination,reason)
         VALUES(v_original.customer_id,v_original.branch_id,v_original.order_id,'refund',v_original.method,v_amount,v_original.currency,v_provider,'gateway',v_actor,v_key,v_original.id,'original_method',v_input->>'reason') RETURNING * INTO v_payment;
     END IF;
     v_lease=gen_random_uuid();
     INSERT INTO private.integration_jobs(kind,provider,deduplication_key,aggregate_type,aggregate_id,payload,request_hash,status,attempts,locked_until,lease_token)
       VALUES(p_operation,v_provider,v_key,'payment',v_payment.id,jsonb_build_object('actor_id',v_actor,'request_id',v_request_id),v_hash,'processing',1,now()+interval '90 seconds',v_lease) RETURNING * INTO v_job;
     v_result=jsonb_build_object('completed',false,'job_id',v_job.id,'lease_token',v_lease,'payment',to_jsonb(v_payment));
   END IF;
   IF v_original.id IS NOT NULL THEN v_result=v_result||jsonb_build_object('original_provider_payment_id',v_original.provider_payment_id); END IF;

 ELSIF p_operation IN ('finish_payment_session','finish_payment_refund') THEN
   SELECT * INTO v_job FROM private.integration_jobs WHERE id=(p_request->>'job_id')::uuid FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND v_job.kind=CASE p_operation WHEN 'finish_payment_session' THEN 'prepare_payment_session' ELSE 'prepare_payment_refund' END,'job_unavailable');
   PERFORM private.rpc_require(v_job.lease_token=(p_request->>'lease_token')::uuid AND v_job.status='processing','stale_job_lease','40001');
   SELECT * INTO v_payment FROM public.payments WHERE id=v_job.aggregate_id FOR UPDATE;
   v_data=p_request->'result';
   IF p_operation='finish_payment_session' THEN
     PERFORM private.rpc_require(length(v_data->>'provider_order_id') BETWEEN 1 AND 200 AND length(v_data->>'checkout_url') BETWEEN 1 AND 2048,'invalid_provider_session');
     PERFORM private.rpc_require(v_payment.provider_order_id IS NULL OR v_payment.provider_order_id=v_data->>'provider_order_id','provider_order_conflict','23514');
     UPDATE public.payments SET provider_order_id=v_data->>'provider_order_id' WHERE id=v_payment.id;
     v_result=jsonb_build_object('payment_id',v_payment.id,'provider_order_id',v_data->>'provider_order_id','checkout_url',v_data->>'checkout_url','status',v_payment.status);
   ELSE
     PERFORM private.rpc_require(length(v_data->>'provider_refund_id') BETWEEN 1 AND 200,'invalid_provider_refund');
     UPDATE public.payments SET provider_refund_id=v_data->>'provider_refund_id' WHERE id=v_payment.id;
     v_result=jsonb_build_object('payment_id',v_payment.id,'provider_refund_id',v_data->>'provider_refund_id','status','pending');
   END IF;
   UPDATE private.integration_jobs SET status='completed',result_reference=v_result,completed_at=now(),locked_until=NULL WHERE id=v_job.id;
   INSERT INTO private.audit_events(actor_id,action,entity_type,entity_id,branch_id,request_id,module,redacted_details)
     VALUES((v_job.payload->>'actor_id')::uuid,p_operation,'payment',v_payment.id,v_payment.branch_id,(v_job.payload->>'request_id')::uuid,'payments',jsonb_build_object('provider',v_job.provider));

 ELSIF p_operation='apply_payment_event' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['provider','event_id','body_hash','event']);
   v_provider=p_request->>'provider';v_event=p_request->>'event_id';v_data=p_request->'event';
   PERFORM private.rpc_require(length(v_event) BETWEEN 1 AND 200 AND p_request->>'body_hash' ~ '^[0-9a-f]{64}$','invalid_event_identity');
   v_key='webhook:'||v_provider||':'||v_event;
   PERFORM pg_advisory_xact_lock(hashtextextended(v_key,0));
   SELECT * INTO v_job FROM private.integration_jobs WHERE provider=v_provider AND external_event_id=v_event FOR UPDATE;
   IF FOUND THEN
     PERFORM private.rpc_require(v_job.request_hash=p_request->>'body_hash','webhook_replay_payload_mismatch','23514');
     RETURN v_job.result_reference;
   END IF;
   PERFORM private.rpc_keys(v_data,ARRAY['payment_id','provider_order_id','provider_payment_id','provider_refund_id','type','amount_paise','currency']);
   SELECT * INTO v_payment FROM public.payments WHERE id=(v_data->>'payment_id')::uuid AND provider=v_provider;
   PERFORM private.rpc_require(FOUND,'payment_not_found');
   PERFORM private.rpc_lock_customer(v_payment.customer_id,v_payment.branch_id);
   PERFORM 1 FROM public.orders WHERE id=v_payment.order_id FOR UPDATE;
   IF v_payment.original_payment_id IS NOT NULL THEN PERFORM 1 FROM public.payments WHERE id=v_payment.original_payment_id FOR UPDATE; END IF;
   SELECT * INTO v_payment FROM public.payments WHERE id=v_payment.id FOR UPDATE;
   PERFORM private.rpc_require((v_data->>'amount_paise')::bigint=v_payment.amount_paise AND v_data->>'currency'=v_payment.currency,'provider_amount_or_currency_mismatch','23514');
   v_action=v_data->>'type'; v_old_status=v_payment.status;
   IF v_payment.purpose='refund' THEN
     PERFORM private.rpc_require(v_action IN ('refund_succeeded','refund_failed') AND v_payment.provider_refund_id=v_data->>'provider_refund_id','refund_event_mismatch');
   ELSE
     PERFORM private.rpc_require(v_payment.purpose='order' AND v_payment.collection_source='gateway' AND v_action IN ('payment_succeeded','payment_failed') AND v_payment.provider_order_id=v_data->>'provider_order_id','payment_event_mismatch');
     PERFORM private.rpc_require(length(v_data->>'provider_payment_id') BETWEEN 1 AND 200,'provider_payment_id_required');
   END IF;
   IF v_payment.status='pending' THEN
     IF v_action IN ('payment_succeeded','refund_succeeded') THEN
       IF v_payment.purpose='order' THEN
         PERFORM private.rpc_require(private.rpc_order_due(v_payment.order_id)>=v_payment.amount_paise AND EXISTS(SELECT 1 FROM public.orders WHERE id=v_payment.order_id AND processing_status<>'cancelled'),'payment_requires_finance_review','55000');
       END IF;
       UPDATE public.payments SET status='succeeded',verified_at=now(),settled_at=now(),provider_payment_id=CASE WHEN purpose='order' THEN v_data->>'provider_payment_id' ELSE provider_payment_id END WHERE id=v_payment.id;
       IF v_payment.purpose='order' THEN
         INSERT INTO public.payment_allocations(payment_id,order_id,amount_paise,allocation_type) VALUES(v_payment.id,v_payment.order_id,v_payment.amount_paise,'payment');
       ELSE
         v_remaining=v_payment.amount_paise;
         FOR v_reversal IN SELECT a.*,a.amount_paise-coalesce((SELECT sum(amount_paise) FROM public.payment_allocations WHERE reverses_allocation_id=a.id),0) AS available
           FROM public.payment_allocations a WHERE a.payment_id=v_payment.original_payment_id AND a.allocation_type='payment' ORDER BY a.id FOR UPDATE
         LOOP
           v_amount=least(v_remaining,v_reversal.available);
           IF v_amount>0 THEN INSERT INTO public.payment_allocations(payment_id,order_id,amount_paise,allocation_type,reverses_allocation_id) VALUES(v_payment.id,v_payment.order_id,v_amount,'reversal',v_reversal.id);v_remaining=v_remaining-v_amount;END IF;
           EXIT WHEN v_remaining=0;
         END LOOP;
         PERFORM private.rpc_require(v_remaining=0,'refund_allocation_review_required','55000');
       END IF;
     ELSE UPDATE public.payments SET status='failed',failure_reason='verified_provider_failure' WHERE id=v_payment.id;
     END IF;
   ELSE
     PERFORM private.rpc_require((v_payment.status='succeeded' AND v_action IN ('payment_succeeded','refund_succeeded')) OR (v_payment.status='failed' AND v_action IN ('payment_failed','refund_failed')),'conflicting_terminal_payment_event','23514');
     IF v_payment.purpose='order' AND v_payment.status='succeeded' THEN PERFORM private.rpc_require(v_payment.provider_payment_id=v_data->>'provider_payment_id','provider_payment_conflict','23514');END IF;
   END IF;
   v_result=jsonb_build_object('payment_id',v_payment.id,'processed',true);
   INSERT INTO private.integration_jobs(kind,provider,external_event_id,deduplication_key,aggregate_type,aggregate_id,request_hash,status,result_reference,completed_at)
     VALUES('payment_webhook',v_provider,v_event,v_key,'payment',v_payment.id,p_request->>'body_hash','completed',v_result,now());
   INSERT INTO private.audit_events(action,entity_type,entity_id,branch_id,module,redacted_details) VALUES('verified_'||v_action,'payment',v_payment.id,v_payment.branch_id,'payments',jsonb_build_object('provider',v_provider,'previous_status',v_old_status));

 ELSIF p_operation='claim_notification' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['job_id']);
   SELECT * INTO v_job FROM private.integration_jobs WHERE id=(p_request->>'job_id')::uuid AND kind='dispatch_notification' FOR UPDATE;
   PERFORM private.rpc_require(FOUND,'notification_job_unavailable');
   IF v_job.status='completed' THEN RETURN jsonb_build_object('completed',true,'result',v_job.result_reference); END IF;
   PERFORM private.rpc_require((v_job.status IN ('pending','failed') AND v_job.next_attempt_at<=now()) OR (v_job.status='processing' AND v_job.locked_until<now()),'notification_job_busy','40001');
   SELECT * INTO v_notification FROM public.notifications WHERE id=v_job.aggregate_id FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND EXISTS(SELECT 1 FROM public.profiles WHERE id=v_notification.recipient_id AND status='active'),'notification_recipient_unavailable');
   SELECT to_jsonb(p) INTO v_policy FROM public.user_preferences p WHERE profile_id=v_notification.recipient_id;
   PERFORM private.rpc_require(v_policy IS NOT NULL,'notification_preferences_required','55000');
   PERFORM private.rpc_require(v_notification.category IN ('order_update','assignment_update') AND v_policy->>'order_updates'='true','notification_channel_policy_not_configured','55000');
   PERFORM private.rpc_require(v_policy->>'push'='true','push_not_opted_in','55000');
   SELECT jsonb_agg(jsonb_build_object('device_id',id,'provider',push_provider,'token',push_token)) INTO v_data FROM public.notification_devices
     WHERE profile_id=v_notification.recipient_id AND permission_status='granted' AND revoked_at IS NULL;
   PERFORM private.rpc_require(v_data IS NOT NULL,'no_opted_in_push_devices','55000');
   v_lease=gen_random_uuid();UPDATE private.integration_jobs SET status='processing',attempts=attempts+1,locked_until=now()+interval '90 seconds',lease_token=v_lease WHERE id=v_job.id;
   v_result=jsonb_build_object('completed',false,'job_id',v_job.id,'lease_token',v_lease,'notification',jsonb_build_object('id',v_notification.id,'title',v_notification.title,'body',v_notification.body,'data',v_notification.data),'devices',v_data);

 ELSIF p_operation='finish_notification' THEN
   SELECT * INTO v_job FROM private.integration_jobs WHERE id=(p_request->>'job_id')::uuid AND kind='dispatch_notification' FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND v_job.lease_token=(p_request->>'lease_token')::uuid AND v_job.status='processing','stale_notification_lease','40001');
   v_data=p_request->'result';
   PERFORM private.rpc_require(v_data->>'accepted'='true' AND v_data->>'notification_id'=v_job.aggregate_id::text AND length(v_data->>'receipt_id') BETWEEN 1 AND 200,'verified_dispatch_receipt_required');
   UPDATE public.notifications SET delivery_state=delivery_state||jsonb_build_object('push',jsonb_build_object('status','accepted','receipt_id',v_data->>'receipt_id','accepted_at',now())) WHERE id=v_job.aggregate_id;
   v_result=jsonb_build_object('notification_id',v_job.aggregate_id,'accepted',true);
   UPDATE private.integration_jobs SET status='completed',completed_at=now(),locked_until=NULL,result_reference=v_result WHERE id=v_job.id;
   INSERT INTO private.audit_events(action,entity_type,entity_id,module) VALUES('notification_dispatched','notification',v_job.aggregate_id,'service_desk');

 ELSIF p_operation='prepare_account_deletion' THEN
   PERFORM private.rpc_keys(p_request,ARRAY['job_id','policy_version']);
   SELECT * INTO v_job FROM private.integration_jobs WHERE id=(p_request->>'job_id')::uuid AND kind='process_account_deletion' FOR UPDATE;
   PERFORM private.rpc_require(FOUND,'deletion_job_unavailable');
   IF v_job.status='completed' THEN RETURN jsonb_build_object('completed',true,'result',v_job.result_reference); END IF;
   v_policy=private.rpc_policy('privacy');
   PERFORM private.rpc_require(v_policy->>'deletion_policy_version'=p_request->>'policy_version' AND length(v_policy->>'deletion_policy_version') BETWEEN 1 AND 100 AND v_policy->>'deletion_executor'='approved_adapter_v1','approved_retention_policy_required','55000');
   PERFORM private.rpc_require((v_job.status IN ('pending','failed') AND v_job.next_attempt_at<=now()) OR (v_job.status='processing' AND v_job.locked_until<now()),'deletion_job_busy','40001');
   SELECT * INTO v_privacy FROM public.privacy_requests WHERE id=v_job.aggregate_id FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND v_privacy.status IN ('approved','processing') AND v_privacy.reviewed_by IS NOT NULL AND v_privacy.identity_verified_at IS NOT NULL,'approved_verified_privacy_request_required');
   SELECT * INTO v_target FROM public.profiles WHERE id=v_privacy.profile_id FOR UPDATE;
   IF v_job.payload ? 'auth_user_id' THEN
     PERFORM private.rpc_require(v_job.payload->>'profile_id'=v_target.id::text AND v_job.payload->>'policy_version'=p_request->>'policy_version'
       AND v_privacy.status='processing' AND (v_target.auth_user_id IS NULL OR v_target.auth_user_id=(v_job.payload->>'auth_user_id')::uuid),'deletion_identity_or_policy_changed','55000');
   ELSE PERFORM private.rpc_require(v_target.auth_user_id IS NOT NULL AND v_target.status='active','active_deletion_subject_required'); END IF;
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.staff_memberships WHERE profile_id=v_target.id AND is_active AND starts_at<=now() AND (ends_at IS NULL OR ends_at>now())),'active_staff_requires_access_review','55000');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.orders WHERE customer_id=v_target.id AND processing_status NOT IN ('delivered','cancelled')),'open_orders_require_review','55000');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.payments WHERE customer_id=v_target.id AND status='pending'),'pending_payments_require_review','55000');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.customer_balance_entries WHERE customer_id=v_target.id GROUP BY branch_id,balance_type,currency HAVING sum(amount_paise)<>0),'balances_require_review','55000');
   v_lease=gen_random_uuid();UPDATE private.integration_jobs SET status='processing',attempts=attempts+1,locked_until=now()+interval '90 seconds',lease_token=v_lease,
     payload=payload||jsonb_build_object('auth_user_id',coalesce((v_job.payload->>'auth_user_id')::uuid,v_target.auth_user_id),'profile_id',v_target.id,'policy_version',p_request->>'policy_version') WHERE id=v_job.id;
   UPDATE public.privacy_requests SET status='processing' WHERE id=v_privacy.id;
   v_result=jsonb_build_object('completed',false,'job_id',v_job.id,'lease_token',v_lease,'privacy_request_id',v_privacy.id,'profile_id',v_target.id,'auth_user_id',coalesce((v_job.payload->>'auth_user_id')::uuid,v_target.auth_user_id),'policy_version',p_request->>'policy_version');

 ELSIF p_operation='finish_account_deletion' THEN
   SELECT * INTO v_job FROM private.integration_jobs WHERE id=(p_request->>'job_id')::uuid AND kind='process_account_deletion' FOR UPDATE;
   PERFORM private.rpc_require(FOUND AND v_job.lease_token=(p_request->>'lease_token')::uuid AND v_job.status='processing','stale_deletion_lease','40001');
   SELECT * INTO v_privacy FROM public.privacy_requests WHERE id=v_job.aggregate_id FOR UPDATE;
   v_data=p_request->'result';v_policy=private.rpc_policy('privacy');
   PERFORM private.rpc_require(v_data->>'policy_version'=v_policy->>'deletion_policy_version' AND v_data->>'policy_version'=v_job.payload->>'policy_version'
     AND v_data->>'auth_user_id'=v_job.payload->>'auth_user_id' AND v_job.payload->>'profile_id'=v_privacy.profile_id::text
     AND v_data->>'privacy_request_id'=v_privacy.id::text AND v_data->>'completed'='true' AND jsonb_typeof(v_data->'retention_summary')='object','retention_executor_confirmation_required');
   SELECT * INTO v_target FROM public.profiles WHERE id=v_privacy.profile_id FOR UPDATE;
   PERFORM private.rpc_require(v_target.auth_user_id IS NULL AND v_target.status='anonymized' AND v_target.identity_status='anonymized' AND v_target.anonymized_at IS NOT NULL,'identity_cleanup_not_verified','55000');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM auth.users WHERE id=(v_data->>'auth_user_id')::uuid),'auth_deletion_not_verified','55000');
   UPDATE public.privacy_requests SET status='completed',retention_summary=v_data->'retention_summary',completed_at=now() WHERE id=v_privacy.id;
   v_result=jsonb_build_object('privacy_request_id',v_privacy.id,'completed',true);
   UPDATE private.integration_jobs SET status='completed',completed_at=now(),locked_until=NULL,result_reference=v_result WHERE id=v_job.id;
   INSERT INTO private.audit_events(action,entity_type,entity_id,module,redacted_details) VALUES('account_deletion_completed','privacy_request',v_privacy.id,'privacy',jsonb_build_object('policy_version',v_data->>'policy_version'));
 END IF;
 IF p_operation IN ('manage_staff_access','prepare_payment_session','prepare_payment_refund') THEN PERFORM set_config('request.jwt.claims',coalesce(v_previous_claims,''),true); END IF;
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION private.edge_backend_operation(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.edge_backend_operation(text,jsonb) TO service_role;
CREATE FUNCTION public.execute_edge_operation(p_operation text,p_request jsonb) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path='' AS $$ SELECT private.edge_backend_operation(p_operation,p_request) $$;
REVOKE ALL ON FUNCTION public.execute_edge_operation(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.execute_edge_operation(text,jsonb) TO service_role;
COMMENT ON FUNCTION public.execute_edge_operation(text,jsonb) IS 'Service-role-only bridge for deployed Edge Functions; never an application business RPC.';
COMMIT;
