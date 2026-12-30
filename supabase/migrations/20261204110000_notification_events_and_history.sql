-- Pending local migration: notification side effects only; no business transition rules change.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';

CREATE INDEX notifications_recipient_history ON public.notifications(recipient_id,category,created_at DESC,id DESC) WHERE dismissed_at IS NULL;
CREATE INDEX notifications_recipient_unread ON public.notifications(recipient_id,category) WHERE dismissed_at IS NULL AND read_at IS NULL;

CREATE UNIQUE INDEX notification_job_once ON private.integration_jobs(aggregate_id)
 WHERE kind='dispatch_notification' AND aggregate_id IS NOT NULL;

CREATE FUNCTION private.queue_notification_job() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO private.integration_jobs(kind,deduplication_key,aggregate_type,aggregate_id,payload)
 VALUES('dispatch_notification','notification:'||NEW.id::text,'notification',NEW.id,jsonb_build_object('notification_id',NEW.id))
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.queue_notification_job() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER notification_queue_once AFTER INSERT ON public.notifications
 FOR EACH ROW EXECUTE FUNCTION private.queue_notification_job();

CREATE FUNCTION private.enqueue_business_notification(
 p_recipient uuid,p_order uuid,p_fulfillment uuid,p_application text,p_event text,
 p_title text,p_body text,p_type text,p_key text,p_data jsonb DEFAULT '{}'
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_order public.orders%ROWTYPE;v_data jsonb;
BEGIN
 IF p_recipient IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_recipient AND status='active' AND merged_into_profile_id IS NULL) THEN RETURN; END IF;
 PERFORM private.rpc_require(p_application IN ('customer','partner') AND jsonb_typeof(p_data)='object','invalid_notification_event');
 SELECT * INTO v_order FROM public.orders WHERE id=p_order;
 PERFORM private.rpc_require(FOUND,'notification_order_unavailable');
 v_data=jsonb_strip_nulls(p_data||jsonb_build_object('application',p_application,'event',p_event,'type',p_type,
   'profileId',p_recipient,'order_id',p_order,'orderId',v_order.order_number,'order_number',v_order.order_number,
   'branchId',v_order.branch_id,'fulfillment_id',p_fulfillment));
 INSERT INTO public.notifications(created_at,recipient_id,order_id,fulfillment_id,category,title,body,data,channels,deduplication_key)
 VALUES(clock_timestamp(),p_recipient,p_order,p_fulfillment,CASE p_application WHEN 'customer' THEN 'order_update' ELSE 'assignment_update' END,
   p_title,p_body,v_data,ARRAY['push'],p_key||':'||p_application||':'||p_recipient::text)
 ON CONFLICT(deduplication_key) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION private.enqueue_business_notification(uuid,uuid,uuid,text,text,text,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.enqueue_order_staff_notifications(p_order uuid,p_event text,p_title text,p_body text,p_key text,p_data jsonb DEFAULT '{}')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_f public.order_fulfillments%ROWTYPE;
BEGIN
 FOR v_f IN SELECT DISTINCT ON (assigned_staff_id) * FROM public.order_fulfillments
   WHERE order_id=p_order AND assigned_staff_id IS NOT NULL AND status IN ('pending','accepted','on_the_way','arrived','customer_handover')
     AND private.is_active_staff(assigned_staff_id,branch_id)
   ORDER BY assigned_staff_id,CASE type WHEN 'delivery' THEN 0 ELSE 1 END,attempt_number DESC
 LOOP
   PERFORM private.enqueue_business_notification(v_f.assigned_staff_id,p_order,v_f.id,'partner',p_event,p_title,p_body,'orderUpdate',p_key,
     p_data||jsonb_build_object('staffId',v_f.assigned_staff_id,'assignmentVersion',v_f.assignment_version::text));
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.enqueue_order_staff_notifications(uuid,text,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;

-- Preserve the exact operational event audit; row triggers own notification generation.
CREATE OR REPLACE FUNCTION private.rpc_event(p_order_id uuid,p_fulfillment_id uuid,p_actor uuid,p_request_id uuid,p_event text,p_before text,p_after text,p_details jsonb DEFAULT '{}') RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 INSERT INTO public.order_events(order_id,fulfillment_id,event_type,actor_id,previous_status,new_status,visibility,details,request_id)
 VALUES(p_order_id,p_fulfillment_id,p_event,p_actor,p_before,p_after,'customer',p_details,p_request_id);
END $$;

CREATE FUNCTION private.notify_order_state() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_event text;v_title text;v_body text;v_type text='bookingUpdate';v_key text;v_fulfillment uuid;
BEGIN
 IF TG_OP='UPDATE' AND NEW.processing_status IS NOT DISTINCT FROM OLD.processing_status THEN RETURN NEW; END IF;
 v_event='order_'||NEW.processing_status;
 v_key='order:'||NEW.id::text||':'||NEW.processing_status;
 CASE NEW.processing_status
 WHEN 'placed' THEN v_title='Booking received';v_body='Your booking has been received.';v_type='orderConfirmation';
 WHEN 'confirmed' THEN v_title='Booking confirmed';v_body='Your branch has confirmed the booking.';
 WHEN 'scheduled' THEN v_title='Order scheduled';v_body='The schedule for your order is available.';
 WHEN 'picked_up' THEN v_title='Laundry collected';v_body='Your laundry has been collected and is awaiting branch receipt.';
 WHEN 'received' THEN v_title='Laundry received at branch';v_body='Your laundry has reached the branch for processing.';
 WHEN 'cleaning' THEN v_title='Laundry processing started';v_body='Your branch has started processing the laundry.';
 WHEN 'quality_check' THEN v_title='Laundry in quality check';v_body='Your laundry is undergoing a quality check.';
 WHEN 'ready' THEN v_title='Laundry ready';v_body='Your laundry is ready. View the order for collection or delivery details.';v_type='readyOrder';
 WHEN 'out_for_delivery' THEN
   v_title='Delivery on the way';v_body='Your delivery partner is on the way.';
   SELECT id INTO v_fulfillment FROM public.order_fulfillments WHERE order_id=NEW.id AND type='delivery' AND status IN ('on_the_way','arrived','customer_handover') ORDER BY attempt_number DESC LIMIT 1;
   IF v_fulfillment IS NOT NULL THEN v_key='fulfillment:'||v_fulfillment::text||':delivery_started'; END IF;
 WHEN 'delivered' THEN v_title='Order delivered';v_body='The handover for your order is complete.';
 WHEN 'cancelled' THEN v_title='Order cancelled';v_body='Your order has been cancelled. Any applicable refund is handled separately.';
 ELSE RETURN NEW;
 END CASE;
 IF NEW.processing_status='picked_up' THEN v_key='order:'||NEW.id::text||':pickup_collected'; END IF;
 PERFORM private.enqueue_business_notification(NEW.customer_id,NEW.id,v_fulfillment,'customer',v_event,v_title,v_body,v_type,v_key);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.notify_order_state() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER notification_order_state AFTER INSERT OR UPDATE OF processing_status ON public.orders
 FOR EACH ROW EXECUTE FUNCTION private.notify_order_state();

CREATE FUNCTION private.notify_fulfillment_state() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_order public.orders%ROWTYPE;v_old_staff uuid;v_assignment_changed boolean;
 v_title text;v_body text;v_kind text;v_key text;v_data jsonb;v_event text;
BEGIN
 IF NEW.type NOT IN ('pickup','delivery') THEN RETURN NEW; END IF;
 SELECT * INTO v_order FROM public.orders WHERE id=NEW.order_id;
 IF TG_OP='UPDATE' THEN v_old_staff=OLD.assigned_staff_id; END IF;
 v_assignment_changed=NEW.assigned_staff_id IS DISTINCT FROM v_old_staff OR (TG_OP='UPDATE' AND NEW.assignment_version IS DISTINCT FROM OLD.assignment_version);
 v_data=jsonb_build_object('assignmentVersion',NEW.assignment_version::text,'fulfillmentVersion',NEW.version::text,
   'fulfillmentType',NEW.type,'staffId',NEW.assigned_staff_id,'assignedStaffId',NEW.assigned_staff_id,
   'assignedBranchId',NEW.branch_id,'previousStaffId',v_old_staff,'previousBranchId',CASE WHEN v_old_staff IS NOT NULL THEN NEW.branch_id END);
 IF v_assignment_changed THEN
   v_key='fulfillment:'||NEW.id::text||':assignment:'||NEW.assignment_version::text;
   IF v_old_staff IS NOT NULL AND v_old_staff IS DISTINCT FROM NEW.assigned_staff_id THEN
     PERFORM private.enqueue_business_notification(v_old_staff,NEW.order_id,NEW.id,'partner','assignment_removed',
       initcap(NEW.type)||' reassigned','This assignment has moved away from you. Refresh your assigned orders.',
       'reassigned',v_key||':removed',v_data||jsonb_build_object('staffId',v_old_staff));
   END IF;
   IF NEW.assigned_staff_id IS NOT NULL THEN
     v_kind=CASE WHEN v_old_staff IS NULL THEN 'assigned' ELSE 'reassigned' END;
     PERFORM private.enqueue_business_notification(NEW.assigned_staff_id,NEW.order_id,NEW.id,'partner','assignment_'||v_kind,
       CASE WHEN v_old_staff=NEW.assigned_staff_id THEN initcap(NEW.type)||' schedule updated' ELSE initcap(NEW.type)||' '||v_kind END,'An assignment is available. Refresh your assigned orders for the latest details.',v_kind,v_key||':current',v_data);
     PERFORM private.enqueue_business_notification(v_order.customer_id,NEW.order_id,NEW.id,'customer','assignment_updated',
       initcap(NEW.type)||' assignment updated','Your branch has updated the assignment or schedule for your order.','bookingUpdate',v_key,v_data-'staffId'-'assignedStaffId'-'previousStaffId');
   END IF;
 END IF;
 IF TG_OP='INSERT' OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 v_event='fulfillment_'||NEW.status;
 v_key='fulfillment:'||NEW.id::text||':state:'||NEW.version::text||':'||NEW.status;
 IF NEW.status IN ('cancelled','rejected','failed','rescheduled') THEN
   PERFORM private.enqueue_business_notification(NEW.assigned_staff_id,NEW.order_id,NEW.id,'partner',v_event,
     initcap(NEW.type)||' assignment updated','The assignment is '||replace(NEW.status,'_',' ')||'. Refresh your assigned orders.',
     'orderUpdate',v_key,v_data);
 END IF;
 CASE
 WHEN NEW.status='on_the_way' THEN
   v_title=initcap(NEW.type)||' on the way';v_body='Your '||NEW.type||' partner is on the way.';
   IF NEW.type='delivery' THEN v_key='fulfillment:'||NEW.id::text||':delivery_started'; END IF;
 WHEN NEW.status='arrived' THEN v_title=initcap(NEW.type)||' partner arrived';v_body='Your '||NEW.type||' partner has arrived.';
 WHEN NEW.status='customer_handover' AND NEW.type='pickup' THEN
   v_title='Laundry collected';v_body='Your laundry has been collected and is awaiting branch receipt.';
   v_key='order:'||NEW.order_id::text||':pickup_collected';
 WHEN NEW.status='customer_handover' AND NEW.type='delivery' THEN
   v_title='Delivery handover confirmed';v_body='Your customer handover has been confirmed.';
 WHEN NEW.status IN ('completed','branch_received') AND NEW.type='pickup' THEN
   v_title='Laundry received at branch';v_body='Your laundry has reached the branch for processing.';
   v_key='order:'||NEW.order_id::text||':received';
 WHEN NEW.status IN ('failed','rescheduled','rejected') THEN
   v_title=initcap(NEW.type)||' update';v_body='Your branch has updated the '||NEW.type||' arrangements. View the order for details.';
 ELSE RETURN NEW;
 END CASE;
 PERFORM private.enqueue_business_notification(v_order.customer_id,NEW.order_id,NEW.id,'customer',v_event,
   v_title,v_body,'bookingUpdate',v_key,v_data-'staffId'-'assignedStaffId'-'previousStaffId');
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.notify_fulfillment_state() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER notification_fulfillment_state AFTER INSERT OR UPDATE ON public.order_fulfillments
 FOR EACH ROW EXECUTE FUNCTION private.notify_fulfillment_state();

CREATE FUNCTION private.notify_invoice_state() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_order public.orders%ROWTYPE;v_title text;v_body text;
BEGIN
 IF TG_OP='UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 IF NEW.status NOT IN ('issued','void') THEN RETURN NEW; END IF;
 IF NEW.status='void' AND (TG_OP='INSERT' OR OLD.status<>'issued') THEN RETURN NEW; END IF;
 SELECT * INTO v_order FROM public.orders WHERE id=NEW.order_id;
 v_title=CASE WHEN NEW.document_type='credit_note' THEN 'Credit note' ELSE 'Invoice' END||CASE WHEN NEW.status='issued' THEN ' issued' ELSE ' voided' END;
 v_body=CASE WHEN NEW.status='issued' AND NEW.document_type='credit_note' THEN 'Your credit note is available. Any refund transfer is confirmed separately.' WHEN NEW.status='issued' THEN 'Your invoice is available. View the order for billing details.' ELSE 'Your branch has voided this billing document. View the order for current billing details.' END;
 PERFORM private.enqueue_business_notification(v_order.customer_id,NEW.order_id,NULL,'customer','invoice_'||NEW.status,
   v_title,v_body,'paymentUpdate','invoice:'||NEW.id::text||':'||NEW.status,jsonb_build_object('invoice_id',NEW.id,'document_type',NEW.document_type));
 PERFORM private.enqueue_order_staff_notifications(NEW.order_id,'invoice_'||NEW.status,v_title,'Billing details changed. Refresh your assigned orders before collection.','invoice:'||NEW.id::text||':'||NEW.status,jsonb_build_object('invoice_id',NEW.id));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.notify_invoice_state() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER notification_invoice_state AFTER INSERT OR UPDATE OF status ON public.invoices
 FOR EACH ROW EXECUTE FUNCTION private.notify_invoice_state();

CREATE FUNCTION private.notify_payment_state() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_order uuid;v_event text;v_title text;v_body text;
BEGIN
 IF TG_OP='UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 IF NEW.purpose NOT IN ('order','refund') THEN RETURN NEW; END IF;
 v_order=NEW.order_id;
 IF v_order IS NULL AND NEW.original_payment_id IS NOT NULL THEN SELECT order_id INTO v_order FROM public.payments WHERE id=NEW.original_payment_id; END IF;
 IF v_order IS NULL THEN RETURN NEW; END IF;
 v_event=CASE NEW.purpose WHEN 'refund' THEN 'refund_' ELSE 'payment_' END||NEW.status;
 CASE NEW.status
 WHEN 'pending' THEN v_title=CASE NEW.purpose WHEN 'refund' THEN 'Refund pending' ELSE 'Payment pending' END;v_body='This transaction is awaiting confirmation.';
 WHEN 'succeeded' THEN v_title=CASE NEW.purpose WHEN 'refund' THEN 'Refund confirmed' ELSE 'Payment confirmed' END;v_body='Your transaction has been verified. View the order for billing details.';
 WHEN 'failed' THEN v_title=CASE NEW.purpose WHEN 'refund' THEN 'Refund update' ELSE 'Payment update' END;v_body='The transaction was not successful. View your order for current billing details.';
 WHEN 'cancelled' THEN v_title='Transaction cancelled';v_body='This transaction has been cancelled. View the order for current billing details.';
 ELSE RETURN NEW;
 END CASE;
 PERFORM private.enqueue_business_notification(NEW.customer_id,v_order,NEW.fulfillment_id,'customer',v_event,v_title,v_body,
   'paymentUpdate','payment:'||NEW.id::text||':'||NEW.status,jsonb_build_object('payment_id',NEW.id,'purpose',NEW.purpose,'payment_status',NEW.status));
 PERFORM private.enqueue_order_staff_notifications(v_order,v_event,v_title,'Payment details changed. Refresh your assigned orders before collection.','payment:'||NEW.id::text||':'||NEW.status,jsonb_build_object('payment_id',NEW.id,'payment_status',NEW.status));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.notify_payment_state() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER notification_payment_state AFTER INSERT OR UPDATE OF status ON public.payments
 FOR EACH ROW EXECUTE FUNCTION private.notify_payment_state();

CREATE FUNCTION private.notification_history_actor() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid;
BEGIN
 PERFORM private.rpc_require(auth.role()='authenticated' AND NOT coalesce((auth.jwt()->>'is_anonymous')::boolean,false),'verified_user_required','42501');
 v_actor=private.current_profile_id();
 PERFORM private.rpc_require(v_actor IS NOT NULL,'active_profile_required','42501');
 PERFORM private.rpc_verified(v_actor);
 PERFORM private.rpc_require(EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND deleted_at IS NULL AND (banned_until IS NULL OR banned_until<=now())),'active_auth_user_required','42501');
 PERFORM private.rpc_require(EXISTS(SELECT 1 FROM auth.sessions WHERE id=(auth.jwt()->>'session_id')::uuid AND user_id=auth.uid() AND (not_after IS NULL OR not_after>now())),'active_auth_session_required','42501');
 RETURN v_actor;
END $$;
REVOKE ALL ON FUNCTION private.notification_history_actor() FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.list_notification_history(p_application text,p_limit integer DEFAULT 50,p_before timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid=private.notification_history_actor();v_category text;v_rows jsonb;v_count bigint;v_total bigint;v_more boolean;v_cursor jsonb;
BEGIN
 PERFORM private.rpc_require(p_application IN ('customer','partner') AND p_limit BETWEEN 1 AND 100 AND (p_before IS NULL)=(p_before_id IS NULL),'invalid_history_query');
 v_category=CASE p_application WHEN 'customer' THEN 'order_update' ELSE 'assignment_update' END;
 WITH page AS (
   SELECT n.* FROM public.notifications n WHERE n.recipient_id=v_actor AND n.category=v_category AND n.dismissed_at IS NULL
     AND (p_before IS NULL OR (n.created_at,n.id)<(p_before,p_before_id)) ORDER BY n.created_at DESC,n.id DESC LIMIT p_limit+1
 ), visible AS (SELECT * FROM page ORDER BY created_at DESC,id DESC LIMIT p_limit)
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'recipient_id',recipient_id,'order_id',order_id,'order_number',(SELECT o.order_number FROM public.orders o WHERE o.id=v.order_id),'fulfillment_id',fulfillment_id,'category',category,'title',title,'body',body,'data',data,'created_at',created_at,'read_at',read_at) ORDER BY created_at DESC,id DESC),'[]'),
   (SELECT count(*)>p_limit FROM page),
   (SELECT jsonb_build_object('created_at',created_at,'id',id) FROM visible ORDER BY created_at,id LIMIT 1)
 INTO v_rows,v_more,v_cursor FROM visible v;
 SELECT count(*),count(*) FILTER (WHERE read_at IS NULL) INTO v_total,v_count FROM public.notifications WHERE recipient_id=v_actor AND category=v_category AND dismissed_at IS NULL;
 RETURN jsonb_build_object('items',v_rows,'total_count',v_total,'unread_count',v_count,'has_more',v_more,'next_before',CASE WHEN v_more THEN v_cursor END);
