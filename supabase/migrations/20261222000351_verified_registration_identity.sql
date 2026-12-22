BEGIN;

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
    SELECT p."id", p."firstName", p."lastName", ids.email, ids.number, p."protectedIdentity", p."gdprAnonymizedAt"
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
    IF candidate."protectedIdentity" OR candidate."gdprAnonymizedAt" IS NOT NULL OR match IS NOT NULL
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


-- K21/K53/K120: matching email, even with a matching name, is never
-- sufficient. Require a pre-existing, independent identity anchor.
CREATE FUNCTION public.registration_identity(p_org text,p_email text,p_number text,p_source text,p_external text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  candidate jsonb;
  linked text;
  normalized text := NULLIF(regexp_replace(COALESCE(p_number,''),'[^0-9]','','g'),'');
BEGIN
  candidate := public.resolve_tenant_import_identity(p_org,p_email,p_number);
  IF NULLIF(btrim(p_external),'') IS NOT NULL THEN
    SELECT r."personId" INTO linked FROM public."ExternalReference" r
      WHERE r."organizationId"=p_org AND r."entityType"='customer'
        AND r."externalSystem"=btrim(p_source) AND r."externalId"=btrim(p_external);
    IF linked IS NOT NULL AND linked IS DISTINCT FROM candidate->>'id' THEN
      RAISE EXCEPTION 'external_customer_reference_conflict' USING ERRCODE='23514';
    END IF;
  END IF;
  IF candidate IS NOT NULL AND linked IS NULL AND NOT EXISTS (
    SELECT FROM public."Person" p WHERE p.id=candidate->>'id' AND p."organizationId"=p_org
      AND normalized IS NOT NULL AND normalized=regexp_replace(p."personalNumber",'[^0-9]','','g')
      AND NOT p."protectedIdentity" AND p."gdprAnonymizedAt" IS NULL
  ) THEN RAISE EXCEPTION 'tenant_identity_conflict' USING ERRCODE='23514'; END IF;
  RETURN candidate;
END;
$$;
REVOKE ALL ON FUNCTION public.registration_identity(text,text,text,text,text) FROM PUBLIC, anon, authenticated, service_role;

-- Scope the update to the two calls and fail on an unexpected predecessor.
DO $change$
DECLARE
  command text;
  original text;
  replacement text;
  entry record;
BEGIN
  FOR entry IN SELECT * FROM (VALUES
    ('register_existing_tenant',
     'public.resolve_tenant_import_identity(p_organization_id, v_email, v_personal_number)',
     'public.registration_identity(p_organization_id,v_email,v_personal_number,p_external_system,p_external_customer_id)'),
    ('tenant_import_row_preview',
     $old$public.resolve_tenant_import_identity(p_organization_id, p_row->>'email', p_row->>'personalNumber')$old$,
     $new$public.registration_identity(p_organization_id,p_row->>'email',p_row->>'personalNumber',p_row->>'externalSystem',p_row->>'externalCustomerId')$new$)
  ) AS edits(name,prior,updated) LOOP
    SELECT pg_get_functiondef(p.oid) INTO STRICT original FROM pg_proc p
      WHERE p.pronamespace='public'::regnamespace AND p.proname=entry.name;
    command := replace(original,entry.prior,entry.updated);
    IF command=original THEN RAISE EXCEPTION 'registration_predecessor_mismatch'; END IF;
    IF entry.name='tenant_import_row_preview' THEN
      replacement := $new$IF SQLERRM='external_customer_reference_conflict' THEN
      RETURN jsonb_build_object('status','error','message','Externt kund-ID och kontaktuppgifter kräver manuell granskning.');
    END IF;
    IF SQLERRM <> 'tenant_identity_conflict'$new$;
      command := replace(command,$old$IF SQLERRM <> 'tenant_identity_conflict'$old$,replacement);
      IF position(replacement in command)=0 THEN RAISE EXCEPTION 'preview_error_handler_mismatch'; END IF;
    END IF;
    EXECUTE command;
  END LOOP;
END
$change$;

COMMIT;
