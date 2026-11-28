BEGIN;

-- Server-side account lookups and the security-invoker invoice metrics view
-- must work even when Supabase does not install default table grants.
GRANT SELECT ON TABLE public."User", public."Role", public."UserRole", public."Invoice"
  TO service_role;

COMMIT;
