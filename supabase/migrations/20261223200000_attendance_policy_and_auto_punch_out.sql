-- Attendance settings use the existing organization policy and staff terms.
-- Attendance history, payroll rows, orders and fulfillment records are unchanged.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $attendance_rpc$
DECLARE
  definition text := pg_get_functiondef('private.rpc_staff(text,jsonb,uuid,uuid)'::regprocedure);
  old_declaration text := 'v_lat numeric;v_lon numeric;v_accuracy numeric;v_distance double precision;';
  new_declaration text := 'v_lat numeric;v_lon numeric;v_accuracy numeric;v_distance double precision;v_daily_seconds numeric=0;v_shift_hours numeric;v_punch_out_at timestamptz;';
  new_policy_validation text := 'v_shift_hours=coalesce(nullif(v_policy->''rider_working_hours''->>v_staff::text,'''')::numeric,(v_policy->>''max_shift_hours'')::numeric); PERFORM private.rpc_require(v_policy->>''location_mode'' IN (''anywhere'',''branch-range'') AND v_policy->>''auto_punch_out'' IN (''true'',''false'') AND v_policy->>''max_accuracy_m'' IS NOT NULL AND (v_policy->>''max_accuracy_m'')::numeric>0 AND (v_policy->>''max_accuracy_m'')::numeric<''Infinity''::numeric AND v_shift_hours>0 AND v_shift_hours<=24 AND v_shift_hours<''Infinity''::numeric AND ((v_policy->>''location_mode''=''anywhere'') OR ((v_policy->''branch_radius_m''->>v_branch_id::text) IS NOT NULL AND (v_policy->''branch_radius_m''->>v_branch_id::text)::numeric BETWEEN 1 AND 50000 AND v_branch.latitude IS NOT NULL AND v_branch.longitude IS NOT NULL)),''policy_not_configured:attendance'',''55000'');';
  new_geofence text := 'IF v_policy->>''location_mode''=''branch-range'' THEN v_distance=6371008.8*acos(least(1::double precision,greatest(-1::double precision,sin(radians(v_branch.latitude::double precision))*sin(radians(v_lat::double precision))+cos(radians(v_branch.latitude::double precision))*cos(radians(v_lat::double precision))*cos(radians((v_lon-v_branch.longitude)::double precision))))); PERFORM private.rpc_require(v_distance<=(v_policy->''branch_radius_m''->>v_branch_id::text)::numeric,''punch_outside_branch_geofence''); END IF;';
  old_daily text := 'PERFORM private.rpc_require(NOT EXISTS(SELECT 1 FROM public.attendance_records WHERE staff_id=v_staff AND attendance_date=v_date),''attendance_day_exists'');';
  new_daily text := 'SELECT coalesce(sum(extract(epoch FROM (punch_out_at-punch_in_at))),0) INTO v_daily_seconds FROM public.attendance_records WHERE staff_id=v_staff AND attendance_date=v_date AND punch_in_at IS NOT NULL AND punch_out_at IS NOT NULL; PERFORM private.rpc_require(v_daily_seconds<v_shift_hours*3600,''daily_work_target_reached'');';
  new_out_lock text := 'SELECT coalesce(sum(extract(epoch FROM (punch_out_at-punch_in_at))),0) INTO v_daily_seconds FROM public.attendance_records WHERE staff_id=v_staff AND attendance_date=v_att.attendance_date AND id IS DISTINCT FROM v_att.id AND punch_in_at IS NOT NULL AND punch_out_at IS NOT NULL; v_punch_out_at=least(now(),v_att.punch_in_at+make_interval(secs=>greatest(1,((v_shift_hours*3600-v_daily_seconds)::integer)))); PERFORM private.rpc_require(v_punch_out_at>v_att.punch_in_at,''punch_requires_manual_review'');';
  validation_start integer;
  validation_end integer;
  geofence_start integer;
  geofence_end integer;
  punchout_start integer;
  punchout_end integer;
BEGIN
  IF definition IS NULL OR strpos(definition,old_declaration)=0 OR strpos(definition,'policy_not_configured:attendance')=0 OR strpos(definition,'v_distance=6371008.8*acos')=0 OR strpos(definition,old_daily)=0 OR strpos(definition,'punch_out_at=now(),punch_out_latitude=v_lat')=0 OR strpos(definition,'payroll_period_locked')=0 THEN
    RAISE EXCEPTION 'Attendance migration guard: active punch RPC differs from reviewed version';
  END IF;
  definition := replace(definition,old_declaration,new_declaration);
  validation_start := strpos(definition,'PERFORM private.rpc_require((v_policy->>''max_accuracy_m'')');
  validation_end := strpos(substring(definition FROM validation_start),'PERFORM private.rpc_require(v_accuracy<=');
  IF validation_start=0 OR validation_end=0 THEN RAISE EXCEPTION 'Attendance migration guard: policy validation changed'; END IF;
  definition := substr(definition,1,validation_start-1) || new_policy_validation || substr(definition,validation_start+validation_end-1);
  geofence_start := strpos(definition,'v_distance=6371008.8*acos');
  geofence_end := strpos(substring(definition FROM geofence_start),'v_date=');
  IF geofence_start=0 OR geofence_end=0 THEN RAISE EXCEPTION 'Attendance migration guard: geofence block changed'; END IF;
  definition := substr(definition,1,geofence_start-1) || new_geofence || substr(definition,geofence_start+geofence_end-1);
  definition := replace(definition,old_daily,new_daily);
  punchout_start := strpos(definition,'PERFORM private.rpc_require(now()>v_att.punch_in_at');
  punchout_end := strpos(substring(definition FROM punchout_start),'UPDATE public.attendance_records SET punch_out_at=now()');
  IF punchout_start=0 OR punchout_end=0 THEN RAISE EXCEPTION 'Attendance migration guard: punch-out block changed'; END IF;
  definition := substr(definition,1,punchout_start-1) || new_out_lock || substr(definition,punchout_start+punchout_end-1);
  definition := replace(definition,'punch_out_at=now(),punch_out_latitude=v_lat','punch_out_at=v_punch_out_at,punch_out_latitude=v_lat');
  EXECUTE definition;
END
$attendance_rpc$;

-- Preserve the current branch geofence as the production starting mode.
UPDATE public.organization_settings
SET business_policies=jsonb_set(coalesce(business_policies,'{}'::jsonb),'{attendance}',
  coalesce(business_policies->'attendance','{}'::jsonb) || jsonb_build_object(
    'location_mode',coalesce(business_policies->'attendance'->>'location_mode','branch-range'),
    'branch_radius_m',coalesce(business_policies->'attendance'->'branch_radius_m',(
      SELECT coalesce(jsonb_object_agg(id::text,coalesce((business_policies->'attendance'->>'geofence_radius_m')::numeric,200)),'{}'::jsonb)
      FROM public.branches WHERE is_active AND latitude IS NOT NULL AND longitude IS NOT NULL
    )),
    'rider_working_hours',coalesce(business_policies->'attendance'->'rider_working_hours','{}'::jsonb),
    'auto_punch_out',coalesce(business_policies->'attendance'->>'auto_punch_out','false')
  ),true)
WHERE singleton;

CREATE OR REPLACE FUNCTION public.admin_attendance_settings(p_request jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  actor uuid := private.current_profile_id();
  action text := coalesce(p_request->>'action','read');
  policy jsonb;
  branch_values jsonb := coalesce(p_request->'branch_radius_m','{}'::jsonb);
  rider_values jsonb := coalesce(p_request->'rider_working_hours','{}'::jsonb);
  rider_row record;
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
    FOR branch_row IN SELECT id,latitude,longitude FROM public.branches WHERE is_active LOOP
      IF private.has_permission(branch_row.id,'settings','manage','admin') THEN
        radius := nullif(branch_values->>branch_row.id::text,'')::numeric;
        IF p_request->>'location_mode'='branch-range' THEN
          PERFORM private.rpc_require(radius IS NOT NULL AND radius BETWEEN 1 AND 50000 AND radius<>'Infinity'::numeric,'invalid_branch_attendance_radius');
          PERFORM private.rpc_require(branch_row.latitude IS NOT NULL AND branch_row.longitude IS NOT NULL,'branch_coordinates_required_for_attendance');
        END IF;
      END IF;
    END LOOP;
    FOR rider_row IN SELECT key,value FROM jsonb_each(rider_values) LOOP
      target_staff := rider_row.key::uuid;
      hours := (rider_row.value#>>'{}')::numeric;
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
      ORDER BY b.name) FROM public.branches b LEFT JOIN public.cities c ON c.id=b.city_id WHERE b.is_active AND private.has_permission(b.id,'settings','view','admin')),'[]'::jsonb),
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

CREATE OR REPLACE FUNCTION private.auto_punch_out_attendance()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  policy jsonb;
  attendance public.attendance_records%ROWTYPE;
  branch public.branches%ROWTYPE;
  terms public.staff_terms%ROWTYPE;
  rider_hours numeric;
  worked numeric;
  v_punch_out timestamptz;
  closed integer := 0;
BEGIN
  SELECT business_policies->'attendance' INTO policy FROM public.organization_settings WHERE singleton;
  IF policy->>'auto_punch_out'<>'true' THEN RETURN 0; END IF;
  FOR attendance IN SELECT * FROM public.attendance_records
    WHERE source='punch' AND punch_in_at IS NOT NULL AND punch_out_at IS NULL
    ORDER BY punch_in_at,id FOR UPDATE SKIP LOCKED
  LOOP
    SELECT * INTO branch FROM public.branches WHERE id=attendance.branch_id;
    rider_hours := coalesce(nullif(policy->'rider_working_hours'->>attendance.staff_id::text,'')::numeric,(policy->>'max_shift_hours')::numeric);
    IF rider_hours IS NULL OR rider_hours NOT BETWEEN 1 AND 24 THEN CONTINUE; END IF;
    SELECT coalesce(sum(extract(epoch FROM (punch_out_at-punch_in_at))),0) INTO worked
      FROM public.attendance_records WHERE staff_id=attendance.staff_id AND attendance_date=attendance.attendance_date
        AND id<>attendance.id AND punch_in_at IS NOT NULL AND punch_out_at IS NOT NULL;
    v_punch_out := attendance.punch_in_at + make_interval(secs=>greatest(1,((rider_hours*3600-worked)::integer)));
    IF v_punch_out>now() OR v_punch_out<=attendance.punch_in_at THEN CONTINUE; END IF;
    UPDATE public.attendance_records SET punch_out_at=v_punch_out,
      punch_out_request_id=gen_random_uuid(),recorded_by=attendance.staff_id
      WHERE id=attendance.id AND punch_out_at IS NULL;
    IF FOUND THEN
      UPDATE public.staff_terms SET rider_availability='off_duty'
        WHERE staff_id=attendance.staff_id AND branch_id=attendance.branch_id AND employment_status='active'
          AND effective_from<=now() AND (effective_until IS NULL OR effective_until>now());
      closed := closed+1;
    END IF;
  END LOOP;
  RETURN closed;
END
$function$;
REVOKE ALL ON FUNCTION private.auto_punch_out_attendance() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.auto_punch_out_attendance() TO service_role;

DO $scheduler$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN
    CREATE EXTENSION pg_cron WITH SCHEMA pg_catalog;
  END IF;
  IF to_regprocedure('cron.schedule(text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'pg_cron is unavailable; automatic attendance punch-out cannot be scheduled';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname='zippy-attendance-auto-punch-out') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname='zippy-attendance-auto-punch-out';
  END IF;
  PERFORM cron.schedule('zippy-attendance-auto-punch-out','* * * * *','SELECT private.auto_punch_out_attendance()');
END
$scheduler$;

DO $realtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') AND NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='staff_terms'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.staff_terms;
  END IF;
END
$realtime$;

NOTIFY pgrst,'reload schema';
COMMIT;
