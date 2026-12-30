-- Keep legacy/payroll expenses intact while separating new non-order income.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS entry_kind text NOT NULL DEFAULT 'expense' CHECK (entry_kind IN ('expense','income')),
  ADD COLUMN IF NOT EXISTS entry_source text NOT NULL DEFAULT 'system' CHECK (entry_source IN ('system','crm','admin')),
  ADD COLUMN IF NOT EXISTS document_number text,
  ADD COLUMN IF NOT EXISTS finance_data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(finance_data)='object');
ALTER TABLE public.expenses ADD CONSTRAINT expenses_income_not_payroll_or_paid
  CHECK (entry_kind='expense' OR (salary_statement_id IS NULL AND status<>'paid'));
CREATE UNIQUE INDEX IF NOT EXISTS expenses_branch_vendor_document_unique
  ON public.expenses(branch_id,entry_kind,lower(btrim(payee_name)),lower(btrim(document_number)))
  WHERE document_number IS NOT NULL AND btrim(document_number)<>'';
CREATE UNIQUE INDEX IF NOT EXISTS expenses_non_order_income_reference_unique
  ON public.expenses(branch_id,lower(btrim(finance_data->>'reference')))
  WHERE entry_kind='income' AND status<>'rejected' AND coalesce(btrim(finance_data->>'reference'),'')<>'';

DROP POLICY IF EXISTS expenses_select_authorized ON public.expenses;
CREATE POLICY expenses_select_authorized ON public.expenses FOR SELECT TO authenticated
  USING (private.has_permission(branch_id,'expenses','view'));

