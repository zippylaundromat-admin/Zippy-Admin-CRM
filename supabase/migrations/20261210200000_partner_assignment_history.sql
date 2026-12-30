-- New clients can read active work and server-confirmed completions atomically.
CREATE FUNCTION public.partner_assignment_snapshot() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(entry ORDER BY scheduled_start,id),'[]'::jsonb)
  FROM (
    SELECT f.scheduled_start,f.id,jsonb_build_object(
      'id',f.id,'order_number',o.order_number,'assignment_version',f.assignment_version,
      'staff_id',f.assigned_staff_id,'branch_id',f.branch_id,'branch_name',b.name,
      'type',f.type,'status',f.status,'starts_at',f.scheduled_start,'ends_at',f.scheduled_end,
      'completed_at',f.completed_at,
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

REVOKE ALL ON FUNCTION public.partner_assignment_snapshot() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_assignment_snapshot() TO authenticated;
NOTIFY pgrst, 'reload schema';
