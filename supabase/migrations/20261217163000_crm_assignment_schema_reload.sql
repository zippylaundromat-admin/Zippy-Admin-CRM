-- Ensure PostgREST exposes the replaced CRM RPC immediately.
NOTIFY pgrst,'reload schema';
