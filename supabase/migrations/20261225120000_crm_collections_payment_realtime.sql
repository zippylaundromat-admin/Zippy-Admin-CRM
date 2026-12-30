-- Reuse the existing CRM invalidation channel for payment receipts and cash reconciliation.
-- No payment details are broadcast and existing payment RLS remains authoritative.
CREATE OR REPLACE FUNCTION private.signal_crm_payment_update() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.purpose = 'order' AND NEW.order_id IS NOT NULL THEN
    INSERT INTO public.crm_order_live_updates(order_id, branch_id, updated_at)
      VALUES (NEW.order_id, NEW.branch_id, clock_timestamp())
    ON CONFLICT (order_id) DO UPDATE
      SET branch_id = EXCLUDED.branch_id, updated_at = EXCLUDED.updated_at;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.signal_crm_payment_update() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER crm_collections_payment_signal
  AFTER INSERT OR UPDATE OF status, reconciled_at ON public.payments
  FOR EACH ROW EXECUTE FUNCTION private.signal_crm_payment_update();
