-- Configure the existing invoice RPC from verified production business settings.
-- The business is INR/Asia-Kolkata, the current branch has no GSTIN, all
-- existing order-item tax rates are zero, and no invoice numbers exist yet.
DO $$
DECLARE
  current_policy jsonb;
  settings_count integer;
BEGIN
  SELECT count(*) INTO settings_count FROM public.organization_settings WHERE singleton;
  IF settings_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one organization settings row';
  END IF;

  SELECT business_policies->'invoicing' INTO current_policy
  FROM public.organization_settings WHERE singleton FOR UPDATE;
  IF current_policy IS NOT NULL THEN
    RAISE EXCEPTION 'Invoicing policy is already configured; review it before changing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_settings
    WHERE singleton AND business_name = 'Zippy Laundry'
      AND currency = 'INR' AND timezone = 'Asia/Kolkata'
  ) THEN
    RAISE EXCEPTION 'Verified invoicing business settings changed';
  END IF;
  IF EXISTS (SELECT 1 FROM public.branches WHERE gstin IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.order_items WHERE tax_rate_bps <> 0)
     OR EXISTS (SELECT 1 FROM public.invoices) THEN
    RAISE EXCEPTION 'Existing GST, tax or invoice configuration needs review';
  END IF;

  UPDATE public.organization_settings
  SET business_policies = jsonb_set(
    coalesce(business_policies, '{}'::jsonb), '{invoicing}',
    jsonb_build_object(
      'tax_mode', 'exclusive',
      'rounding', 'half_up_paise',
      'numbering_period', 'calendar_year',
      'invoice_prefix', 'ZL-INV',
      'credit_note_prefix', 'ZL-CN',
      'require_gstin', false
    ), true
  )
  WHERE singleton;
END $$;
