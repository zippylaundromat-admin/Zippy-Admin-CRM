-- Authorize only delivery managers to receive the operational rider fields
-- already projected by crm_delivery_workspace through staff_terms Realtime.
DO $policy$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='staff_terms'
      AND policyname='staff_terms_delivery_select_authorized'
  ) THEN
    CREATE POLICY staff_terms_delivery_select_authorized
      ON public.staff_terms FOR SELECT TO authenticated
      USING (private.has_permission(branch_id,'delivery','view'));
  END IF;
END
$policy$;

GRANT SELECT (
  id, staff_id, branch_id, employment_status, rider_capacity,
  rider_availability, effective_from, effective_until
) ON public.staff_terms TO authenticated;

NOTIFY pgrst,'reload schema';
