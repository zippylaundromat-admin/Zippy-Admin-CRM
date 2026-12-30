-- Dispatch due notification jobs through the existing worker endpoint.
-- The matching worker credential must be provisioned in Supabase Vault first.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

DO $preflight$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM vault.decrypted_secrets
    WHERE name = 'zippy_worker_secret'
      AND length(decrypted_secret) >= 32
  ) THEN
    RAISE EXCEPTION 'notification scheduler requires zippy_worker_secret in Supabase Vault';
  END IF;
END
$preflight$;

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

SELECT cron.unschedule(jobid)
FROM cron.job
WHERE jobname = 'zippy-dispatch-notifications';

SELECT cron.schedule(
  'zippy-dispatch-notifications',
  '* * * * *',
  $dispatch$
    WITH worker_secret AS MATERIALIZED (
      SELECT decrypted_secret
      FROM vault.decrypted_secrets
      WHERE name = 'zippy_worker_secret'
        AND length(decrypted_secret) >= 32
      LIMIT 1
    ), due_jobs AS MATERIALIZED (
      SELECT id
      FROM private.integration_jobs
      WHERE kind = 'dispatch_notification'
        AND (
          (status IN ('pending', 'failed') AND next_attempt_at <= now())
          OR (status = 'processing' AND locked_until < now())
        )
      ORDER BY next_attempt_at, id
      LIMIT 25
    )
    SELECT net.http_post(
      url := 'https://nriywprdmcgqxkukrkla.supabase.co/functions/v1/dispatch-notifications',
      headers := jsonb_build_object(
        'content-type', 'application/json',
        'x-zippy-worker-secret', worker_secret.decrypted_secret
      ),
      body := jsonb_build_object('job_id', due_jobs.id),
      timeout_milliseconds := 10000
    )
    FROM due_jobs
    CROSS JOIN worker_secret;
  $dispatch$
);

COMMIT;
