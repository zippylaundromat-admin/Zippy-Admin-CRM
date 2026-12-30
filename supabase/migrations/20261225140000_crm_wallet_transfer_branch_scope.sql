-- Wallet eligibility and transfer rules are defined per branch by rpc_wallet_rules.
-- Add only the required scope key; preserve any existing organization policy keys.
BEGIN;

DO $migration$
DECLARE
  v_policy jsonb;
BEGIN
  SELECT wallet_transfer_policy
    INTO v_policy
    FROM public.organization_settings
   WHERE singleton = true
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization_settings singleton row is required to configure wallet transfer scope';
  END IF;

  IF v_policy ? 'scope' AND v_policy->>'scope' IS DISTINCT FROM 'branch' THEN
    RAISE EXCEPTION 'wallet_transfer_policy.scope is already configured to a non-branch value';
  END IF;

  UPDATE public.organization_settings
     SET wallet_transfer_policy = coalesce(v_policy, '{}'::jsonb) || jsonb_build_object('scope', 'branch'),
         updated_at = now()
   WHERE singleton = true;
END
$migration$;

COMMIT;
