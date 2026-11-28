BEGIN;

-- One canonical visibility predicate serves both the paged portal and exact file authorization.
CREATE FUNCTION public.current_person_document_catalog_page(
  p_document_id text DEFAULT NULL,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 50,
  p_type text DEFAULT NULL,
  p_search text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  WITH actor AS (
    SELECT public.current_app_person_id() AS person_id,
           public.current_app_organization_id() AS organization_id
  ), visible AS (
    SELECT d."id", d."createdAt", jsonb_build_object(
      'id', d."id", 'title', d."title", 'type', d."type",
      'version', d."version", 'signStatus', d."signStatus", 'createdAt', d."createdAt",
      'contract', CASE WHEN c."id" IS NOT NULL THEN jsonb_build_object('contractNumber', c."contractNumber") END,
      'hasFile', d."storageBucket" IS NOT NULL
    ) || CASE WHEN p_document_id IS NOT NULL THEN jsonb_build_object(
      'organizationId', d."organizationId", 'personId', d."personId", 'contractId', d."contractId",
      'applicationId', d."applicationId", 'maintenanceRequestId', d."maintenanceRequestId",
      'storageBucket', d."storageBucket", 'storageKey', d."storageKey", 'mimeType', d."mimeType"
    ) ELSE '{}'::jsonb END AS payload
    FROM public."Document" d
    CROSS JOIN actor
    LEFT JOIN public."Contract" c ON c."id" = d."contractId" AND c."organizationId" = d."organizationId"
    WHERE d."organizationId" = actor.organization_id
      AND d."archivedAt" IS NULL
      AND (p_document_id IS NULL OR d."id" = p_document_id)
      AND (NULLIF(p_type, '') IS NULL OR d."type"::text = p_type)
      AND (NULLIF(btrim(p_search), '') IS NULL
        OR strpos(lower(d."title"), lower(left(btrim(p_search), 120))) > 0
        OR strpos(lower(coalesce(c."contractNumber", '')), lower(left(btrim(p_search), 120))) > 0)
      AND (
        d."personId" = actor.person_id
        OR EXISTS (
          SELECT 1 FROM public."ApplicationMember" am
          JOIN public."Application" a ON a."id" = am."applicationId"
          WHERE a."id" = d."applicationId" AND a."organizationId" = actor.organization_id
            AND am."personId" = actor.person_id
        )
        OR EXISTS (
          SELECT 1 FROM public."ContractParty" cp
          WHERE cp."contractId" = c."id" AND cp."personId" = actor.person_id
        )
        OR EXISTS (
          SELECT 1 FROM public."MaintenanceRequest" mr
          WHERE mr."id" = d."maintenanceRequestId" AND mr."organizationId" = actor.organization_id
            AND mr."personId" = actor.person_id
        )
      )
  ), page AS (
    SELECT id, "createdAt", payload FROM visible
    ORDER BY "createdAt" DESC, id
    OFFSET greatest(coalesce(p_offset, 0), 0)
    LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
  )
  SELECT jsonb_build_object(
    'items', coalesce((SELECT jsonb_agg(payload ORDER BY "createdAt" DESC, id) FROM page), '[]'::jsonb),
    'total', (SELECT count(*) FROM visible)
  );
$function$;

REVOKE ALL ON FUNCTION public.current_person_document_catalog_page(text,integer,integer,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_person_document_catalog_page(text,integer,integer,text,text)
  TO authenticated;

-- Existing callers and the file route keep the same signature and response shape.
CREATE OR REPLACE FUNCTION public.current_person_document_catalog(p_document_id text DEFAULT NULL)
RETURNS TABLE ("payload" jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT item.payload
  FROM jsonb_array_elements(
    public.current_person_document_catalog_page(p_document_id, 0, 200, NULL, NULL)->'items'
  ) AS item(payload);
$function$;

REVOKE ALL ON FUNCTION public.current_person_document_catalog(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_document_catalog(text) TO authenticated;

COMMIT;
