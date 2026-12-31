-- Daily branch rules use existing branches and booking slots; historical/custom rows stay intact.
ALTER TABLE public.branches ADD COLUMN IF NOT EXISTS daily_booking_slot_rules jsonb;
ALTER TABLE public.branch_booking_slots ADD COLUMN IF NOT EXISTS recurrence_rule_id uuid;
-- Standard and Express are separate inventories, including when their times match.
ALTER TABLE public.branch_booking_slots
  DROP CONSTRAINT branch_booking_slots_branch_id_fulfillment_type_starts_at_e_key;
ALTER TABLE public.branch_booking_slots
  ADD CONSTRAINT branch_booking_slots_branch_kind_start_end_speed_key
  UNIQUE (branch_id,fulfillment_type,starts_at,ends_at,is_express);

CREATE OR REPLACE FUNCTION private.default_branch_slot_rules()
RETURNS jsonb LANGUAGE sql VOLATILE SET search_path = '' AS $$
  SELECT jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'fulfillment_type', kind,
    'start', lpad(hour::text, 2, '0') || ':00', 'end', lpad((hour + 3)::text, 2, '0') || ':00',
    'capacity', 12, 'is_express', false, 'is_active', true) ORDER BY kind, hour)
  FROM unnest(ARRAY['pickup','delivery','counter_drop_off']) kind,
       unnest(ARRAY[9,12,15,18]) hour
$$;

