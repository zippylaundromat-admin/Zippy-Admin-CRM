-- Keep attendance configuration inside the caller's branch settings scope.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.admin_attendance_settings(p_request jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  actor uuid := private.current_profile_id();
  action text := coalesce(p_request->>'action','read');
  policy jsonb;
  branch_values jsonb := coalesce(p_request->'branch_radius_m','{}'::jsonb);
  rider_values jsonb := coalesce(p_request->'rider_working_hours','{}'::jsonb);
  entry record;
  branch_row record;
  target_branch uuid;
  target_staff uuid;
  hours numeric;
  radius numeric;
BEGIN
  PERFORM private.rpc_require(actor IS NOT NULL,'active_profile_required','42501');
  PERFORM private.rpc_permission(NULL,'settings',CASE action WHEN 'save' THEN 'manage' ELSE 'view' END,'admin');
  PERFORM private.rpc_keys(p_request,ARRAY['action','location_mode','branch_radius_m','rider_working_hours','auto_punch_out']);
  IF action='save' THEN
    PERFORM private.rpc_require(p_request->>'location_mode' IN ('anywhere','branch-range') AND jsonb_typeof(branch_values)='object' AND jsonb_typeof(rider_values)='object' AND (SELECT count(*) FROM jsonb_object_keys(rider_values))<=1000 AND p_request->>'auto_punch_out' IN ('true','false'),'invalid_attendance_settings');
    FOR entry IN SELECT key FROM jsonb_each(branch_values) LOOP
      target_branch := entry.key::uuid;
      PERFORM private.rpc_require(EXISTS(SELECT 1 FROM public.branches b WHERE b.id=target_branch AND b.is_active AND private.has_permission(b.id,'settings','manage','admin')),'attendance_branch_settings_permission_required','42501');
    END LOOP;
    FOR branch_row IN SELECT id,latitude,longitude FROM public.branches WHERE is_active LOOP
      IF private.has_permission(branch_row.id,'settings','manage','admin') THEN
        radius := nullif(branch_values->>branch_row.id::text,'')::numeric;
        IF p_request->>'location_mode'='branch-range' THEN
          PERFORM private.rpc_require(radius IS NOT NULL AND radius BETWEEN 1 AND 50000 AND radius<>'Infinity'::numeric,'invalid_branch_attendance_radius');
          PERFORM private.rpc_require(branch_row.latitude IS NOT NULL AND branch_row.longitude IS NOT NULL,'branch_coordinates_required_for_attendance');
        END IF;
      END IF;
    END LOOP;
    FOR entry IN SELECT key,value FROM jsonb_each(rider_values) LOOP
      target_staff := entry.key::uuid;
      hours := (entry.value#>>'{}')::numeric;
      PERFORM private.rpc_require(hours BETWEEN 1 AND 24 AND hours<>'Infinity'::numeric AND EXISTS(
        SELECT 1 FROM public.role_assignments a JOIN public.roles r ON r.id=a.role_id
        WHERE a.profile_id=target_staff AND a.is_active AND a.starts_at<=now() AND (a.ends_at IS NULL OR a.ends_at>now())
          AND r.code='rider' AND r.status='active' AND private.is_active_staff(target_staff,a.branch_id)
          AND private.has_permission(a.branch_id,'staff','manage','admin')
      ),'active_authorized_rider_required');
    END LOOP;
    UPDATE public.organization_settings
    SET business_policies=jsonb_set(coalesce(business_policies,'{}'::jsonb),'{attendance}',
      coalesce(business_policies->'attendance','{}'::jsonb) || jsonb_build_object(
        'location_mode',p_request->>'location_mode',
        'branch_radius_m',branch_values,
        'rider_working_hours',rider_values,
        'auto_punch_out',p_request->>'auto_punch_out'
      ),true)
    WHERE singleton;
  ELSIF action<>'read' THEN
    PERFORM private.rpc_require(false,'invalid_attendance_settings_action');
  END IF;
  SELECT coalesce(business_policies->'attendance','{}'::jsonb) INTO policy FROM public.organization_settings WHERE singleton;
  RETURN jsonb_build_object(
    'settings',policy,
    'branches',coalesce((SELECT jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'city',c.name,'latitude',b.latitude,'longitude',b.longitude)
      ORDER BY b.name) FROM public.branches b LEFT JOIN public.cities c ON c.id=b.city_id WHERE b.is_active AND private.has_permission(b.id,'settings','manage','admin')),'[]'::jsonb),
    'riders',coalesce((SELECT jsonb_agg(jsonb_build_object('id',d.payload->>'profile_id','name',d.payload->>'name','branch_id',d.payload->>'branch_id','branch',b.name)
      ORDER BY d.payload->>'name') FROM jsonb_array_elements(public.admin_staff_management_directory()) d(payload)
      JOIN public.branches b ON b.id=(d.payload->>'branch_id')::uuid
      WHERE d.payload->>'role_code'='rider' AND d.payload->>'status'='Active' AND d.payload->>'profile_id' IS NOT NULL
        AND private.has_permission(b.id,'staff','manage','admin')),'[]'::jsonb)
  );
END
$function$;
REVOKE ALL ON FUNCTION public.admin_attendance_settings(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_attendance_settings(jsonb) TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;
