-- Expose only aggregate, verified cash state through the existing rider-scoped
-- assignment snapshot. No payment identifiers or write capability are exposed.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.partner_assignment_snapshot()'::regprocedure);
  old_fragment text := $old$'due_paise',greatest(0,private.rpc_order_balance(o.id))$old$;
  new_fragment text := $new$
       'due_paise',greatest(0,private.rpc_order_balance(o.id)),
       'outstanding_balance_paise',greatest(0,private.rpc_order_balance(o.id)),
       'cash_paid_paise',coalesce((SELECT sum(a.amount_paise)
         FROM public.payment_allocations a
         JOIN public.payments p ON p.id=a.payment_id
         WHERE a.order_id=o.id AND p.fulfillment_id=f.id
           AND p.method='cash' AND p.status='succeeded'),0),
       'cash_payment_status',CASE WHEN EXISTS(SELECT 1 FROM public.payments p3
         WHERE p3.fulfillment_id=f.id AND p3.method='cash' AND p3.status='succeeded')
         THEN 'succeeded' ELSE NULL END$new$;
BEGIN
  IF definition IS NULL OR strpos(definition,old_fragment)=0 THEN
    RAISE EXCEPTION 'Cash snapshot migration guard: partner snapshot shape changed';
  END IF;
  EXECUTE replace(definition,old_fragment,new_fragment);
END
$migration$;

NOTIFY pgrst,'reload schema';
