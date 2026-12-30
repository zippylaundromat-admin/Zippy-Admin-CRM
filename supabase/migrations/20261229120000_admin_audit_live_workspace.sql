BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

-- Keep a sanitized projection at the RPC boundary as well as in the writer.
CREATE OR REPLACE FUNCTION private.audit_sanitized_snapshot(p_snapshot jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT coalesce(jsonb_object_agg(item.key, item.value ORDER BY item.key), '{}'::jsonb)
  FROM jsonb_each(CASE WHEN jsonb_typeof(p_snapshot) = 'object' THEN p_snapshot ELSE '{}'::jsonb END) AS item(key, value)
  WHERE item.key = ANY(ARRAY[
    'id', 'status', 'processing_status', 'pricing_status', 'branch_id', 'role_id',
    'profile_id', 'staff_id', 'customer_id', 'order_id', 'amount_paise', 'quantity_delta',
    'balance_type', 'entry_type', 'is_active', 'user_type', 'is_system_protected',
    'module', 'action', 'workspace', 'version', 'assignment_version'
  ]::text[])
$$;
REVOKE ALL ON FUNCTION private.audit_sanitized_snapshot(jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- Preserve append-only coverage for invitation drafts without duplicating the existing trigger.
DO $audit_trigger$
BEGIN
  IF to_regclass('public.staff_invitation_drafts') IS NULL THEN
    RAISE EXCEPTION 'Expected existing table public.staff_invitation_drafts is unavailable';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid = 'public.staff_invitation_drafts'::regclass
      AND t.tgfoid = 'private.audit_record_change()'::regprocedure
      AND NOT t.tgisinternal
  ) THEN
    CREATE TRIGGER audit_record_change
      AFTER INSERT OR UPDATE OR DELETE ON public.staff_invitation_drafts
      FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();
  END IF;
END;
$audit_trigger$;

-- Return rows only after both audit permission and the corresponding module permission
-- have been checked for each event's actual branch. Direct table access stays revoked.
CREATE OR REPLACE FUNCTION public.list_audit_events(p_request jsonb, p_request_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth uuid;
  v_actor uuid;
  v_session uuid;
  v_deleted timestamptz;
  v_banned timestamptz;
  v_permission text;
  v_branch uuid;
  v_module text;
  v_search text;
  v_event_id uuid;
  v_from timestamptz;
  v_to timestamptz;
  v_before_at timestamptz;
  v_before_id uuid;
  v_limit integer;
  v_total bigint := 0;
  v_events jsonb := '[]'::jsonb;
  v_modules jsonb := '[]'::jsonb;
  v_has_more boolean := false;
BEGIN
  IF p_request IS NULL OR jsonb_typeof(p_request) <> 'object' OR octet_length(p_request::text) > 65536 THEN
    RAISE EXCEPTION 'Invalid audit request' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_object_keys(p_request) AS request_key(key)
    WHERE request_key.key <> ALL(ARRAY[
      'branch_id', 'module', 'action', 'before_at', 'before_id', 'from_at', 'to_at',
      'limit', 'search', 'event_id'
    ]::text[])
  ) THEN
    RAISE EXCEPTION 'Unsupported audit filter' USING ERRCODE = '22023';
  END IF;

  v_auth := auth.uid();
  IF v_auth IS NULL OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
    OR coalesce((auth.jwt()->>'is_anonymous')::boolean, false) THEN
    RAISE EXCEPTION 'Authenticated Admin session required' USING ERRCODE = '42501';
  END IF;
  SELECT u.deleted_at, u.banned_until INTO v_deleted, v_banned
  FROM auth.users u WHERE u.id = v_auth;
  IF NOT FOUND OR v_deleted IS NOT NULL OR (v_banned IS NOT NULL AND v_banned > now()) THEN
    RAISE EXCEPTION 'Active authentication required' USING ERRCODE = '42501';
  END IF;
  IF coalesce(auth.jwt()->>'session_id', '') !~ '^[0-9a-fA-F-]{36}$' THEN
    RAISE EXCEPTION 'Active authentication session required' USING ERRCODE = '42501';
  END IF;
  v_session := (auth.jwt()->>'session_id')::uuid;
  IF NOT EXISTS (
    SELECT 1 FROM auth.sessions s
    WHERE s.id = v_session AND s.user_id = v_auth AND (s.not_after IS NULL OR s.not_after > now())
  ) THEN
    RAISE EXCEPTION 'Active authentication session required' USING ERRCODE = '42501';
  END IF;
  v_actor := private.current_profile_id();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Active Admin profile required' USING ERRCODE = '42501';
  END IF;
  v_permission := coalesce(nullif(p_request->>'action', ''), 'view');
  IF v_permission NOT IN ('view', 'export') THEN
    RAISE EXCEPTION 'Invalid audit permission action' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.role_assignments a
    JOIN public.roles r ON r.id = a.role_id AND r.status = 'active'
    JOIN public.role_permissions g ON g.role_id = r.id
    WHERE a.profile_id = v_actor AND a.is_active AND a.starts_at <= now()
      AND (a.ends_at IS NULL OR a.ends_at > now())
      AND g.workspace = 'admin' AND g.module = 'audit'
      AND (g.action = v_permission OR (v_permission = 'view' AND g.action = 'manage'))
  ) THEN
    RAISE EXCEPTION 'Audit permission required' USING ERRCODE = '42501';
  END IF;

  v_branch := nullif(p_request->>'branch_id', '')::uuid;
  v_module := nullif(btrim(p_request->>'module'), '');
  v_search := nullif(left(btrim(p_request->>'search'), 120), '');
  v_event_id := nullif(p_request->>'event_id', '')::uuid;
  v_from := nullif(p_request->>'from_at', '')::timestamptz;
  v_to := nullif(p_request->>'to_at', '')::timestamptz;
  v_before_at := nullif(p_request->>'before_at', '')::timestamptz;
  v_before_id := nullif(p_request->>'before_id', '')::uuid;
  v_limit := coalesce(nullif(p_request->>'limit', '')::integer, 25);
  IF v_limit < 1 OR v_limit > 500 OR (v_before_at IS NULL) <> (v_before_id IS NULL)
    OR (v_from IS NOT NULL AND v_to IS NOT NULL AND v_from >= v_to) THEN
    RAISE EXCEPTION 'Invalid audit page or date range' USING ERRCODE = '22023';
  END IF;
  IF v_event_id IS NOT NULL THEN v_limit := 1; END IF;

  WITH authorized AS MATERIALIZED (
    SELECT e.id, e.occurred_at, e.actor_id,
      coalesce(nullif(btrim(p.full_name), ''), CASE WHEN e.actor_id IS NULL THEN 'System' ELSE 'Unavailable actor' END) AS actor_name,
      e.branch_id,
      coalesce(nullif(btrim(b.name), ''), CASE WHEN e.branch_id IS NULL THEN 'Global' ELSE 'Unavailable branch' END) AS branch_name,
      e.module, e.action, e.entity_type, e.entity_id, e.changed_fields,
      private.audit_sanitized_snapshot(e.before_snapshot) AS before_snapshot,
      private.audit_sanitized_snapshot(e.after_snapshot) AS after_snapshot,
      e.is_simulation
    FROM private.audit_events e
    LEFT JOIN public.profiles p ON p.id = e.actor_id
    LEFT JOIN public.branches b ON b.id = e.branch_id
    WHERE NOT e.is_simulation
      AND (v_branch IS NULL OR e.branch_id = v_branch)
      AND private.has_permission(e.branch_id, 'audit', v_permission, 'admin')
      AND private.has_permission(e.branch_id, CASE
        WHEN e.module IN ('profiles', 'customer_addresses', 'customer_branches') THEN 'customers'
        WHEN e.module IN ('role_assignments', 'roles', 'role_permissions') THEN 'permissions'
        WHEN e.module IN ('salary_statements', 'salary_advances', 'salary_advance_repayments', 'staff_terms') THEN 'payroll'
        WHEN e.module = 'staff_documents' THEN 'kyc'
        WHEN e.module IN ('attendance_records', 'leave_requests', 'leave_entitlements', 'company_holidays') THEN 'staff'
        WHEN e.module = 'customer_balance_entries' THEN 'wallet'
        WHEN e.module IN ('payments', 'payment_allocations') THEN 'payments'
        WHEN e.module IN ('inventory_items', 'inventory_movements') THEN 'inventory'
        WHEN e.module IN ('royalty_statements', 'royalty_receipts') THEN 'franchise'
        WHEN e.module IN ('privacy_requests', 'consent_events') THEN 'privacy'
        WHEN e.module IN ('support_tickets', 'support_messages', 'order_reviews') THEN 'service_desk'
        WHEN e.module IN ('coupons', 'coupon_scopes', 'referrals', 'membership_plans') THEN 'offers'
        WHEN e.module IN ('catalog_items', 'branch_catalog_prices', 'services') THEN 'catalog'
        WHEN e.module IN ('branches', 'cities', 'branch_service_areas') THEN 'branches'
        WHEN e.module = 'content_pages' THEN 'content'
        WHEN e.module = 'organization_settings' THEN 'settings'
        WHEN e.module IN ('tasks', 'work_tasks') THEN 'tasks'
        WHEN e.module IN ('orders', 'order_items', 'order_events', 'order_attachments', 'order_fulfillments', 'branch_booking_slots', 'invoices') THEN 'orders'
        WHEN e.module = 'staff_invitation_drafts' THEN 'staff_accounts'
        ELSE e.module
      END, v_permission, 'admin')
  ), matched AS MATERIALIZED (
    SELECT * FROM authorized e
    WHERE (v_module IS NULL OR e.module = v_module)
      AND (v_event_id IS NULL OR e.id = v_event_id)
      AND (v_from IS NULL OR e.occurred_at >= v_from)
      AND (v_to IS NULL OR e.occurred_at < v_to)
      AND (v_search IS NULL OR concat_ws(' ', e.actor_name, e.branch_name, e.module, e.action,
        e.entity_type, e.entity_id::text, array_to_string(e.changed_fields, ' ')) ILIKE '%' || v_search || '%')
  ), page_rows AS (
    SELECT * FROM matched e
    WHERE v_before_at IS NULL OR (e.occurred_at, e.id) < (v_before_at, v_before_id)
    ORDER BY e.occurred_at DESC, e.id DESC
    LIMIT v_limit + 1
  )
  SELECT (SELECT count(*) FROM matched),
    coalesce((SELECT jsonb_agg(to_jsonb(page_rows) - 'is_simulation'
      ORDER BY page_rows.occurred_at DESC, page_rows.id DESC) FROM page_rows), '[]'::jsonb)
  INTO v_total, v_events;

  v_has_more := jsonb_array_length(v_events) > v_limit;
  IF v_has_more THEN
    SELECT coalesce(jsonb_agg(item.value ORDER BY item.ordinality), '[]'::jsonb)
    INTO v_events
    FROM jsonb_array_elements(v_events) WITH ORDINALITY AS item(value, ordinality)
    WHERE item.ordinality <= v_limit;
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(available.module) ORDER BY available.module), '[]'::jsonb)
  INTO v_modules
  FROM (
    SELECT DISTINCT e.module
    FROM private.audit_events e
    WHERE NOT e.is_simulation
      AND (v_branch IS NULL OR e.branch_id = v_branch)
      AND private.has_permission(e.branch_id, 'audit', 'view', 'admin')
      AND private.has_permission(e.branch_id, CASE
        WHEN e.module IN ('profiles', 'customer_addresses', 'customer_branches') THEN 'customers'
        WHEN e.module IN ('role_assignments', 'roles', 'role_permissions') THEN 'permissions'
        WHEN e.module IN ('salary_statements', 'salary_advances', 'salary_advance_repayments', 'staff_terms') THEN 'payroll'
        WHEN e.module = 'staff_documents' THEN 'kyc'
        WHEN e.module IN ('attendance_records', 'leave_requests', 'leave_entitlements', 'company_holidays') THEN 'staff'
        WHEN e.module = 'customer_balance_entries' THEN 'wallet'
        WHEN e.module IN ('payments', 'payment_allocations') THEN 'payments'
        WHEN e.module IN ('inventory_items', 'inventory_movements') THEN 'inventory'
        WHEN e.module IN ('royalty_statements', 'royalty_receipts') THEN 'franchise'
        WHEN e.module IN ('privacy_requests', 'consent_events') THEN 'privacy'
        WHEN e.module IN ('support_tickets', 'support_messages', 'order_reviews') THEN 'service_desk'
        WHEN e.module IN ('coupons', 'coupon_scopes', 'referrals', 'membership_plans') THEN 'offers'
        WHEN e.module IN ('catalog_items', 'branch_catalog_prices', 'services') THEN 'catalog'
        WHEN e.module IN ('branches', 'cities', 'branch_service_areas') THEN 'branches'
        WHEN e.module = 'content_pages' THEN 'content'
        WHEN e.module = 'organization_settings' THEN 'settings'
        WHEN e.module IN ('tasks', 'work_tasks') THEN 'tasks'
        WHEN e.module IN ('orders', 'order_items', 'order_events', 'order_attachments', 'order_fulfillments', 'branch_booking_slots', 'invoices') THEN 'orders'
        WHEN e.module = 'staff_invitation_drafts' THEN 'staff_accounts'
        ELSE e.module
      END, 'view', 'admin')
  ) AS available;

  RETURN jsonb_build_object('events', v_events, 'has_more', v_has_more,
    'total_count', v_total, 'modules', v_modules);
END;
$$;
REVOKE ALL ON FUNCTION public.list_audit_events(jsonb, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_audit_events(jsonb, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
