BEGIN;

-- Work photos remain canonical private Documents. Existing resident documents,
-- their RLS and Storage policies are unchanged; no tenant link is inferred.
ALTER TABLE public."Document" ADD COLUMN "workOrderPhotoPhase" text;
ALTER TABLE public."Document" ADD CONSTRAINT work_order_photo_document_shape CHECK (
  "workOrderPhotoPhase" IS NULL OR (
    "workOrderPhotoPhase" IN ('BEFORE','AFTER') AND "workOrderId" IS NOT NULL
    AND "type" = 'OTHER' AND "storageBucket" IS NOT NULL AND "storageBucket" = 'maintenance-files'
    AND "personId" IS NULL AND "maintenanceRequestId" IS NULL
    AND "applicationId" IS NULL AND "contractId" IS NULL
    AND "mimeType" IN ('image/jpeg','image/png','image/webp')
    AND "sizeBytes" BETWEEN 1 AND 10485760 AND sha256 ~ '^[a-f0-9]{64}$'
  )
);
CREATE UNIQUE INDEX work_order_photo_content_once
  ON public."Document"("workOrderId","workOrderPhotoPhase",sha256)
  WHERE "workOrderPhotoPhase" IS NOT NULL;

CREATE FUNCTION public.register_contractor_work_order_photo(
  p_organization_id text, p_user_id text, p_work_order_id text, p_document_id text,
  p_phase text, p_file_name text, p_mime_type text, p_size_bytes integer, p_sha256 text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
  v_order public."WorkOrder"%ROWTYPE;
  v_supplier text;
  v_existing public."Document"%ROWTYPE;
  v_key text;
BEGIN
  PERFORM public.assert_service_role();
  IF p_phase IS NULL OR p_phase NOT IN ('BEFORE','AFTER')
    OR p_document_id IS NULL OR p_document_id !~ '^[a-f0-9-]{36}$'
    OR p_organization_id IS NULL OR p_organization_id !~ '^[a-zA-Z0-9_-]{1,128}$'
    OR p_work_order_id IS NULL OR p_work_order_id !~ '^[a-zA-Z0-9_-]{1,128}$'
    OR p_sha256 IS NULL OR p_sha256 !~ '^[a-f0-9]{64}$'
    OR p_mime_type IS NULL OR p_mime_type NOT IN ('image/jpeg','image/png','image/webp')
    OR p_size_bytes IS NULL OR p_size_bytes NOT BETWEEN 1 AND 10485760
    OR NULLIF(btrim(p_file_name),'') IS NULL OR length(p_file_name) > 200 THEN
    RAISE EXCEPTION 'invalid_work_order_photo' USING ERRCODE = '22023';
  END IF;
  SELECT u."supplierId" INTO v_supplier FROM public."User" u
    JOIN public."Supplier" s ON s.id = u."supplierId" AND s."organizationId" = u."organizationId" AND s."isActive"
    WHERE u.id = p_user_id AND u."organizationId" = p_organization_id AND u."isActive"
      AND EXISTS (SELECT 1 FROM public."UserRole" ur JOIN public."Role" r ON r.id = ur."roleId"
        WHERE ur."userId" = u.id AND ur."propertyId" IS NULL AND r.slug = 'contractor'
          AND ((r."organizationId" IS NULL AND r."isSystem") OR r."organizationId" = p_organization_id));
  IF v_supplier IS NULL THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_order FROM public."WorkOrder"
    WHERE id = p_work_order_id AND "organizationId" = p_organization_id AND "supplierId" = v_supplier FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501'; END IF;

  -- Re-reading a committed immutable photo is safe even if the order was
  -- approved after a response was lost. New photos require an editable order.
  SELECT * INTO v_existing FROM public."Document" WHERE "organizationId" = p_organization_id
    AND "workOrderId" = p_work_order_id AND "workOrderPhotoPhase" = p_phase AND sha256 = p_sha256;
  IF FOUND THEN
    IF v_existing."archivedAt" IS NOT NULL OR v_existing."mimeType" <> p_mime_type
      OR v_existing."sizeBytes" <> p_size_bytes THEN
      RAISE EXCEPTION 'work_order_photo_conflict' USING ERRCODE = 'PT409';
    END IF;
    RETURN v_existing.id;
  END IF;
  IF v_order.status NOT IN ('ACCEPTED','BOOKED','IN_PROGRESS','DONE') THEN
    RAISE EXCEPTION 'work_order_photo_not_editable' USING ERRCODE = 'PT409';
  END IF;
  IF (SELECT count(*) FROM public."Document" WHERE "organizationId" = p_organization_id
    AND "workOrderId" = p_work_order_id AND "workOrderPhotoPhase" = p_phase AND "archivedAt" IS NULL) >= 5 THEN
    RAISE EXCEPTION 'work_order_photo_limit' USING ERRCODE = 'PT409';
  END IF;
  v_key := p_organization_id || '/work-orders/' || p_work_order_id || '/' || lower(p_phase) || '/' || p_sha256 ||
    CASE p_mime_type WHEN 'image/jpeg' THEN '.jpg' WHEN 'image/png' THEN '.png' ELSE '.webp' END;
  INSERT INTO public."Document" (id,"organizationId",type,title,"fileName","mimeType","sizeBytes",
    "storageKey","storageBucket",sha256,"workOrderId","workOrderPhotoPhase","uploadedByUserId")
    VALUES(p_document_id,p_organization_id,'OTHER',
      CASE p_phase WHEN 'BEFORE' THEN 'Före arbetet: ' ELSE 'Efter arbetet: ' END || btrim(p_file_name),
      btrim(p_file_name),p_mime_type,p_size_bytes,v_key,'maintenance-files',p_sha256,p_work_order_id,p_phase,p_user_id);
  INSERT INTO public."AuditEvent"("organizationId","userId","actorType","actorId",action,"entityType","entityId","after")
    VALUES(p_organization_id,p_user_id,'user',p_user_id,'work_order_photo_added','work_order',p_work_order_id,
      jsonb_build_object('documentId',p_document_id,'phase',p_phase));
  RETURN p_document_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.register_contractor_work_order_photo(text,text,text,text,text,text,text,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_contractor_work_order_photo(text,text,text,text,text,text,text,integer,text) TO service_role;

COMMIT;
