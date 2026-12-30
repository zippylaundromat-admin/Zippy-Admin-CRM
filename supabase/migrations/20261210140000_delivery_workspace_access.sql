-- Delivery workspace reads remain protected by the authenticated staff session.
-- Rider capacity/availability is operational data needed by the delivery board;
-- expose only those fields through the existing RLS policy and delivery permission.
CREATE POLICY staff_terms_delivery_select_authorized
  ON public.staff_terms FOR SELECT TO authenticated
  USING (private.has_permission(branch_id, 'delivery', 'view'));

GRANT SELECT (
  id, created_at, updated_at, staff_id, branch_id, employee_code, joined_on,
  employment_status, rider_capacity, rider_availability, effective_from, effective_until
) ON public.staff_terms TO authenticated;

CREATE POLICY profiles_delivery_staff_select_authorized
  ON public.profiles FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1
    FROM public.staff_terms terms
    WHERE terms.staff_id = profiles.id
      AND terms.employment_status = 'active'
      AND private.has_permission(terms.branch_id, 'delivery', 'view')
  ));

NOTIFY pgrst, 'reload schema';
