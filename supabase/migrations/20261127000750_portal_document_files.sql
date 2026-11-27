BEGIN;

ALTER TABLE public."Document"
  ADD COLUMN "storageBucket" text,
  ADD CONSTRAINT "Document_private_storage_bucket" CHECK ("storageBucket" IN (
    'tenant-documents', 'application-documents', 'contract-drafts', 'signed-contracts',
    'maintenance-files', 'inspection-files', 'invoice-files'
  ));

-- The maintenance uploader is the established writer with a known bucket.
UPDATE public."Document" d
SET "storageBucket" = 'maintenance-files'
WHERE d."maintenanceRequestId" IS NOT NULL
  AND d."personId" IS NOT NULL
  AND split_part(d."storageKey", '/', 1) = d."organizationId"
  AND split_part(d."storageKey", '/', 2) = d."personId"
  AND split_part(d."storageKey", '/', 3) = d."maintenanceRequestId";

CREATE FUNCTION public.current_person_document_catalog(p_document_id text DEFAULT NULL)
RETURNS TABLE ("payload" jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  WITH actor AS (
    SELECT public.current_app_person_id() AS person_id,
           public.current_app_organization_id() AS organization_id
  )
  SELECT jsonb_build_object(
    'id', d."id", 'title', d."title", 'type', d."type",
    'version', d."version", 'signStatus', d."signStatus", 'createdAt', d."createdAt",
    'contract', CASE WHEN c."id" IS NOT NULL THEN jsonb_build_object('contractNumber', c."contractNumber") END,
    'hasFile', d."storageBucket" IS NOT NULL
  ) || CASE WHEN p_document_id IS NOT NULL THEN jsonb_build_object(
    'organizationId', d."organizationId", 'personId', d."personId", 'contractId', d."contractId",
    'applicationId', d."applicationId", 'maintenanceRequestId', d."maintenanceRequestId",
    'storageBucket', d."storageBucket", 'storageKey', d."storageKey", 'mimeType', d."mimeType"
  ) ELSE '{}'::jsonb END
  FROM public."Document" d
  CROSS JOIN actor
  LEFT JOIN public."Contract" c ON c."id" = d."contractId" AND c."organizationId" = d."organizationId"
  WHERE d."organizationId" = actor.organization_id
    AND d."archivedAt" IS NULL
    AND (p_document_id IS NULL OR d."id" = p_document_id)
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
  ORDER BY d."createdAt" DESC, d."id"
  LIMIT 200
$function$;

REVOKE ALL ON FUNCTION public.current_person_document_catalog(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_document_catalog(text) TO authenticated;
COMMIT;
