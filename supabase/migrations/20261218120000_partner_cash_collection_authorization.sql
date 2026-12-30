-- Expose the order version needed by the existing cash-payment RPC and allow
-- only the assigned PIN rider to record cash for their delivery route.
DO $migration$
DECLARE
  snapshot_definition text := pg_get_functiondef('public.partner_assignment_snapshot()'::regprocedure);
  snapshot_old text := $old$'assignment_version',f.assignment_version,'version',f.version$old$;
  snapshot_new text := $new$'assignment_version',f.assignment_version,'version',f.version,'order_version',o.version$new$;
  snapshot_order_old text := $old_order$'id',f.id,'order_number',o.order_number$old_order$;
  snapshot_order_new text := $new_order$'id',f.id,'order_id',o.id,'order_number',o.order_number$new_order$;
  auth_definition text := pg_get_functiondef('private.rpc_authorize(text,jsonb,uuid)'::regprocedure);
  auth_old text := $old_auth$ELSIF p_operation='record_order_payment' THEN
     PERFORM private.rpc_permission(v_branch,'payments','manage');
     IF NOT private.has_permission(v_branch,'payments','manage','admin') AND NOT private.has_permission(v_branch,'payments','manage','crm') THEN
       SELECT * INTO v_f FROM public.order_fulfillments WHERE id=(p_request->>'fulfillment_id')::uuid AND order_id=v_o.id AND assigned_staff_id=p_actor;
       PERFORM private.rpc_require(FOUND AND private.can_access_fulfillment(v_f.id,'manage'),'assigned_collection_required','42501');
     END IF;$old_auth$;
  auth_new text := $new_auth$ELSIF p_operation='record_order_payment' THEN
     IF p_request->>'method'='cash' AND p_request->>'fulfillment_id' IS NOT NULL THEN
       SELECT * INTO v_f FROM public.order_fulfillments
       WHERE id=(p_request->>'fulfillment_id')::uuid
         AND order_id=v_o.id
         AND assigned_staff_id=p_actor;
       IF NOT (FOUND AND private.can_access_fulfillment(v_f.id,'manage')) THEN
         PERFORM private.rpc_permission(v_branch,'payments','manage');
       END IF;
     ELSE
       PERFORM private.rpc_permission(v_branch,'payments','manage');
       IF NOT private.has_permission(v_branch,'payments','manage','admin') AND NOT private.has_permission(v_branch,'payments','manage','crm') THEN
         SELECT * INTO v_f FROM public.order_fulfillments WHERE id=(p_request->>'fulfillment_id')::uuid AND order_id=v_o.id AND assigned_staff_id=p_actor;
         PERFORM private.rpc_require(FOUND AND private.can_access_fulfillment(v_f.id,'manage'),'assigned_collection_required','42501');
       END IF;
     END IF;$new_auth$;
BEGIN
  IF snapshot_definition IS NULL OR strpos(snapshot_definition,snapshot_old)=0 OR strpos(snapshot_definition,snapshot_order_old)=0 THEN
    RAISE EXCEPTION 'Cash collection migration guard: partner snapshot shape changed';
  END IF;
  IF auth_definition IS NULL OR strpos(auth_definition,auth_old)=0 THEN
    RAISE EXCEPTION 'Cash collection migration guard: authorization shape changed';
  END IF;
  snapshot_definition := replace(snapshot_definition,snapshot_order_old,snapshot_order_new);
  EXECUTE replace(snapshot_definition,snapshot_old,snapshot_new);
  EXECUTE replace(auth_definition,auth_old,auth_new);
END
$migration$;

NOTIFY pgrst,'reload schema';
