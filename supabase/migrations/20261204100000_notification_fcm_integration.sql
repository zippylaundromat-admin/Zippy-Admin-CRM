-- Notification integration only. Existing tables, columns, RLS and business RPCs stay intact.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';

CREATE FUNCTION public.manage_notification_device(
 p_installation_id uuid,p_application text,p_platform text,p_push_token text DEFAULT NULL,
 p_permission_status text DEFAULT 'denied',p_branch_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid;v_device public.notification_devices%ROWTYPE;
BEGIN
 PERFORM private.rpc_require(auth.role()='authenticated' AND NOT coalesce((auth.jwt()->>'is_anonymous')::boolean,false),'verified_user_required','42501');
 v_actor=private.current_profile_id();
 PERFORM private.rpc_require(v_actor IS NOT NULL,'active_profile_required','42501');
 PERFORM private.rpc_verified(v_actor);
 PERFORM private.rpc_require(EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND deleted_at IS NULL AND (banned_until IS NULL OR banned_until<=now())),'active_auth_user_required','42501');
 PERFORM private.rpc_require(EXISTS(SELECT 1 FROM auth.sessions WHERE id=(auth.jwt()->>'session_id')::uuid AND user_id=auth.uid() AND (not_after IS NULL OR not_after>now())),'active_auth_session_required','42501');
 PERFORM private.rpc_require(p_installation_id IS NOT NULL AND p_application IN ('customer','partner') AND p_platform IN ('android','ios') AND p_permission_status IN ('granted','denied','not_determined'),'invalid_device_registration');
 -- Null-token revocation remains possible after a staff membership is withdrawn.
 IF p_push_token IS NOT NULL THEN
   PERFORM private.rpc_require(p_permission_status='granted' AND length(p_push_token) BETWEEN 20 AND 4096 AND p_push_token !~ '[[:space:]]','invalid_push_token');
   IF p_application='partner' THEN
     PERFORM private.rpc_require(p_branch_id IS NOT NULL AND private.is_active_staff(v_actor,p_branch_id),'active_staff_scope_required','42501');
   END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('notification-device:'||v_actor::text||':'||p_application||':'||p_installation_id::text,0));
 SELECT * INTO v_device FROM public.notification_devices WHERE profile_id=v_actor AND application=p_application AND installation_id=p_installation_id FOR UPDATE;
 IF p_push_token IS NULL THEN
   UPDATE public.notification_devices SET permission_status=p_permission_status,revoked_at=now(),last_seen_at=now() WHERE id=v_device.id;
 ELSE
   -- A token owned by another profile is never transferred based on a client claim.
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.notification_devices WHERE push_provider='fcm' AND push_token=p_push_token AND (profile_id<>v_actor OR application<>p_application OR installation_id<>p_installation_id)),'device_token_requires_rotation','23505');
   INSERT INTO public.notification_devices(profile_id,application,installation_id,platform,push_provider,push_token,permission_status)
   VALUES(v_actor,p_application,p_installation_id,p_platform,'fcm',p_push_token,'granted')
   ON CONFLICT(profile_id,application,installation_id) DO UPDATE SET push_provider='fcm',platform=excluded.platform,push_token=excluded.push_token,permission_status='granted',revoked_at=NULL,last_seen_at=now();
 END IF;
 RETURN jsonb_build_object('profile_id',v_actor,'registered',p_push_token IS NOT NULL);
