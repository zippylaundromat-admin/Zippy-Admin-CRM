-- Allow an authenticated PIN rider to operate only their assigned delivery route.
-- The existing pickup guard and branch permissions remain unchanged.
CREATE OR REPLACE FUNCTION private.owns_pin_delivery(f public.order_fulfillments)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
  SELECT coalesce(f.type='delivery' AND f.assigned_staff_id IS NOT NULL
    AND f.assigned_staff_id=(SELECT private.current_profile_id())
    AND (SELECT auth.jwt()->'app_metadata'->>'zippy_rider_pin')='true'
    AND private.active_pin_rider(f.assigned_staff_id,f.branch_id)
    AND EXISTS (
      SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
      WHERE s.user_id=(SELECT auth.uid())
        AND s.id::text=(SELECT auth.jwt()->>'session_id')
        AND (s.not_after IS NULL OR s.not_after>now())
        AND u.deleted_at IS NULL
        AND (u.banned_until IS NULL OR u.banned_until<=now())
    ),false);
$function$;

REVOKE ALL ON FUNCTION private.owns_pin_delivery(public.order_fulfillments)
  FROM PUBLIC, anon, authenticated, service_role;

DO $migration$
DECLARE
  definition text := pg_get_functiondef('private.rpc_authorize(text,jsonb,uuid)'::regprocedure);
  old_fragment text := $old$IF private.owns_pin_pickup(v_f) AND v_action IN ('accept','start','arrive','confirm_handover') THEN$old$;
  new_fragment text := $new$IF (private.owns_pin_pickup(v_f) OR private.owns_pin_delivery(v_f))
     AND v_action IN ('accept','start','arrive','confirm_handover') THEN$new$;
BEGIN
  IF definition IS NULL OR strpos(definition,old_fragment)=0 THEN
    RAISE EXCEPTION 'Delivery authorization migration guard: rpc_authorize shape changed';
  END IF;
  EXECUTE replace(definition,old_fragment,new_fragment);
END
$migration$;

NOTIFY pgrst,'reload schema';
