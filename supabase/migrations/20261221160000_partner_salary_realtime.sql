-- Publish authorized salary updates to the Partner App. Existing salary SELECT
-- RLS exposes only published or paid statements to the rider.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'salary_statements'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.salary_statements;
  END IF;
END $$;
