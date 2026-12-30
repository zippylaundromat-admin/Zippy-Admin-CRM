-- Publish wallet ledger inserts so authorized CRM staff and customers can refetch
-- balances and history through their existing row level SELECT policies.
DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_publication_tables
     WHERE pubname = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename = 'customer_balance_entries'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.customer_balance_entries;
  END IF;
END
$migration$;