END $$;
REVOKE ALL ON FUNCTION public.list_notification_history(text,integer,timestamptz,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.list_notification_history(text,integer,timestamptz,uuid) TO authenticated;

CREATE FUNCTION public.set_notification_history_read(p_application text,p_ids uuid[],p_read boolean DEFAULT true,p_expected_profile uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid=private.notification_history_actor();v_category text;v_expected bigint;v_found bigint;v_count bigint;
BEGIN
 PERFORM private.rpc_require(p_expected_profile=v_actor,'notification_account_changed','42501');
 PERFORM private.rpc_require(p_application IN ('customer','partner') AND p_read IS NOT NULL AND cardinality(p_ids) BETWEEN 1 AND 100 AND array_position(p_ids,NULL) IS NULL,'invalid_read_state_request');
 v_category=CASE p_application WHEN 'customer' THEN 'order_update' ELSE 'assignment_update' END;
 SELECT count(DISTINCT id) INTO v_expected FROM unnest(p_ids) id;
 SELECT count(*) INTO v_found FROM public.notifications WHERE id=ANY(p_ids) AND recipient_id=v_actor AND category=v_category;
 PERFORM private.rpc_require(v_expected=v_found,'notification_unavailable','42501');
 UPDATE public.notifications SET read_at=CASE WHEN p_read THEN coalesce(read_at,now()) END,
   dismissed_at=CASE WHEN p_read THEN dismissed_at END WHERE id=ANY(p_ids) AND recipient_id=v_actor AND category=v_category;
 SELECT count(*) INTO v_count FROM public.notifications WHERE recipient_id=v_actor AND category=v_category AND dismissed_at IS NULL AND read_at IS NULL;
 RETURN jsonb_build_object('unread_count',v_count,'updated_count',v_found);
END $$;
REVOKE ALL ON FUNCTION public.set_notification_history_read(text,uuid[],boolean,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_notification_history_read(text,uuid[],boolean,uuid) TO authenticated;

CREATE FUNCTION public.mark_all_notification_history_read(p_application text,p_expected_profile uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid=private.notification_history_actor();v_category text;v_updated bigint;
BEGIN
 PERFORM private.rpc_require(p_expected_profile=v_actor,'notification_account_changed','42501');
 PERFORM private.rpc_require(p_application IN ('customer','partner'),'invalid_history_application');
 v_category=CASE p_application WHEN 'customer' THEN 'order_update' ELSE 'assignment_update' END;
 UPDATE public.notifications SET read_at=now() WHERE recipient_id=v_actor AND category=v_category AND dismissed_at IS NULL AND read_at IS NULL;
 GET DIAGNOSTICS v_updated=ROW_COUNT;
 RETURN jsonb_build_object('updated_count',v_updated);
END $$;
REVOKE ALL ON FUNCTION public.mark_all_notification_history_read(text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mark_all_notification_history_read(text,uuid) TO authenticated;
COMMIT;
