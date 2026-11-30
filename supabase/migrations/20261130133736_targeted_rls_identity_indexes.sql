BEGIN;

-- Evaluate the request identity once per policy expression/statement. The
-- predicates, roles and existing table grants remain exactly the same.
ALTER POLICY "user_read_own_profile" ON public."User"
  USING ("authUserId" = (SELECT auth.uid()));
ALTER POLICY "user_update_own_profile" ON public."User"
  USING ("authUserId" = (SELECT auth.uid()))
  WITH CHECK ("authUserId" = (SELECT auth.uid()) AND "isActive" = true);

-- The import resolver and canonical registration lock normalize stored values.
-- Plain email/personalNumber indexes cannot satisfy those expressions. Keep
-- these non-unique: conflicting normalized identities must still reach the
-- existing explicit conflict check, rather than changing data or constraints.
CREATE INDEX "Person_organization_normalized_email_idx"
  ON public."Person" ("organizationId", lower(btrim("email")));
CREATE INDEX "Person_organization_normalized_number_idx"
  ON public."Person" ("organizationId",
    (NULLIF(regexp_replace(COALESCE("personalNumber", ''), '[^0-9]', '', 'g'), '')));

CREATE OR REPLACE FUNCTION public.resolve_tenant_import_identity(
  p_organization_id text,
  p_email text,
  p_personal_number text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  normalized_email text := NULLIF(lower(trim(p_email)), '');
  normalized_number text := NULLIF(regexp_replace(COALESCE(p_personal_number, ''), '[^0-9]', '', 'g'), '');
  candidate record;
  match jsonb;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service_role_required' USING ERRCODE = '42501';
  END IF;

  FOR candidate IN
    SELECT p."id", p."firstName", p."lastName", ids.email, ids.number
    FROM public."Person" p
    CROSS JOIN LATERAL (
      SELECT NULLIF(lower(trim(p."email")), '') AS email,
        NULLIF(regexp_replace(COALESCE(p."personalNumber", ''), '[^0-9]', '', 'g'), '') AS number
    ) ids
    WHERE p."organizationId" = p_organization_id
      -- Empty inputs are already NULL. Removing NULLIF only in this equality
      -- preserves matching semantics and uses the same index as registration.
      AND (lower(btrim(p."email")) = normalized_email OR ids.number = normalized_number)
  LOOP
    IF match IS NOT NULL
       OR (normalized_email IS NOT NULL AND candidate.email IS NOT NULL AND candidate.email <> normalized_email)
       OR (normalized_number IS NOT NULL AND candidate.number IS NOT NULL AND candidate.number <> normalized_number)
    THEN
      RAISE EXCEPTION 'tenant_identity_conflict' USING ERRCODE = '23514';
    END IF;

    match := jsonb_build_object('id', candidate."id", 'firstName', candidate."firstName",
      'lastName', candidate."lastName", 'matchedBy',
      CASE WHEN candidate.email = normalized_email THEN 'email' ELSE 'personalNumber' END);
  END LOOP;
  RETURN match;
END
$function$;

REVOKE ALL ON FUNCTION public.resolve_tenant_import_identity(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_tenant_import_identity(text,text,text) TO service_role;

COMMIT;