END $$;
REVOKE ALL ON FUNCTION public.manage_notification_device(uuid,text,text,text,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.manage_notification_device(uuid,text,text,text,text,uuid) TO authenticated;

CREATE FUNCTION public.notification_fcm_operation(p_operation text,p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_job private.integration_jobs%ROWTYPE;v_notification public.notifications%ROWTYPE;
 v_device public.notification_devices%ROWTYPE;v_entries jsonb;v_entry jsonb;v_result jsonb;v_hash text;v_status text;v_devices jsonb;v_branch uuid;
BEGIN
 PERFORM private.rpc_require(auth.role()='service_role','service_only','42501');
 PERFORM private.rpc_require(p_operation IN ('context','reserve','record','finish') AND jsonb_typeof(p_request)='object' AND octet_length(p_request::text)<=16384,'invalid_fcm_operation');
 SELECT * INTO v_job FROM private.integration_jobs WHERE id=(p_request->>'job_id')::uuid AND kind='dispatch_notification' FOR UPDATE;
 PERFORM private.rpc_require(FOUND,'notification_job_unavailable');
 SELECT * INTO v_notification FROM public.notifications WHERE id=v_job.aggregate_id FOR UPDATE;
 PERFORM private.rpc_require(FOUND,'notification_unavailable');
 SELECT branch_id INTO v_branch FROM public.orders WHERE id=v_notification.order_id;
 v_entries=coalesce(v_notification.delivery_state->'fcm_v1','{}'::jsonb);
 IF p_operation<>'record' THEN
   PERFORM private.rpc_require(v_job.status='processing' AND v_job.lease_token=(p_request->>'lease_token')::uuid AND v_job.locked_until>now(),'stale_notification_lease','40001');
 END IF;
 IF p_operation='context' THEN
   SELECT coalesce(jsonb_agg(jsonb_build_object('device_id',id,'token',push_token,'application',application,'platform',platform)),'[]') INTO v_devices
   FROM public.notification_devices WHERE profile_id=v_notification.recipient_id AND push_provider='fcm' AND application IN ('customer','partner') AND platform IN ('android','ios') AND permission_status='granted' AND revoked_at IS NULL AND (application<>'partner' OR private.is_active_staff(v_notification.recipient_id,v_branch)) AND application=(CASE v_notification.category WHEN 'order_update' THEN 'customer' WHEN 'assignment_update' THEN 'partner' END);
   RETURN jsonb_build_object('notification',to_jsonb(v_notification),'devices',v_devices,
     'phone_e164',(SELECT phone_e164 FROM public.profiles WHERE id=v_notification.recipient_id),
     'order_number',(SELECT order_number FROM public.orders WHERE id=v_notification.order_id),
     'branch_id',v_branch);
 ELSIF p_operation IN ('reserve','record') THEN
   SELECT * INTO v_device FROM public.notification_devices WHERE id=(p_request->>'device_id')::uuid AND profile_id=v_notification.recipient_id FOR UPDATE;
   PERFORM private.rpc_require(FOUND,'notification_device_unavailable');
   v_hash=encode(extensions.digest(convert_to(v_device.push_token,'UTF8'),'sha256'),'hex');
   v_entry=v_entries->v_device.id::text;
   IF p_operation='reserve' THEN
     IF v_entry->>'status' IN ('sent','invalid') THEN RETURN jsonb_build_object('send',false,'status',v_entry->>'status'); END IF;
     PERFORM private.rpc_require(v_entry IS NULL OR v_entry->>'status'='retryable','fcm_delivery_requires_review','55000');
     IF v_device.revoked_at IS NOT NULL OR v_device.permission_status<>'granted' OR v_device.push_provider<>'fcm' OR (v_device.application='partner' AND NOT private.is_active_staff(v_notification.recipient_id,v_branch)) OR v_device.application IS DISTINCT FROM (CASE v_notification.category WHEN 'order_update' THEN 'customer' WHEN 'assignment_update' THEN 'partner' END) OR v_hash IS DISTINCT FROM p_request->>'token_hash' THEN
       RETURN jsonb_build_object('send',false,'status','retired');
     END IF;
     PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.profiles WHERE id=v_notification.recipient_id AND status='active') AND NOT EXISTS(SELECT 1 FROM public.privacy_requests WHERE profile_id=v_notification.recipient_id AND status='processing'),'notification_recipient_unavailable','42501');
     PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.user_preferences WHERE profile_id=v_notification.recipient_id AND push AND order_updates) AND v_notification.category IN ('order_update','assignment_update'),'push_not_opted_in','55000');
     v_entry=jsonb_build_object('status','attempting','lease_token',p_request->>'lease_token','token_hash',v_hash,'attempted_at',now());
     v_result=jsonb_build_object('send',true);
   ELSE
     PERFORM private.rpc_require(v_entry->>'status'='attempting' AND v_entry->>'lease_token'=p_request->>'lease_token' AND v_entry->>'token_hash'=p_request->>'token_hash','stale_fcm_attempt','40001');
     v_status=p_request->>'status';
     PERFORM private.rpc_require(v_status IN ('sent','invalid','retryable','uncertain') AND (v_status<>'sent' OR (p_request->>'message_name' ~ '^projects/[a-z0-9-]+/messages/[^[:space:]]+$')),'invalid_fcm_receipt');
     v_entry=v_entry||jsonb_build_object('status',v_status,'recorded_at',now(),'message_name',p_request->>'message_name');
     IF v_status='invalid' AND v_hash=p_request->>'token_hash' AND v_device.push_provider='fcm' THEN
       UPDATE public.notification_devices SET revoked_at=now(),permission_status='denied' WHERE id=v_device.id;
     END IF;
     v_result=jsonb_build_object('recorded',true);
   END IF;
   UPDATE public.notifications SET delivery_state=delivery_state||jsonb_build_object('fcm_v1',v_entries||jsonb_build_object(v_device.id::text,v_entry)) WHERE id=v_notification.id;
   RETURN v_result;
 ELSE
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM jsonb_each(v_entries) e WHERE e.value->>'status' IN ('attempting','uncertain','retryable')),'fcm_delivery_not_terminal','55000');
   PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.notification_devices d WHERE d.profile_id=v_notification.recipient_id AND d.push_provider='fcm' AND d.application IN ('customer','partner') AND d.platform IN ('android','ios') AND d.permission_status='granted' AND d.revoked_at IS NULL AND (d.application<>'partner' OR private.is_active_staff(v_notification.recipient_id,v_branch)) AND d.application=(CASE v_notification.category WHEN 'order_update' THEN 'customer' WHEN 'assignment_update' THEN 'partner' END) AND coalesce(v_entries->d.id::text->>'status','') NOT IN ('sent','invalid')),'fcm_devices_remaining','40001');
   v_result=jsonb_build_object('notification_id',v_notification.id,'accepted',EXISTS(SELECT 1 FROM jsonb_each(v_entries) e WHERE e.value->>'status'='sent'));
   UPDATE public.notifications SET delivery_state=delivery_state||jsonb_build_object('push',v_result||jsonb_build_object('status',CASE WHEN (v_result->>'accepted')::boolean THEN 'accepted' ELSE 'no_active_devices' END,'accepted_at',now())) WHERE id=v_notification.id;
   UPDATE private.integration_jobs SET status='completed',completed_at=now(),locked_until=NULL,result_reference=v_result WHERE id=v_job.id;
   IF (v_result->>'accepted')::boolean THEN
     INSERT INTO private.audit_events(action,entity_type,entity_id,module,redacted_details) VALUES('notification_dispatched','notification',v_notification.id,'service_desk',jsonb_build_object('provider','fcm_http_v1'));
   END IF;
   RETURN v_result;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.notification_fcm_operation(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.notification_fcm_operation(text,jsonb) TO service_role;
COMMIT;