CREATE OR REPLACE FUNCTION public.save_finance_entry(p_request jsonb,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $function$
DECLARE
  v_actor uuid := private.current_profile_id();
  v_entry public.expenses%ROWTYPE;
  v_branch uuid := (p_request->>'branch_id')::uuid;
  v_kind text := p_request->>'kind';
  v_manual boolean := coalesce((p_request->>'manual')::boolean,false);
  v_submit boolean := coalesce((p_request->>'submit')::boolean,true);
  v_title text := btrim(p_request->>'title');
  v_payee text := btrim(p_request->>'counterparty');
  v_doc text := btrim(p_request->>'document_number');
  v_reference text := btrim(p_request->>'reference');
  v_amount bigint := (p_request->>'amount_paise')::bigint;
  v_paid bigint := coalesce((p_request->>'reported_paid_paise')::bigint,0);
  v_date date := (p_request->>'entry_date')::date;
  v_category text := p_request->>'category';
  v_meta jsonb;
BEGIN
  PERFORM private.rpc_keys(p_request,ARRAY['item_id','expected_version','branch_id','kind','manual','submit','title','counterparty','document_number','reference','amount_paise','reported_paid_paise','entry_date','category','description','payment_method','payment_date','phone','email']);
  PERFORM private.rpc_require(p_request_id IS NOT NULL AND v_actor IS NOT NULL AND v_branch IS NOT NULL,'active_finance_actor_required','42501');
  IF v_manual THEN PERFORM private.rpc_permission(v_branch,'expenses','approve','admin');
  ELSE PERFORM private.rpc_permission(v_branch,'expenses','manage','crm'); END IF;
  PERFORM private.rpc_require(v_kind IN ('expense','income') AND length(v_title) BETWEEN 3 AND 120
    AND length(v_payee) BETWEEN 2 AND 120 AND length(v_doc) BETWEEN 3 AND 100
    AND v_amount BETWEEN 1 AND 100000000 AND v_paid BETWEEN 0 AND v_amount
    AND v_date<=((now() AT TIME ZONE 'Asia/Kolkata')::date)
    AND length(coalesce(p_request->>'description',''))<=1000,'invalid_finance_entry');
  PERFORM private.rpc_require(
    (v_kind='expense' AND v_category IN ('Supplies','Utilities','Maintenance','Transport','Rent','Staff reimbursement','Other'))
    OR (v_kind='income' AND v_category IN ('Scrap sale','Interest','Rental income','Supplier reimbursement','Other non-order income')),
    'invalid_finance_category');
  PERFORM private.rpc_require(v_kind<>'income' OR length(v_reference) BETWEEN 3 AND 100,'income_reference_required');
  PERFORM private.rpc_require(v_paid=0 OR (length(v_reference) BETWEEN 3 AND 100
    AND p_request->>'payment_method' IN ('cash','upi','card','bank_transfer','cheque')
    AND (p_request->>'payment_date')::date BETWEEN v_date AND (now() AT TIME ZONE 'Asia/Kolkata')::date),
    'invalid_reported_payment');
  IF v_kind='income' THEN
    PERFORM private.rpc_require(v_title !~* '(^|[^A-Z0-9])ZP-[A-Z0-9-]+'
      AND v_doc !~* '(^|[^A-Z0-9])ZP-[A-Z0-9-]+'
      AND v_reference !~* '(^|[^A-Z0-9])ZP-[A-Z0-9-]+', 'order_income_must_use_payments','23514');
    PERFORM private.rpc_require(NOT EXISTS (
      SELECT 1 FROM public.payments p WHERE p.branch_id=v_branch AND p.purpose='order'
        AND lower(btrim(coalesce(p.external_reference,'')))=lower(v_reference)
    ),'order_income_must_use_payments','23514');
    PERFORM private.rpc_require(NOT EXISTS (
      SELECT 1 FROM public.orders o WHERE o.branch_id=v_branch AND
        lower(o.order_number) IN (lower(v_reference),lower(v_doc))
    ),'order_income_must_use_payments','23514');
  END IF;
  v_meta := jsonb_build_object('reference',coalesce(v_reference,''),'reported_paid_paise',v_paid,
    'payment_method',coalesce(p_request->>'payment_method',''),'payment_date',coalesce(p_request->>'payment_date',''),
    'phone',coalesce(p_request->>'phone',''),'email',coalesce(p_request->>'email',''));
  IF p_request->>'item_id' IS NULL THEN
    PERFORM private.rpc_require(NOT EXISTS (SELECT 1 FROM public.expenses WHERE id=p_request_id),'finance_request_already_used','23505');
    INSERT INTO public.expenses(id,branch_id,title,category,amount_paise,expense_date,payee_name,description,status,
      requested_by,reviewed_by,reviewed_at,decision_reason,entry_kind,entry_source,document_number,finance_data)
    VALUES(p_request_id,v_branch,v_title,v_category,v_amount,v_date,v_payee,coalesce(p_request->>'description',''),
      CASE WHEN v_manual THEN 'approved' WHEN v_submit THEN 'pending' ELSE 'draft' END,
      v_actor,CASE WHEN v_manual THEN v_actor END,CASE WHEN v_manual THEN now() END,
      CASE WHEN v_manual THEN 'Admin manual entry' END,v_kind,CASE WHEN v_manual THEN 'admin' ELSE 'crm' END,v_doc,v_meta)
    RETURNING * INTO v_entry;
  ELSE
    PERFORM private.rpc_require(NOT v_manual,'manual_entry_is_immutable','42501');
    SELECT * INTO v_entry FROM public.expenses WHERE id=(p_request->>'item_id')::uuid FOR UPDATE;
    PERFORM private.rpc_require(FOUND AND v_entry.entry_source='crm' AND v_entry.requested_by=v_actor
      AND v_entry.status IN ('draft','rejected') AND v_entry.branch_id=v_branch
      AND v_entry.entry_kind=v_kind AND v_entry.salary_statement_id IS NULL,'finance_entry_not_editable','42501');
    PERFORM private.rpc_require(v_entry.version=(p_request->>'expected_version')::bigint,'stale_finance_entry','40001');
    UPDATE public.expenses SET title=v_title,category=v_category,amount_paise=v_amount,expense_date=v_date,
      payee_name=v_payee,description=coalesce(p_request->>'description',''),document_number=v_doc,
      finance_data=v_meta,status=CASE WHEN v_submit THEN 'pending' ELSE 'draft' END,
      reviewed_by=NULL,reviewed_at=NULL,decision_reason=NULL WHERE id=v_entry.id RETURNING * INTO v_entry;
  END IF;
  RETURN jsonb_build_object('entry_id',v_entry.id,'branch_id',v_entry.branch_id,'status',v_entry.status,'version',v_entry.version);
END $function$;
REVOKE ALL ON FUNCTION public.save_finance_entry(jsonb,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_finance_entry(jsonb,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.finance_entry_history(p_entry_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $function$
DECLARE v_branch uuid;
BEGIN
  SELECT branch_id INTO v_branch FROM public.expenses WHERE id=p_entry_id;
  PERFORM private.rpc_require(FOUND,'finance_entry_unavailable','42501');
  PERFORM private.rpc_permission(v_branch,'expenses','view');
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'at',e.occurred_at,
    'actor',coalesce(p.full_name,'Staff'),'action',e.action,
    'before_status',e.before_snapshot->>'status','after_status',e.after_snapshot->>'status',
    'changed_fields',e.changed_fields) ORDER BY e.occurred_at,e.id)
    FROM private.audit_events e LEFT JOIN public.profiles p ON p.id=e.actor_id
    WHERE e.module='expenses' AND e.entity_type='expenses' AND e.entity_id=p_entry_id),'[]'::jsonb);
END $function$;
REVOKE ALL ON FUNCTION public.finance_entry_history(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.finance_entry_history(uuid) TO authenticated;

DO $realtime$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='expenses') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.expenses;
  END IF;
END $realtime$;
NOTIFY pgrst, 'reload schema';
COMMIT;
