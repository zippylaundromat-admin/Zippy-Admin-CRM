-- Let authorized Service Desk clients refresh rider requests and repayment history.
-- Existing SELECT RLS continues to determine which rows each subscriber can see.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'salary_advances') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.salary_advances;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'salary_advance_repayments') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.salary_advance_repayments;
    END IF;
  END IF;
END $$;
