-- CRM order review: accept/reject before fulfillment, with customer-visible audit
-- events and notifications. Existing permissions, RLS and workflow RPC remain the
-- only write path; this migration only extends that protected transition set.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS rejection_reason text;

DO $status_check$
DECLARE
  constraint_name text;
BEGIN
  SELECT c.conname INTO constraint_name
  FROM pg_constraint c
  JOIN pg_class r ON r.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = r.relnamespace
  WHERE n.nspname = 'public' AND r.relname = 'orders' AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%processing_status%'
    AND pg_get_constraintdef(c.oid) LIKE '%cancelled%'
    AND pg_get_constraintdef(c.oid) LIKE '%placed%'
    AND pg_get_constraintdef(c.oid) LIKE '%delivered%';
  IF constraint_name IS NULL THEN
    RAISE EXCEPTION 'CRM review migration guard: orders processing status constraint not found';
  END IF;
  EXECUTE format('ALTER TABLE public.orders DROP CONSTRAINT %I', constraint_name);
END
$status_check$;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_processing_status_check
  CHECK (processing_status IN ('placed','confirmed','scheduled','picked_up','received','cleaning','quality_check','ready','out_for_delivery','delivered','cancelled','rejected'));

DO $rejection_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = r.relnamespace
    WHERE n.nspname = 'public' AND r.relname = 'orders' AND c.conname = 'orders_rejection_reason_check'
  ) THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_rejection_reason_check
      CHECK (processing_status <> 'rejected' OR coalesce(length(btrim(rejection_reason)), 0) >= 3);
  END IF;
END
$rejection_check$;

DO $review_rpc$
DECLARE
  definition text;
  old_transition text := $old$WHEN 'confirm' THEN PERFORM private.rpc_require(v_old='placed','invalid_processing_transition');v_new='confirmed';$old$;
  new_transition text := $new$WHEN 'accept' THEN
     PERFORM private.rpc_require(v_old='placed','invalid_processing_transition');v_new='confirmed';
   WHEN 'confirm' THEN PERFORM private.rpc_require(v_old='placed','invalid_processing_transition');v_new='confirmed';
   WHEN 'reject' THEN
     v_reason=private.rpc_reason(p_request->>'reason');
     PERFORM private.rpc_require(v_old IN ('placed','confirmed','scheduled') AND NOT EXISTS(
       SELECT 1 FROM public.order_fulfillments WHERE order_id=v_order.id AND customer_handover_at IS NOT NULL
     ),'order_cannot_be_rejected');
     UPDATE public.order_fulfillments SET status='cancelled',outcome_reason=v_reason
       WHERE order_id=v_order.id AND status IN ('pending','accepted','on_the_way','arrived') AND customer_handover_at IS NULL;
     v_new='rejected';$new$;
  old_event text := $old$PERFORM private.rpc_event(v_order.id,NULL,p_actor,p_request_id,'processing_'||v_action,v_old,v_new);$old$;
  new_event text := $new$PERFORM private.rpc_event(v_order.id,NULL,p_actor,p_request_id,'processing_'||v_action,v_old,v_new,
     CASE WHEN v_action='reject' THEN jsonb_build_object('reason',v_reason) ELSE '{}'::jsonb END);$new$;
BEGIN
  SELECT pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL OR strpos(definition, old_transition) = 0 OR strpos(definition, old_event) = 0 THEN
    RAISE EXCEPTION 'CRM review migration guard: order processing RPC changed';
  END IF;
  definition := replace(definition, old_transition, new_transition);
  definition := replace(definition, old_event, new_event);
  definition := replace(definition,
    'UPDATE public.orders SET processing_status=v_new WHERE id=v_order.id RETURNING * INTO v_order;',
    'UPDATE public.orders SET processing_status=v_new,rejection_reason=CASE WHEN v_new=''rejected'' THEN v_reason ELSE rejection_reason END WHERE id=v_order.id RETURNING * INTO v_order;');
  EXECUTE definition;
END
$review_rpc$;

CREATE OR REPLACE FUNCTION private.notify_order_state() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_event text;v_title text;v_body text;v_type text='bookingUpdate';v_key text;v_fulfillment uuid;
BEGIN
 IF TG_OP='UPDATE' AND NEW.processing_status IS NOT DISTINCT FROM OLD.processing_status THEN RETURN NEW; END IF;
 v_event='order_'||NEW.processing_status;
 v_key='order:'||NEW.id::text||':'||NEW.processing_status;
 CASE NEW.processing_status
 WHEN 'placed' THEN v_title='Booking received';v_body='Your booking has been received.';v_type='orderConfirmation';
 WHEN 'confirmed' THEN v_title='Order accepted';v_body='Your branch has accepted the order.';
 WHEN 'rejected' THEN v_title='Order rejected';v_body='Your branch rejected the order.'||CASE WHEN coalesce(length(btrim(NEW.rejection_reason)),0)>0 THEN ' Reason: '||btrim(NEW.rejection_reason) ELSE '' END;v_type='orderUpdate';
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
 PERFORM private.enqueue_business_notification(NEW.customer_id,NEW.id,v_fulfillment,'customer',v_event,v_title,v_body,v_type,v_key,
   CASE WHEN NEW.processing_status='rejected' THEN jsonb_build_object('reason',NEW.rejection_reason) ELSE '{}'::jsonb END);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.notify_order_state() FROM PUBLIC,anon,authenticated;

NOTIFY pgrst, 'reload schema';
