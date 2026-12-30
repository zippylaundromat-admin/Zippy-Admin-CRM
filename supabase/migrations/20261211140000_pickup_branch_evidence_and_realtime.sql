ALTER TABLE private.rider_pickup_drafts
  ADD COLUMN branch_attachment_id uuid REFERENCES public.order_attachments(id);

CREATE FUNCTION public.partner_prepare_branch_photo(p_id uuid,p_assignment bigint,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  f public.order_fulfillments%ROWTYPE;
  a public.order_attachments%ROWTYPE;
  evidence_id uuid;
  mime text := p_data->>'mime';
  photo_hash text := p_data->>'hash';
  photo_size bigint := (p_data->>'size')::bigint;
BEGIN
  SELECT * INTO f FROM public.order_fulfillments WHERE id=p_id FOR UPDATE;
  PERFORM private.rpc_require(FOUND AND private.owns_pin_pickup(f),'assignment_unavailable','42501');
  PERFORM private.rpc_require(f.assignment_version=p_assignment AND f.status='customer_handover',
    'confirmed_pickup_handover_required','40001');
  PERFORM private.rpc_require(mime IN ('image/jpeg','image/png','image/webp')
    AND photo_hash ~ '^[0-9a-f]{64}$' AND photo_size BETWEEN 1 AND 10485760,'invalid_pickup_photo');
  INSERT INTO private.rider_pickup_drafts(fulfillment_id,assignment_version) VALUES(p_id,p_assignment)
    ON CONFLICT DO NOTHING;
  SELECT e.* INTO a FROM private.rider_pickup_drafts d
    JOIN public.order_attachments e ON e.id=d.branch_attachment_id
    WHERE d.fulfillment_id=p_id AND d.assignment_version=p_assignment;
  IF f.confirmation_snapshot->>'branch_evidence_attachment_id' IS NOT NULL THEN
    PERFORM private.rpc_require(a.id IS NOT NULL,'branch_evidence_already_submitted','40001');
    RETURN jsonb_build_object('submitted',true);
  END IF;
  IF NOT FOUND OR a.sha256 IS DISTINCT FROM photo_hash THEN
    evidence_id := gen_random_uuid();
    INSERT INTO public.order_attachments(id,order_id,fulfillment_id,uploaded_by,purpose,storage_path,
      original_filename,mime_type,size_bytes,sha256,captured_at,source)
    VALUES(evidence_id,f.order_id,f.id,f.assigned_staff_id,'pickup_photo',
      'orders/'||f.order_id||'/fulfillments/'||f.id||'/'||evidence_id||
        CASE mime WHEN 'image/jpeg' THEN '.jpg' WHEN 'image/png' THEN '.png' ELSE '.webp' END,
      'branch-handover',mime,photo_size,photo_hash,clock_timestamp(),'camera')
    RETURNING * INTO a;
    UPDATE private.rider_pickup_drafts SET branch_attachment_id=a.id
      WHERE fulfillment_id=p_id AND assignment_version=p_assignment;
  END IF;
  RETURN jsonb_build_object('id',a.id,'path',a.storage_path);
END;
$$;

CREATE FUNCTION public.partner_resume_pickup_photo(p_id uuid,p_assignment bigint,p_branch_photo boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE f public.order_fulfillments%ROWTYPE; proof jsonb;
BEGIN
  SELECT * INTO f FROM public.order_fulfillments WHERE id=p_id;
  PERFORM private.rpc_require(FOUND AND private.owns_pin_pickup(f) AND f.assignment_version=p_assignment,
    'assignment_unavailable','42501');
  IF p_branch_photo AND f.confirmation_snapshot->>'branch_evidence_attachment_id' IS NOT NULL THEN
    RETURN jsonb_build_object('submitted',true);
  END IF;
  IF NOT p_branch_photo AND f.customer_handover_at IS NOT NULL THEN
    RETURN jsonb_build_object('submitted',true);
  END IF;
  PERFORM private.rpc_require(f.status=CASE WHEN p_branch_photo THEN 'customer_handover' ELSE 'arrived' END,
    'pickup_evidence_step_changed','40001');
  SELECT jsonb_build_object('id',a.id,'path',a.storage_path,'hash',a.sha256,'size',a.size_bytes,'version',f.version)
    INTO proof
    FROM private.rider_pickup_drafts d JOIN public.order_attachments a
      ON a.id=CASE WHEN p_branch_photo THEN d.branch_attachment_id ELSE d.attachment_id END
    JOIN storage.objects s ON s.bucket_id='order-evidence' AND s.name=a.storage_path
    WHERE d.fulfillment_id=p_id AND d.assignment_version=p_assignment AND a.uploaded_by=f.assigned_staff_id
      AND a.status IN ('pending','approved');
  RETURN proof;
END;
$$;

CREATE FUNCTION public.finish_partner_branch_photo(p_id uuid,p_assignment bigint,p_attachment uuid,p_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f public.order_fulfillments%ROWTYPE; offered timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO f FROM public.order_fulfillments WHERE id=p_id FOR UPDATE;
  PERFORM private.rpc_require(FOUND AND f.type='pickup' AND f.assignment_version=p_assignment
    AND private.active_pin_rider(f.assigned_staff_id,f.branch_id),'assignment_unavailable','42501');
  IF f.confirmation_snapshot->>'branch_evidence_attachment_id'=p_attachment::text THEN
    RETURN jsonb_build_object('offered_at',f.confirmation_snapshot->'branch_offered_at');
  END IF;
  PERFORM private.rpc_require(f.status='customer_handover'
    AND f.confirmation_snapshot->>'branch_evidence_attachment_id' IS NULL,'pickup_evidence_step_changed','40001');
  UPDATE public.order_attachments a SET status='approved',verified_at=coalesce(a.verified_at,offered)
    FROM private.rider_pickup_drafts d
    WHERE d.fulfillment_id=f.id AND d.assignment_version=p_assignment AND d.branch_attachment_id=a.id
      AND a.id=p_attachment AND a.fulfillment_id=f.id AND a.uploaded_by=f.assigned_staff_id
      AND a.sha256=p_hash AND a.status IN ('pending','approved')
      AND EXISTS(SELECT 1 FROM storage.objects s WHERE s.bucket_id='order-evidence' AND s.name=a.storage_path);
  PERFORM private.rpc_require(FOUND,'branch_photo_verification_failed','42501');
  UPDATE private.rider_pickup_drafts SET offered_at=offered
    WHERE fulfillment_id=f.id AND assignment_version=p_assignment;
  UPDATE public.order_fulfillments SET confirmation_snapshot=confirmation_snapshot||jsonb_build_object(
    'branch_evidence_attachment_id',p_attachment,'branch_offered_at',offered) WHERE id=f.id;
  RETURN jsonb_build_object('offered_at',offered);
END;
$$;
REVOKE ALL ON FUNCTION public.partner_prepare_branch_photo(uuid,bigint,jsonb),
  public.partner_resume_pickup_photo(uuid,bigint,boolean), public.finish_partner_branch_photo(uuid,bigint,uuid,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.partner_prepare_branch_photo(uuid,bigint,jsonb),
  public.partner_resume_pickup_photo(uuid,bigint,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finish_partner_branch_photo(uuid,bigint,uuid,text) TO service_role;

-- An older client can neither submit a photo-free handover nor complete a PIN pickup.
DO $migration$
DECLARE
  draft_def text := pg_get_functiondef('public.partner_pickup_draft(uuid,bigint,text,jsonb)'::regprocedure);
  orders_def text := pg_get_functiondef('private.rpc_orders(text,jsonb,uuid,uuid)'::regprocedure);
  draft_anchor text := $old$IF draft.offered_at IS NULL AND f.status='customer_handover' THEN$old$;
  receipt_anchor text := $old$WHEN 'branch_receive' THEN
     PERFORM private.rpc_require(v_f.type='pickup' AND v_f.status='customer_handover' AND v_f.customer_handover_at IS NOT NULL,'confirmed_pickup_handover_required','55000');$old$;
BEGIN
  IF (length(draft_def)-length(replace(draft_def,draft_anchor,'')))/length(draft_anchor)<>1
    OR (length(orders_def)-length(replace(orders_def,receipt_anchor,'')))/length(receipt_anchor)<>1 THEN
    RAISE EXCEPTION 'Unexpected pickup handover definition';
  END IF;
  EXECUTE replace(draft_def,draft_anchor,$new$PERFORM private.rpc_require(f.confirmation_snapshot->>'branch_evidence_attachment_id' IS NOT NULL,
      'branch_photo_required','55000');
    IF draft.offered_at IS NULL AND f.status='customer_handover' THEN$new$);
  EXECUTE replace(orders_def,receipt_anchor,receipt_anchor||$new$
     IF EXISTS (SELECT 1 FROM private.rider_pin_credentials c WHERE c.profile_id=v_f.assigned_staff_id)
       OR EXISTS (SELECT 1 FROM private.rider_pickup_drafts d WHERE d.fulfillment_id=v_f.id AND d.assignment_version=v_f.assignment_version) THEN
       PERFORM private.rpc_require(EXISTS (
         SELECT 1 FROM private.rider_pickup_drafts d JOIN public.order_attachments a ON a.id=d.branch_attachment_id
         JOIN storage.objects s ON s.bucket_id='order-evidence' AND s.name=a.storage_path
         WHERE d.fulfillment_id=v_f.id AND d.assignment_version=v_f.assignment_version AND d.offered_at IS NOT NULL
           AND a.id::text=v_f.confirmation_snapshot->>'branch_evidence_attachment_id'
           AND a.fulfillment_id=v_f.id AND a.uploaded_by=v_f.assigned_staff_id AND a.status='approved'
           AND a.verified_at IS NOT NULL),'branch_photo_required','55000');
     END IF;$new$);
END;
$migration$;

-- Publish only an invalidation key. The existing RPCs remain the source of order data.
CREATE TABLE public.pickup_live_updates (
  fulfillment_id uuid PRIMARY KEY REFERENCES public.order_fulfillments(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES public.branches(id),
  rider_id uuid NOT NULL REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL
);
ALTER TABLE public.pickup_live_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pickup_live_updates FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.pickup_live_updates TO authenticated;
CREATE POLICY pickup_updates_scoped_read ON public.pickup_live_updates FOR SELECT TO authenticated
USING (rider_id=(SELECT private.current_profile_id()) OR private.has_permission(branch_id,'delivery','view','crm'));
ALTER PUBLICATION supabase_realtime ADD TABLE public.pickup_live_updates;

CREATE FUNCTION private.signal_pickup_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.type='pickup' AND NEW.assigned_staff_id IS NOT NULL THEN
    IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.assignment_version IS DISTINCT FROM OLD.assignment_version
      OR NEW.confirmation_snapshot IS DISTINCT FROM OLD.confirmation_snapshot THEN
      INSERT INTO public.pickup_live_updates(fulfillment_id,branch_id,rider_id,updated_at)
        VALUES(NEW.id,NEW.branch_id,NEW.assigned_staff_id,clock_timestamp())
      ON CONFLICT(fulfillment_id) DO UPDATE SET branch_id=EXCLUDED.branch_id,
        rider_id=EXCLUDED.rider_id,updated_at=EXCLUDED.updated_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.signal_pickup_change() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER pickup_live_signal AFTER INSERT OR UPDATE ON public.order_fulfillments
  FOR EACH ROW EXECUTE FUNCTION private.signal_pickup_change();

CREATE FUNCTION private.signal_pickup_counts() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  INSERT INTO public.pickup_live_updates(fulfillment_id,branch_id,rider_id,updated_at)
    SELECT f.id,f.branch_id,f.assigned_staff_id,clock_timestamp() FROM public.order_fulfillments f
    WHERE f.id=NEW.fulfillment_id AND f.type='pickup' AND f.assignment_version=NEW.assignment_version
      AND f.assigned_staff_id IS NOT NULL
  ON CONFLICT(fulfillment_id) DO UPDATE SET branch_id=EXCLUDED.branch_id,
    rider_id=EXCLUDED.rider_id,updated_at=EXCLUDED.updated_at;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.signal_pickup_counts() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER pickup_counts_live_signal AFTER UPDATE OF counts ON private.rider_pickup_drafts
  FOR EACH ROW WHEN (OLD.counts IS DISTINCT FROM NEW.counts) EXECUTE FUNCTION private.signal_pickup_counts();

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
        'counts',draft.counts,'offered_at',f.confirmation_snapshot->'branch_offered_at') END,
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
        'branch_receipt_ready',CASE WHEN f.type='pickup' AND (EXISTS (SELECT 1 FROM private.rider_pin_credentials c
          WHERE c.profile_id=f.assigned_staff_id) OR EXISTS (SELECT 1 FROM private.rider_pickup_drafts d
          WHERE d.fulfillment_id=f.id AND d.assignment_version=f.assignment_version))
          THEN f.confirmation_snapshot->>'branch_evidence_attachment_id' IS NOT NULL ELSE true END,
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
