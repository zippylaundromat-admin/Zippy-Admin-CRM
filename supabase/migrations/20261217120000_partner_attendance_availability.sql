-- Partner attendance only: preserve existing authorization, GPS, leave,
-- payroll, one-open-shift and idempotency safeguards.
SET LOCAL lock_timeout='5s';
DO $migration$
DECLARE definition text:=pg_get_functiondef('private.rpc_staff(text,jsonb,uuid,uuid)'::regprocedure);
BEGIN
 IF md5(definition)<>'b11912f016978d6ca1848b2546a7537a' THEN RAISE EXCEPTION 'Attendance RPC changed since preflight'; END IF;
 definition:=replace(definition,$old$   RETURN jsonb_build_object('attendance_id',v_att.id,'attendance_date',v_att.attendance_date,'version',v_att.version,'branch_id',v_att.branch_id);$old$,$new$   -- The existing actor/profile lock serializes punches; assignment locks make
   -- revocation and this availability transition mutually consistent.
   PERFORM 1 FROM public.role_assignments a JOIN public.roles r ON r.id=a.role_id
     WHERE a.profile_id=v_staff AND a.branch_id=v_branch_id AND a.is_active
       AND a.starts_at<=now() AND (a.ends_at IS NULL OR a.ends_at>now()) AND r.status='active'
     FOR SHARE OF a,r;
   PERFORM private.rpc_require(FOUND AND private.is_active_staff(v_staff,v_branch_id),'active_staff_required','42501');
   SELECT * INTO v_terms FROM public.staff_terms
     WHERE staff_id=v_staff AND branch_id=v_branch_id AND effective_from<=now()
       AND (effective_until IS NULL OR effective_until>now()) FOR UPDATE;
   IF NOT FOUND THEN
     -- Existing PIN riders previously used a capacity-one roster fallback.
     -- Create operational terms only; leave salary and payroll data unset.
     PERFORM private.rpc_require(private.active_pin_rider(v_staff,v_branch_id),'active_staff_terms_required','55000');
     INSERT INTO public.staff_terms(staff_id,branch_id,employee_code,joined_on,
         employment_status,rider_capacity,rider_availability,effective_from,effective_until)
       VALUES(v_staff,v_branch_id,'RIDER-'||v_staff::text,
         (now() AT TIME ZONE v_branch.timezone)::date,'active',1,'off_duty',now(),
         (SELECT min(effective_from) FROM public.staff_terms
           WHERE staff_id=v_staff AND branch_id=v_branch_id AND effective_from>now()))
       RETURNING * INTO v_terms;
   END IF;
   PERFORM private.rpc_require(v_terms.employment_status='active','active_staff_terms_required','55000');
   UPDATE public.staff_terms SET rider_availability=CASE WHEN v_action='in' THEN 'available' ELSE 'off_duty' END
     WHERE id=v_terms.id RETURNING * INTO v_terms;
   RETURN jsonb_build_object('attendance_id',v_att.id,'attendance_date',v_att.attendance_date,
     'version',v_att.version,'branch_id',v_att.branch_id,'record',to_jsonb(v_att),
     'branch_name',v_branch.name,'rider_availability',v_terms.rider_availability);$new$);
 EXECUTE definition;
END $migration$;

DO $policy$
BEGIN
 IF (SELECT count(*) FROM public.organization_settings WHERE singleton)<>1 THEN
   RAISE EXCEPTION 'Organization settings required for attendance policy';
 END IF;
 UPDATE public.organization_settings
   SET business_policies=jsonb_set(coalesce(business_policies,'{}'::jsonb),'{attendance}',
     coalesce(business_policies->'attendance','{}'::jsonb)||
       '{"geofence_radius_m":200,"max_accuracy_m":50,"max_shift_hours":12}'::jsonb,true)
   WHERE singleton;
END $policy$;

-- Attendance already grants SELECT under staff/branch RLS. Do not publish
-- employment/payroll rows or broaden any table/column grants.
DO $realtime$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
   RAISE EXCEPTION 'Supabase Realtime publication is unavailable';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime'
     AND schemaname='public' AND tablename='attendance_records') THEN
   ALTER PUBLICATION supabase_realtime ADD TABLE public.attendance_records;
 END IF;
END $realtime$;
NOTIFY pgrst,'reload schema';
