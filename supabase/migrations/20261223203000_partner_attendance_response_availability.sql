-- Restore the response contract required by the existing Partner repository
-- and synchronize availability through the existing staff_terms Realtime table.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $partner_attendance$
DECLARE
  definition text := pg_get_functiondef('private.rpc_staff(text,jsonb,uuid,uuid)'::regprocedure);
  old_return text := $old$   RETURN jsonb_build_object('attendance_id',v_att.id,'attendance_date',v_att.attendance_date,'version',v_att.version,'branch_id',v_att.branch_id);$old$;
  new_return text := $new$   PERFORM 1 FROM public.role_assignments a JOIN public.roles r ON r.id=a.role_id
     WHERE a.profile_id=v_staff AND a.branch_id=v_branch_id AND a.is_active
       AND a.starts_at<=now() AND (a.ends_at IS NULL OR a.ends_at>now()) AND r.status='active'
     FOR SHARE OF a,r;
   PERFORM private.rpc_require(FOUND AND private.is_active_staff(v_staff,v_branch_id),'active_staff_required','42501');
   SELECT * INTO v_terms FROM public.staff_terms
     WHERE staff_id=v_staff AND branch_id=v_branch_id AND effective_from<=now()
       AND (effective_until IS NULL OR effective_until>now()) FOR UPDATE;
   IF NOT FOUND THEN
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
     'branch_name',v_branch.name,'rider_availability',v_terms.rider_availability);$new$;
BEGIN
  IF definition IS NULL OR strpos(definition,old_return)=0 OR strpos(definition,'v_shift_hours')=0 THEN
    RAISE EXCEPTION 'Partner attendance migration guard: active punch RPC differs from reviewed version';
  END IF;
  definition := replace(definition,old_return,new_return);
  EXECUTE definition;
END
$partner_attendance$;

NOTIFY pgrst,'reload schema';
COMMIT;
