CREATE TABLE private.rider_pickup_drafts (
  fulfillment_id uuid REFERENCES public.order_fulfillments(id),
  assignment_version bigint NOT NULL,
  counts jsonb,
  attachment_id uuid REFERENCES public.order_attachments(id),
  offered_at timestamptz,
  PRIMARY KEY (fulfillment_id,assignment_version)
);
ALTER TABLE private.rider_pickup_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.rider_pickup_drafts FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.owns_pin_pickup(f public.order_fulfillments) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT coalesce(f.type='pickup' AND f.assigned_staff_id IS NOT NULL
    AND f.assigned_staff_id=(SELECT private.current_profile_id())
    AND (SELECT auth.jwt()->'app_metadata'->>'zippy_rider_pin')='true'
    AND private.active_pin_rider(f.assigned_staff_id,f.branch_id)
    AND EXISTS (
      SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
      WHERE s.user_id=(SELECT auth.uid()) AND s.id::text=(SELECT auth.jwt()->>'session_id')
        AND (s.not_after IS NULL OR s.not_after>now()) AND u.deleted_at IS NULL
        AND (u.banned_until IS NULL OR u.banned_until<=now())
    ),false);
$$;
REVOKE ALL ON FUNCTION private.owns_pin_pickup(public.order_fulfillments) FROM PUBLIC, anon, authenticated;

DO $migration$
DECLARE
  definition text := pg_get_functiondef('private.rpc_authorize(text,jsonb,uuid)'::regprocedure);
  anchor text := $old$PERFORM private.rpc_require(FOUND,'record_unavailable','42501');
   PERFORM private.rpc_permission(v_f.branch_id,'delivery','manage');$old$;
BEGIN
  IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
    RAISE EXCEPTION 'Unexpected fulfillment authorization definition';
  END IF;
  EXECUTE replace(definition,anchor,$new$PERFORM private.rpc_require(FOUND,'record_unavailable','42501');
   IF private.owns_pin_pickup(v_f) AND v_action IN ('accept','start','arrive','confirm_handover') THEN
     IF v_action='confirm_handover' THEN
       PERFORM private.rpc_require(EXISTS (SELECT 1 FROM private.rider_pickup_drafts d
         WHERE d.fulfillment_id=v_f.id AND d.assignment_version=v_f.assignment_version
           AND d.counts IS NOT NULL AND d.attachment_id=(p_request->>'evidence_attachment_id')::uuid),
         'pickup_evidence_required','42501');
     END IF;
     RETURN;
   END IF;
   PERFORM private.rpc_permission(v_f.branch_id,'delivery','manage');$new$);
END;
$migration$;

