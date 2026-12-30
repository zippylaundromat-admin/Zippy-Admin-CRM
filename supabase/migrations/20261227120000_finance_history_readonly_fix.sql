-- The history RPC checks live branch permissions, which take row locks.
-- A STABLE function executes in a read-only snapshot and cannot call that check.
ALTER FUNCTION public.finance_entry_history(uuid) VOLATILE;
NOTIFY pgrst, 'reload schema';
