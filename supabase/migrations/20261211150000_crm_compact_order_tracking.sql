-- A scoped invalidation key for live order tracking. No order data is broadcast.
CREATE TABLE public.crm_order_live_updates (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES public.branches(id),
  updated_at timestamptz NOT NULL
);
ALTER TABLE public.crm_order_live_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_order_live_updates FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.crm_order_live_updates TO authenticated;
CREATE POLICY crm_order_updates_branch_read ON public.crm_order_live_updates
FOR SELECT TO authenticated USING (private.workspace_can_read_order(branch_id,'crm'));
ALTER PUBLICATION supabase_realtime ADD TABLE public.crm_order_live_updates;

CREATE FUNCTION private.signal_crm_order_update() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target_id uuid; changed boolean;
BEGIN
  IF TG_TABLE_NAME='orders' THEN
    target_id := NEW.id;
    changed := TG_OP='INSERT' OR NEW.processing_status IS DISTINCT FROM OLD.processing_status;
  ELSE
    target_id := NEW.order_id;
    changed := TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.assignment_version IS DISTINCT FROM OLD.assignment_version
      OR NEW.confirmation_snapshot IS DISTINCT FROM OLD.confirmation_snapshot
      OR NEW.scheduled_start IS DISTINCT FROM OLD.scheduled_start
      OR NEW.scheduled_end IS DISTINCT FROM OLD.scheduled_end;
  END IF;
  IF changed THEN
    INSERT INTO public.crm_order_live_updates(order_id,branch_id,updated_at)
      VALUES(target_id,NEW.branch_id,clock_timestamp())
    ON CONFLICT(order_id) DO UPDATE SET branch_id=EXCLUDED.branch_id,updated_at=EXCLUDED.updated_at;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.signal_crm_order_update() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER crm_tracking_order_signal AFTER INSERT OR UPDATE OF processing_status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION private.signal_crm_order_update();
CREATE TRIGGER crm_tracking_fulfillment_signal AFTER INSERT OR UPDATE ON public.order_fulfillments
  FOR EACH ROW EXECUTE FUNCTION private.signal_crm_order_update();

CREATE OR REPLACE FUNCTION public.crm_delivery_workspace() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'routes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id',f.id,'order_id',f.order_id,'branch_id',f.branch_id,'type',f.type,
        'status',f.status,'staff_id',f.assigned_staff_id,'starts_at',f.scheduled_start,
        'ends_at',f.scheduled_end,'attempt',f.attempt_number,'accepted_at',f.accepted_at,
        'rider_name',p.full_name,'rider_phone',CASE WHEN p.status='active' THEN p.phone_e164 END,
        'handover_photo_id',f.confirmation_snapshot->>'evidence_attachment_id',
        'branch_photo_id',f.confirmation_snapshot->>'branch_evidence_attachment_id',
        'branch_offered_at',f.confirmation_snapshot->>'branch_offered_at',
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
      LEFT JOIN public.profiles p ON p.id=f.assigned_staff_id AND p.status<>'anonymized'
        AND p.merged_into_profile_id IS NULL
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
