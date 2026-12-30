-- A rider sees financial totals only for orders with a completed assignment
-- belonging to that rider. Payment allocations are reduced once per order.
CREATE FUNCTION public.partner_dashboard_snapshot(p_branch_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_actor uuid := private.current_profile_id();
  v_rows jsonb;
BEGIN
  IF (SELECT auth.jwt()->'app_metadata'->>'zippy_rider_pin') IS DISTINCT FROM 'true'
     OR v_actor IS NULL OR NOT coalesce(private.active_pin_rider(v_actor,p_branch_id),false) THEN
    RAISE EXCEPTION 'active_rider_required' USING ERRCODE='42501';
  END IF;

  WITH completed AS (
    SELECT f.order_id, bool_or(f.type='pickup') AS pickup_handover,
      bool_or(f.type='delivery') AS delivery_completed, max(f.completed_at) AS completed_at
    FROM public.order_fulfillments f
    WHERE f.assigned_staff_id=v_actor AND f.branch_id=p_branch_id
      AND f.type IN ('pickup','delivery') AND f.status='completed'
    GROUP BY f.order_id
  ), payment_methods AS (
    SELECT a.order_id,
      CASE WHEN p.purpose='refund' THEN original.method ELSE p.method END AS method,
      sum(CASE WHEN a.allocation_type='reversal' THEN -a.amount_paise ELSE a.amount_paise END) AS amount_paise
    FROM completed c
    JOIN public.payment_allocations a ON a.order_id=c.order_id
    JOIN public.payments p ON p.id=a.payment_id AND p.status='succeeded'
    LEFT JOIN public.payments original ON original.id=p.original_payment_id
    GROUP BY a.order_id, CASE WHEN p.purpose='refund' THEN original.method ELSE p.method END
  ), allocated AS (
    SELECT order_id, coalesce(sum(amount_paise),0)::bigint AS paid_paise,
      coalesce(sum(amount_paise) FILTER (WHERE method='upi'),0)::bigint AS upi_paise,
      coalesce(sum(amount_paise) FILTER (WHERE method='cash'),0)::bigint AS cash_paise,
      coalesce(sum(amount_paise) FILTER (WHERE method='wallet'),0)::bigint AS wallet_paise,
      coalesce(sum(amount_paise) FILTER (WHERE method NOT IN ('upi','cash','wallet') OR method IS NULL),0)::bigint AS other_paise
    FROM payment_methods GROUP BY order_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'order_id', o.id, 'order_number', o.order_number,
    'customer_name', coalesce(o.customer_snapshot->>'full_name','Customer'),
    'completed_at', c.completed_at,
    'pickup_handover', c.pickup_handover,
    'delivery_completed', c.delivery_completed,
    'upi_paise', coalesce(a.upi_paise,0),
    'cash_paise', coalesce(a.cash_paise,0),
    'wallet_paise', coalesce(a.wallet_paise,0),
    'other_paise', coalesce(a.other_paise,0),
    'collected_paise', coalesce(a.paid_paise,0),
    'pending_paise', private.rpc_order_balance(o.id)
  ) ORDER BY c.completed_at DESC,o.id),'[]'::jsonb)
    INTO v_rows
  FROM completed c
  JOIN public.orders o ON o.id=c.order_id AND o.branch_id=p_branch_id
  LEFT JOIN allocated a ON a.order_id=c.order_id;

  RETURN jsonb_build_object('staff_id',v_actor,'branch_id',p_branch_id,'transactions',v_rows);
END $$;
REVOKE ALL ON FUNCTION public.partner_dashboard_snapshot(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.partner_dashboard_snapshot(uuid) TO authenticated;

-- Reuse the existing order-id-only Realtime signal. Its new read policy
-- exposes no payment data and only matches this rider's completed routes.
CREATE POLICY crm_order_updates_completed_rider_read ON public.crm_order_live_updates
FOR SELECT TO authenticated USING (
  (SELECT auth.jwt()->'app_metadata'->>'zippy_rider_pin')='true'
  AND EXISTS (
    SELECT 1 FROM public.order_fulfillments f
    WHERE f.order_id=crm_order_live_updates.order_id
      AND f.branch_id=crm_order_live_updates.branch_id
      AND f.assigned_staff_id=(SELECT private.current_profile_id())
      AND f.type IN ('pickup','delivery') AND f.status='completed'
      AND private.active_pin_rider(f.assigned_staff_id,f.branch_id)
  )
);

CREATE FUNCTION private.signal_partner_dashboard_financial_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_order_id uuid; v_branch_id uuid;
BEGIN
  IF TG_TABLE_NAME='payments' THEN
    FOR v_order_id IN
      SELECT DISTINCT order_id FROM (
        SELECT NEW.order_id AS order_id
        UNION ALL
        SELECT a.order_id FROM public.payment_allocations a WHERE a.payment_id=NEW.id
      ) affected WHERE order_id IS NOT NULL
    LOOP
      SELECT branch_id INTO v_branch_id FROM public.orders WHERE id=v_order_id;
      IF FOUND THEN
        INSERT INTO public.crm_order_live_updates(order_id,branch_id,updated_at)
          VALUES(v_order_id,v_branch_id,clock_timestamp())
        ON CONFLICT(order_id) DO UPDATE SET updated_at=EXCLUDED.updated_at;
      END IF;
    END LOOP;
  ELSE
    v_order_id := CASE WHEN TG_OP='DELETE' THEN OLD.order_id ELSE NEW.order_id END;
    SELECT branch_id INTO v_branch_id FROM public.orders WHERE id=v_order_id;
    IF FOUND THEN
      INSERT INTO public.crm_order_live_updates(order_id,branch_id,updated_at)
        VALUES(v_order_id,v_branch_id,clock_timestamp())
      ON CONFLICT(order_id) DO UPDATE SET updated_at=EXCLUDED.updated_at;
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.signal_partner_dashboard_financial_change() FROM PUBLIC,anon,authenticated,service_role;

CREATE TRIGGER partner_dashboard_payment_signal AFTER INSERT OR UPDATE OF status ON public.payments
FOR EACH ROW EXECUTE FUNCTION private.signal_partner_dashboard_financial_change();
CREATE TRIGGER partner_dashboard_allocation_signal AFTER INSERT ON public.payment_allocations
FOR EACH ROW EXECUTE FUNCTION private.signal_partner_dashboard_financial_change();
CREATE TRIGGER partner_dashboard_invoice_signal AFTER INSERT OR UPDATE OF status,total_paise ON public.invoices
FOR EACH ROW EXECUTE FUNCTION private.signal_partner_dashboard_financial_change();
CREATE TRIGGER partner_dashboard_items_signal AFTER INSERT OR UPDATE OR DELETE ON public.order_items
FOR EACH ROW EXECUTE FUNCTION private.signal_partner_dashboard_financial_change();

NOTIFY pgrst,'reload schema';