CREATE FUNCTION public.partner_pickup_draft(p_id uuid,p_assignment bigint,p_action text,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  f public.order_fulfillments%ROWTYPE;
  draft private.rider_pickup_drafts%ROWTYPE;
  evidence public.order_attachments%ROWTYPE;
  evidence_id uuid;
  object_path text;
  mime text := p_data->>'mime';
  photo_hash text := p_data->>'hash';
  photo_size bigint := (p_data->>'size')::bigint;
BEGIN
  SELECT * INTO f FROM public.order_fulfillments WHERE id=p_id FOR UPDATE;
  PERFORM private.rpc_require(FOUND AND private.owns_pin_pickup(f),
    'assignment_unavailable','42501');
  PERFORM private.rpc_require(f.assignment_version=p_assignment,'stale_assignment_version','40001');
  INSERT INTO private.rider_pickup_drafts(fulfillment_id,assignment_version)
    VALUES(p_id,p_assignment) ON CONFLICT DO NOTHING;
  SELECT * INTO draft FROM private.rider_pickup_drafts
    WHERE fulfillment_id=p_id AND assignment_version=p_assignment FOR UPDATE;
  IF p_action='counts' THEN
    PERFORM private.rpc_require(f.status='arrived','arrival_required');
    IF draft.counts IS NOT NULL THEN RETURN draft.counts; END IF;
    PERFORM private.rpc_require((p_data->>'garments')::int BETWEEN 1 AND 9999
      AND (p_data->>'bags')::int BETWEEN 1 AND 99
      AND length(coalesce(p_data->>'notes',''))<=800,'invalid_pickup_counts');
    draft.counts := jsonb_build_object('version',1,'garments',(p_data->>'garments')::int,
      'bags',(p_data->>'bags')::int,'notes',coalesce(p_data->>'notes',''),'savedAt',clock_timestamp());
    UPDATE private.rider_pickup_drafts SET counts=draft.counts
      WHERE fulfillment_id=p_id AND assignment_version=p_assignment;
    RETURN draft.counts;
  ELSIF p_action='offer_receipt' THEN
    PERFORM private.rpc_require(f.status IN ('customer_handover','completed','branch_received'),
      'confirmed_pickup_handover_required');
    IF draft.offered_at IS NULL AND f.status='customer_handover' THEN
      UPDATE private.rider_pickup_drafts SET offered_at=clock_timestamp()
        WHERE fulfillment_id=p_id AND assignment_version=p_assignment RETURNING offered_at INTO draft.offered_at;
    END IF;
    RETURN jsonb_build_object('offered_at',draft.offered_at);
  ELSIF p_action='prepare_photo' THEN
    PERFORM private.rpc_require(f.status='arrived' AND draft.counts IS NOT NULL,'saved_counts_required');
    PERFORM private.rpc_require(mime IN ('image/jpeg','image/png','image/webp')
      AND photo_hash ~ '^[0-9a-f]{64}$' AND photo_size BETWEEN 1 AND 10485760,'invalid_pickup_photo');
    SELECT * INTO evidence FROM public.order_attachments WHERE id=draft.attachment_id;
    IF NOT FOUND OR evidence.sha256 IS DISTINCT FROM photo_hash THEN
      evidence_id := gen_random_uuid();
      object_path := 'orders/'||f.order_id||'/fulfillments/'||f.id||'/'||evidence_id
        ||CASE mime WHEN 'image/jpeg' THEN '.jpg' WHEN 'image/png' THEN '.png' ELSE '.webp' END;
      INSERT INTO public.order_attachments(id,order_id,fulfillment_id,uploaded_by,purpose,storage_path,
        original_filename,mime_type,size_bytes,sha256,captured_at,source)
      VALUES(evidence_id,f.order_id,f.id,f.assigned_staff_id,'pickup_photo',object_path,
        'pickup'||right(object_path,4),mime,photo_size,photo_hash,clock_timestamp(),'camera')
      RETURNING * INTO evidence;
      UPDATE private.rider_pickup_drafts SET attachment_id=evidence.id
        WHERE fulfillment_id=p_id AND assignment_version=p_assignment;
    END IF;
    PERFORM private.rpc_require(evidence.sha256=photo_hash AND evidence.size_bytes=photo_size
      AND evidence.mime_type=mime,'pickup_photo_already_reserved');
    RETURN jsonb_build_object('id',evidence.id,'path',evidence.storage_path);
  END IF;
  RAISE EXCEPTION 'Invalid pickup action' USING ERRCODE='22023';
END;
$$;

CREATE FUNCTION public.verify_partner_pickup_photo(p_attachment uuid,p_hash text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  UPDATE public.order_attachments a
  SET status='approved',verified_at=coalesce(a.verified_at,clock_timestamp())
  FROM private.rider_pickup_drafts d JOIN public.order_fulfillments f ON f.id=d.fulfillment_id
    AND f.assignment_version=d.assignment_version
  WHERE a.id=p_attachment AND d.attachment_id=a.id AND a.sha256=p_hash
    AND a.status IN ('pending','approved') AND f.status='arrived'
    AND f.assigned_staff_id=a.uploaded_by
    AND EXISTS (SELECT 1 FROM storage.objects s WHERE s.bucket_id='order-evidence' AND s.name=a.storage_path);
  PERFORM private.rpc_require(FOUND,'pickup_photo_verification_failed','42501');
END;
$$;

CREATE FUNCTION public.confirm_partner_pickup(p_id uuid,p_assignment bigint,p_version bigint,p_attachment uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  f public.order_fulfillments%ROWTYPE;
  booked_items jsonb;
  booked_garments integer;
  booked_bags integer;
BEGIN
  SELECT * INTO f FROM public.order_fulfillments WHERE id=p_id;
  PERFORM private.rpc_require(FOUND AND private.owns_pin_pickup(f),'assignment_unavailable','42501');
  PERFORM private.rpc_require(f.assignment_version=p_assignment,'stale_assignment_version','40001');
  IF f.status='customer_handover' AND f.confirmation_snapshot->>'evidence_attachment_id'=p_attachment::text THEN
    RETURN jsonb_build_object('status',f.status);
  END IF;
  PERFORM private.rpc_require(EXISTS (SELECT 1 FROM private.rider_pickup_drafts d
    WHERE d.fulfillment_id=p_id AND d.assignment_version=p_assignment AND d.attachment_id=p_attachment
      AND d.counts IS NOT NULL),'pickup_evidence_required');
  SELECT bag_count INTO booked_bags FROM public.orders WHERE id=f.order_id;
  SELECT coalesce(sum(garment_count),0)::integer INTO booked_garments FROM public.order_items WHERE order_id=f.order_id;
  SELECT jsonb_agg(jsonb_build_object('order_item_id',i.id,'quantity',coalesce(i.actual_quantity,i.estimated_quantity)) ORDER BY i.position,i.id)
    INTO booked_items FROM public.order_items i WHERE i.order_id=f.order_id AND i.line_type IN ('service','garment','add_on','packaging');
  RETURN private.business_rpc('update_order_fulfillment',jsonb_build_object('fulfillment_id',p_id,
    'action','confirm_handover','expected_version',p_version,'expected_assignment_version',p_assignment,
    'confirmed_bag_count',booked_bags,'confirmed_garment_count',booked_garments,'confirmed_items',booked_items,
    'evidence_attachment_id',p_attachment),p_attachment);
END;
$$;

REVOKE ALL ON FUNCTION public.partner_pickup_draft(uuid,bigint,text,jsonb),
  public.confirm_partner_pickup(uuid,bigint,bigint,uuid), public.verify_partner_pickup_photo(uuid,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.partner_pickup_draft(uuid,bigint,text,jsonb),
  public.confirm_partner_pickup(uuid,bigint,bigint,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_partner_pickup_photo(uuid,text) TO service_role;

DO $migration$
DECLARE
  definition text := pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure);
  anchor text := $old$WHERE id=v_f.id;
   WHEN 'branch_receive' THEN$old$;
  receipt text := $old$UPDATE public.orders SET processing_status='received' WHERE id=v_order.id;
   WHEN 'complete' THEN$old$;
BEGIN
  IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
    RAISE EXCEPTION 'Unexpected customer handover definition';
  END IF;
  definition := replace(definition,anchor,$new$WHERE id=v_f.id;
     IF v_f.type='pickup' THEN
       UPDATE public.order_fulfillments f
         SET confirmation_snapshot=f.confirmation_snapshot||jsonb_build_object('observed_counts',d.counts)
         FROM private.rider_pickup_drafts d
         WHERE f.id=v_f.id AND d.fulfillment_id=f.id AND d.assignment_version=f.assignment_version
           AND d.attachment_id=(p_request->>'evidence_attachment_id')::uuid AND d.counts IS NOT NULL;
       UPDATE public.orders SET processing_status='picked_up' WHERE id=v_order.id
         AND processing_status IN ('placed','confirmed','scheduled');
       IF FOUND THEN
         INSERT INTO public.order_events(order_id,fulfillment_id,event_type,actor_id,previous_status,new_status,visibility,request_id)
           VALUES(v_order.id,v_f.id,'processing_pickup_collected',p_actor,v_order.processing_status,'picked_up','customer',p_request_id);
       END IF;
     END IF;
   WHEN 'branch_receive' THEN$new$);
  IF (length(definition)-length(replace(definition,receipt,'')))/length(receipt)<>1 THEN
    RAISE EXCEPTION 'Unexpected branch receipt definition';
  END IF;
  EXECUTE replace(definition,receipt,$new$UPDATE public.orders SET processing_status='received' WHERE id=v_order.id;
     INSERT INTO public.order_events(order_id,fulfillment_id,event_type,actor_id,previous_status,new_status,visibility,request_id)
       VALUES(v_order.id,v_f.id,'processing_pickup_received',p_actor,v_order.processing_status,'received','customer',p_request_id);
   WHEN 'complete' THEN$new$);
END;
$migration$;
CREATE OR REPLACE FUNCTION public.partner_assignment_snapshot() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(entry ORDER BY scheduled_start,id),'[]'::jsonb)
  FROM (
    SELECT f.scheduled_start,f.id,jsonb_build_object(
      'id',f.id,'order_number',o.order_number,'assignment_version',f.assignment_version,
      'staff_id',f.assigned_staff_id,'branch_id',f.branch_id,'branch_name',b.name,
      'type',f.type,'status',f.status,'starts_at',f.scheduled_start,'ends_at',f.scheduled_end,
      'completed_at',f.completed_at,
      'pickup_progress',CASE WHEN f.type='pickup' THEN jsonb_build_object(
        'version',f.version,'assigned_at',coalesce((SELECT max(e.created_at) FROM public.order_events e
          WHERE e.fulfillment_id=f.id AND e.event_type='fulfillment_assigned'),f.created_at),
        'started_at',(SELECT max(e.created_at) FROM public.order_events e WHERE e.fulfillment_id=f.id
          AND e.event_type='fulfillment_start'),
        'arrived_at',f.arrived_at,'collected_at',f.customer_handover_at,
        'counts',draft.counts,'offered_at',draft.offered_at) END,
      'total_paise',CASE WHEN f.completed_at IS NOT NULL THEN coalesce(
        (SELECT inv.total_paise FROM public.invoices inv WHERE inv.order_id=o.id
          AND inv.document_type='invoice' AND inv.status='issued' ORDER BY inv.revision DESC LIMIT 1),
        (SELECT sum(oi.amount_paise) FROM public.order_items oi WHERE oi.order_id=o.id),0) END,
      'customer_name',o.customer_snapshot->>'full_name',
      'phone',CASE WHEN f.completed_at IS NULL THEN o.customer_snapshot->>'phone_e164'
        ELSE right(o.customer_snapshot->>'phone_e164',4) END,'instructions',o.instructions,
      'address',CASE WHEN f.type='pickup' THEN o.pickup_address_snapshot ELSE o.delivery_address_snapshot END,
      'service',coalesce(items.service,''),
      'item_count',coalesce(items.item_count,0),'items',coalesce(items.lines,'[]'::jsonb),
      'priority',o.priority,'due_paise',greatest(0,private.rpc_order_balance(o.id))
    ) entry
    FROM public.order_fulfillments f
    JOIN public.orders o ON o.id=f.order_id AND o.branch_id=f.branch_id AND o.processing_status<>'cancelled'
    JOIN public.branches b ON b.id=f.branch_id
    LEFT JOIN private.rider_pickup_drafts draft ON draft.fulfillment_id=f.id
      AND draft.assignment_version=f.assignment_version
    LEFT JOIN LATERAL (
      SELECT string_agg(i.description,', ' ORDER BY i.position) AS service,
        sum(i.quantity) AS item_count,
        jsonb_agg(jsonb_build_object('name',i.description,'quantity',i.quantity) ORDER BY i.position)
          FILTER (WHERE i.quantity>0) AS lines
      FROM (
        SELECT oi.description,oi.position,coalesce(oi.garment_count,
          CASE WHEN oi.billing_unit IN ('piece','item') THEN coalesce(oi.actual_quantity,oi.estimated_quantity)::int ELSE 0 END) AS quantity
        FROM public.order_items oi WHERE oi.order_id=o.id AND oi.line_type IN ('service','garment','add_on','packaging')
      ) i
    ) items ON true
    WHERE (SELECT auth.jwt()->'app_metadata'->>'zippy_rider_pin')='true'
      AND f.assigned_staff_id=(SELECT private.current_profile_id())
      AND private.active_pin_rider(f.assigned_staff_id,f.branch_id)
      AND f.type IN ('pickup','delivery')
      AND ((f.completed_at IS NULL AND f.status IN ('pending','accepted','on_the_way','arrived','customer_handover'))
        OR (f.completed_at IS NOT NULL AND f.status IN ('branch_received','completed')))
  ) scoped;
$$;

CREATE OR REPLACE FUNCTION public.crm_delivery_workspace() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'routes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id',f.id,'order_id',f.order_id,'branch_id',f.branch_id,'type',f.type,
        'status',f.status,'staff_id',f.assigned_staff_id,'starts_at',f.scheduled_start,
        'slot_id',f.booking_slot_id,'version',f.version,'assignment_version',f.assignment_version,
        'response_at',f.responded_at,'arrived_at',f.arrived_at,'outcome_reason',f.outcome_reason,
        'response_reason',f.response_reason,'completed_at',f.completed_at,'handover_at',f.customer_handover_at,
        'branch_received_at',f.branch_received_at,
        'confirmed_bags',coalesce((f.confirmation_snapshot->'observed_counts'->>'bags')::int,f.confirmed_bag_count),
        'confirmed_garments',coalesce((f.confirmation_snapshot->'observed_counts'->>'garments')::int,f.confirmed_garment_count)
      ) ORDER BY f.scheduled_start DESC, f.id)
      FROM public.order_fulfillments f
      WHERE f.type IN ('pickup','delivery') AND private.crm_delivery_branch_allowed(f.branch_id,'view')
    ), '[]'::jsonb),
    'riders', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', p.id,'name',p.full_name,'phone',p.phone_e164,
        'branch_id',a.branch_id,'capacity',coalesce(t.rider_capacity,CASE WHEN c.roster_id IS NOT NULL THEN 1 ELSE 0 END),
        'available',CASE WHEN t.id IS NOT NULL THEN t.rider_availability='available' AND t.rider_capacity IS NOT NULL ELSE c.roster_id IS NOT NULL END)
        ORDER BY p.full_name,p.id,a.branch_id)
      FROM public.role_assignments a
      JOIN public.roles r ON r.id=a.role_id AND r.status='active'
      JOIN public.profiles p ON p.id=a.profile_id AND p.status='active' AND p.merged_into_profile_id IS NULL
      JOIN public.branches b ON b.id=a.branch_id AND b.is_active
      JOIN private.rider_pin_credentials c ON c.assignment_id=a.id AND private.active_pin_rider(p.id,a.branch_id)
      LEFT JOIN public.staff_terms t ON t.staff_id=p.id AND t.branch_id=a.branch_id AND t.employment_status='active'
        AND t.effective_from<=now() AND (t.effective_until IS NULL OR t.effective_until>now())
      WHERE a.is_active AND a.starts_at<=now() AND (a.ends_at IS NULL OR a.ends_at>now())
        AND private.crm_delivery_branch_allowed(a.branch_id,'view')
    ), '[]'::jsonb)
  );
$$;

NOTIFY pgrst, 'reload schema';
