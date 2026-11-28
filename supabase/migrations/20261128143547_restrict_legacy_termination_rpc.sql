BEGIN;

-- Reconcile production ACL drift: the legacy cancellation RPC is internal only.
-- The versioned, permission-checked cancel_requested_contract_termination is the public staff entry point.
REVOKE ALL ON FUNCTION public.cancel_contract_termination(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_contract_termination(text,text) TO service_role;

COMMIT;
