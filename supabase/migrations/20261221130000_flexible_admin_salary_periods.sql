-- Extend the existing payroll ledger with explicit periods and a dated payout.
ALTER TABLE public.salary_statements
  ADD COLUMN period_start date,
  ADD COLUMN period_end date,
  ADD COLUMN payment_date date;

UPDATE public.salary_statements
SET period_start = pay_month,
    period_end = (pay_month + interval '1 month - 1 day')::date,
    payment_date = CASE WHEN credited_at IS NULL THEN NULL ELSE (credited_at AT TIME ZONE 'Asia/Kolkata')::date END;
