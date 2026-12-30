-- Make GPS optional only when the saved attendance policy allows anywhere
-- punches, and expose the rider's own effective limit to the Partner app.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $attendance_rpc$
DECLARE
  definition text := pg_get_functiondef('private.rpc_staff(text,jsonb,uuid,uuid)'::regprocedure);
  validation_start integer;
  old_location_validation text := 'PERFORM private.rpc_require(v_lat BETWEEN -90 AND 90 AND v_lon BETWEEN -180 AND 180 AND v_accuracy>=0,''invalid_punch_location'');';
  new_location_validation text := 'IF v_policy->>''location_mode''=''branch-range'' THEN PERFORM private.rpc_require(v_lat BETWEEN -90 AND 90 AND v_lon BETWEEN -180 AND 180 AND v_accuracy>=0,''invalid_punch_location''); END IF;';
  validation_end integer;
  gps_validation text := 'v_shift_hours=coalesce(nullif(v_policy->''rider_working_hours''->>v_staff::text,'''')::numeric,(v_policy->>''max_shift_hours'')::numeric); PERFORM private.rpc_require(v_policy->>''location_mode'' IN (''anywhere'',''branch-range'') AND v_policy->>''auto_punch_out'' IN (''true'',''false'') AND v_shift_hours>0 AND v_shift_hours<=24 AND v_shift_hours<''Infinity''::numeric AND ((v_policy->>''location_mode''=''anywhere'') OR ((v_policy->''branch_radius_m''->>v_branch_id::text) IS NOT NULL AND (v_policy->''branch_radius_m''->>v_branch_id::text)::numeric BETWEEN 1 AND 50000 AND v_branch.latitude IS NOT NULL AND v_branch.longitude IS NOT NULL)),''policy_not_configured:attendance'',''55000''); IF v_policy->>''location_mode''=''branch-range'' THEN PERFORM private.rpc_require(v_policy->>''max_accuracy_m'' IS NOT NULL AND (v_policy->>''max_accuracy_m'')::numeric>0 AND (v_policy->>''max_accuracy_m'')::numeric<''Infinity''::numeric AND v_lat BETWEEN -90 AND 90 AND v_lon BETWEEN -180 AND 180 AND v_accuracy>=0,''invalid_punch_location''); PERFORM private.rpc_require(v_accuracy<=(v_policy->>''max_accuracy_m'')::numeric,''punch_location_not_accurate''); END IF;';
BEGIN
  IF definition IS NULL OR strpos(definition,'v_policy->>''location_mode''=''branch-range''')=0
     OR strpos(definition,'v_shift_hours=coalesce(nullif(v_policy->''rider_working_hours''->>v_staff::text')=0
     OR strpos(definition,old_location_validation)=0
     OR strpos(definition,'v_distance=6371008.8*acos')=0 THEN
    RAISE EXCEPTION 'Attendance GPS migration guard: active punch RPC differs from reviewed version';
  END IF;
  definition := replace(definition,old_location_validation,new_location_validation);
  validation_start := strpos(definition,'v_shift_hours=coalesce(nullif(v_policy->''rider_working_hours''->>v_staff::text');
  validation_end := strpos(substring(definition FROM validation_start),'v_date=');
  IF validation_start=0 OR validation_end=0 THEN
    RAISE EXCEPTION 'Attendance GPS migration guard: policy validation block changed';
  END IF;
  definition := substr(definition,1,validation_start-1) || gps_validation || substr(definition,validation_start+validation_end-1);
  EXECUTE definition;
END
$attendance_rpc$;

CREATE OR REPLACE FUNCTION public.partner_attendance_policy()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  actor uuid := private.current_profile_id();
  branch_id uuid;
  policy jsonb;
  hours numeric;
BEGIN
  PERFORM private.rpc_require(actor IS NOT NULL,'active_profile_required','42501');
  SELECT a.branch_id INTO branch_id
  FROM public.role_assignments a JOIN public.roles r ON r.id=a.role_id
  WHERE a.profile_id=actor AND a.is_active AND a.starts_at<=now()
    AND (a.ends_at IS NULL OR a.ends_at>now()) AND r.code='rider' AND r.status='active'
    AND private.is_active_staff(actor,a.branch_id)
  ORDER BY a.starts_at DESC,a.branch_id LIMIT 1;
  PERFORM private.rpc_require(branch_id IS NOT NULL,'active_rider_required','42501');
  SELECT business_policies->'attendance' INTO policy FROM public.organization_settings WHERE singleton;
  hours := coalesce(nullif(policy->'rider_working_hours'->>actor::text,'')::numeric,
                    nullif(policy->>'max_shift_hours','')::numeric,12);
  PERFORM private.rpc_require(hours BETWEEN 1 AND 24,'policy_not_configured:attendance','55000');
  RETURN jsonb_build_object(
    'location_mode',coalesce(policy->>'location_mode','branch-range'),
    'daily_working_hours',hours,
    'auto_punch_out',coalesce(policy->>'auto_punch_out','false')='true',
    'branch_id',branch_id
  );
END
$function$;
REVOKE ALL ON FUNCTION public.partner_attendance_policy() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.partner_attendance_policy() TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