-- Existing schedules are left in place. Mark only recognizable default rows so Admin
-- changes can replace unbooked future defaults without touching custom days.
DO $$ DECLARE b record; r jsonb; d date; BEGIN
  FOR b IN SELECT id FROM public.branches WHERE daily_booking_slot_rules IS NULL LOOP
    r := private.default_branch_slot_rules();
    UPDATE public.branches SET daily_booking_slot_rules = r WHERE id = b.id;
    FOR d IN SELECT DISTINCT (starts_at AT TIME ZONE 'Asia/Kolkata')::date
      FROM public.branch_booking_slots WHERE branch_id = b.id AND starts_at > now() LOOP
      IF (SELECT count(*) FROM public.branch_booking_slots s WHERE s.branch_id=b.id
          AND (s.starts_at AT TIME ZONE 'Asia/Kolkata')::date=d) = 12
        AND NOT EXISTS (SELECT 1 FROM public.branch_booking_slots s WHERE s.branch_id=b.id
          AND (s.starts_at AT TIME ZONE 'Asia/Kolkata')::date=d
          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r) x
            WHERE x->>'fulfillment_type'=s.fulfillment_type
              AND x->>'start'=to_char(s.starts_at AT TIME ZONE 'Asia/Kolkata','HH24:MI')
              AND x->>'end'=to_char(s.ends_at AT TIME ZONE 'Asia/Kolkata','HH24:MI')
              AND (x->>'capacity')::integer=s.capacity AND NOT s.is_express AND s.is_active)) THEN
        UPDATE public.branch_booking_slots s SET recurrence_rule_id=(x->>'id')::uuid
          FROM jsonb_array_elements(r) x WHERE s.branch_id=b.id
          AND (s.starts_at AT TIME ZONE 'Asia/Kolkata')::date=d
          AND x->>'fulfillment_type'=s.fulfillment_type
          AND x->>'start'=to_char(s.starts_at AT TIME ZONE 'Asia/Kolkata','HH24:MI');
      END IF;
    END LOOP;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION private.materialize_branch_slot_rules(p_branch uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_rules jsonb; v_day date; v_rule jsonb; v_start timestamptz; v_end timestamptz;
BEGIN
  SELECT daily_booking_slot_rules INTO v_rules FROM public.branches
    WHERE id=p_branch AND is_active FOR UPDATE;
  IF v_rules IS NULL THEN RETURN; END IF;
  FOR v_day IN SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date+n
    FROM generate_series(0,30) n LOOP
    FOR v_rule IN SELECT value FROM jsonb_array_elements(v_rules) LOOP
      IF NOT (v_rule->>'is_active')::boolean THEN CONTINUE; END IF;
      v_start := (v_day::text || ' ' || (v_rule->>'start'))::timestamp AT TIME ZONE 'Asia/Kolkata';
      v_end := (v_day::text || ' ' || (v_rule->>'end'))::timestamp AT TIME ZONE 'Asia/Kolkata';
      IF v_start <= now() THEN CONTINUE; END IF;
      -- Any custom slot for this service/speed/day owns that day; never overwrite it.
      IF EXISTS (SELECT 1 FROM public.branch_booking_slots s WHERE s.branch_id=p_branch
        AND s.recurrence_rule_id IS NULL AND s.fulfillment_type=v_rule->>'fulfillment_type'
        AND s.is_express=(v_rule->>'is_express')::boolean
        AND (s.starts_at AT TIME ZONE 'Asia/Kolkata')::date=v_day) THEN CONTINUE; END IF;
      -- A booked slot from an edited rule keeps its original window and takes precedence.
      IF EXISTS (SELECT 1 FROM public.branch_booking_slots s
        JOIN public.order_fulfillments f ON f.booking_slot_id=s.id
        WHERE s.branch_id=p_branch AND s.fulfillment_type=v_rule->>'fulfillment_type'
          AND s.is_express=(v_rule->>'is_express')::boolean AND s.is_active
          AND s.starts_at<v_end AND s.ends_at>v_start) THEN CONTINUE; END IF;
      IF EXISTS (SELECT 1 FROM public.branch_booking_slots s WHERE s.branch_id=p_branch
        AND s.fulfillment_type=v_rule->>'fulfillment_type'
        AND s.is_express=(v_rule->>'is_express')::boolean AND s.is_active
        AND s.starts_at<v_end AND s.ends_at>v_start) THEN CONTINUE; END IF;
      INSERT INTO public.branch_booking_slots(branch_id,fulfillment_type,starts_at,ends_at,
        cutoff_at,capacity,is_express,is_active,recurrence_rule_id)
      VALUES (p_branch,v_rule->>'fulfillment_type',v_start,v_end,v_start,
        (v_rule->>'capacity')::integer,(v_rule->>'is_express')::boolean,true,(v_rule->>'id')::uuid)
      ON CONFLICT (branch_id,fulfillment_type,starts_at,ends_at,is_express) DO NOTHING;
    END LOOP;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.materialize_branch_slot_rules(uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.seed_branch_booking_slots(p_branch uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.materialize_branch_slot_rules(p_branch);
END $$;

CREATE OR REPLACE FUNCTION private.refresh_branch_slot_rules()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_branch uuid;
BEGIN
  FOR v_branch IN SELECT id FROM public.branches WHERE is_active LOOP
    PERFORM private.materialize_branch_slot_rules(v_branch);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.refresh_branch_slot_rules() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.seed_new_branch_booking_slots()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.daily_booking_slot_rules IS NULL THEN
    UPDATE public.branches SET daily_booking_slot_rules=private.default_branch_slot_rules()
      WHERE id=NEW.id;
  END IF;
  PERFORM private.materialize_branch_slot_rules(NEW.id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS refresh_activated_branch_booking_slots ON public.branches;
CREATE TRIGGER refresh_activated_branch_booking_slots AFTER UPDATE OF is_active ON public.branches
FOR EACH ROW WHEN (NEW.is_active AND NOT OLD.is_active)
EXECUTE FUNCTION private.seed_new_branch_booking_slots();

CREATE OR REPLACE FUNCTION public.admin_branch_slot_rules(p_branch uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.require_crm_administrator();
  PERFORM private.rpc_require(private.has_permission(p_branch,'branches','manage','admin'),
    'permission_denied','42501');
  RETURN coalesce((SELECT daily_booking_slot_rules FROM public.branches WHERE id=p_branch),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.admin_branch_slot_rule_manage(p_request jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_branch uuid; v_id uuid; v_action text; v_kind text; v_start text; v_end text;
  v_capacity integer; v_express boolean; v_active boolean; v_rules jsonb; v_old jsonb; v_rule jsonb;
BEGIN
  PERFORM private.require_crm_administrator();
  v_branch := (p_request->>'branch_id')::uuid;
  v_action := p_request->>'action';
  PERFORM private.rpc_require(private.has_permission(v_branch,'branches','manage','admin'),
    'permission_denied','42501');
  SELECT daily_booking_slot_rules INTO v_rules FROM public.branches WHERE id=v_branch FOR UPDATE;
  PERFORM private.rpc_require(FOUND,'branch_not_found','22023');
  v_rules := coalesce(v_rules,'[]'::jsonb);
  IF v_action IN ('update','delete') THEN
    v_id := (p_request->>'id')::uuid;
    SELECT value INTO v_old FROM jsonb_array_elements(v_rules) WHERE value->>'id'=v_id::text;
    PERFORM private.rpc_require(v_old IS NOT NULL,'slot_not_found','22023');
    SELECT coalesce(jsonb_agg(value),'[]'::jsonb) INTO v_rules
      FROM jsonb_array_elements(v_rules) WHERE value->>'id'<>v_id::text;
  ELSE
    PERFORM private.rpc_require(v_action='create','invalid_action','22023');
    v_id := gen_random_uuid();
  END IF;
  IF v_action<>'delete' THEN
    v_kind := p_request->>'fulfillment_type';
    v_start := p_request->>'start'; v_end := p_request->>'end';
    v_capacity := (p_request->>'capacity')::integer;
    v_express := coalesce((p_request->>'is_express')::boolean,false);
    v_active := coalesce((p_request->>'is_active')::boolean,true);
    PERFORM private.rpc_require(v_kind IN ('pickup','delivery','counter_drop_off','counter_collection')
      AND v_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      AND v_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      AND v_start<v_end AND v_capacity BETWEEN 1 AND 500,'invalid_slot','22023');
    PERFORM private.rpc_require(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_rules) x
      WHERE x->>'fulfillment_type'=v_kind AND (x->>'is_express')::boolean=v_express
        AND (x->>'is_active')::boolean AND v_active
        AND (x->>'start')<v_end AND (x->>'end')>v_start),'slot_overlap','23514');
    v_rule := jsonb_build_object('id',v_id,'fulfillment_type',v_kind,'start',v_start,
      'end',v_end,'capacity',v_capacity,'is_express',v_express,'is_active',v_active);
    v_rules := v_rules || jsonb_build_array(v_rule);
  END IF;
  UPDATE public.branches SET daily_booking_slot_rules=v_rules WHERE id=v_branch;
  -- Booked rows remain as they were; only generated, unbooked future rows change.
  IF v_action IN ('update','delete') THEN
    DELETE FROM public.branch_booking_slots s WHERE s.branch_id=v_branch
      AND s.recurrence_rule_id=v_id AND s.starts_at>now()
      AND NOT EXISTS (SELECT 1 FROM public.order_fulfillments f WHERE f.booking_slot_id=s.id);
  END IF;
  PERFORM private.materialize_branch_slot_rules(v_branch);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.admin_branch_slot_rules(uuid),public.admin_branch_slot_rule_manage(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_branch_slot_rules(uuid),public.admin_branch_slot_rule_manage(jsonb) TO authenticated;

SELECT private.refresh_branch_slot_rules();
DO $$ BEGIN
  IF to_regprocedure('cron.schedule(text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'pg_cron is required for rolling branch booking slots';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname='zippy-branch-booking-slots') THEN
    PERFORM cron.unschedule('zippy-branch-booking-slots');
  END IF;
  PERFORM cron.schedule('zippy-branch-booking-slots','15 18 * * *',
    'SELECT private.refresh_branch_slot_rules()');
END $$;
