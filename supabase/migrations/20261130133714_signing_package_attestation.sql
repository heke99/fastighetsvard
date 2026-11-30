BEGIN;

-- Only the trusted server may record that every source and archive byte hash
-- was verified. Authentication alone cannot manufacture this receipt.
CREATE TABLE public."ContractSigningPackage" (
  "contractVersionId" text PRIMARY KEY REFERENCES public."ContractVersion"(id) ON DELETE RESTRICT,
  "organizationId" text NOT NULL REFERENCES public."Organization"(id) ON DELETE RESTRICT,
  "contractId" text NOT NULL REFERENCES public."Contract"(id) ON DELETE RESTRICT,
  "documentHash" text NOT NULL CHECK ("documentHash" ~ '^[a-f0-9]{64}$'),
  "sourceAssets" jsonb NOT NULL CHECK (jsonb_typeof("sourceAssets") = 'array'),
  assets jsonb NOT NULL CHECK (jsonb_typeof(assets) = 'array' AND jsonb_array_length(assets) BETWEEN 1 AND 5),
  "verifiedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "ContractSigningPackage_organizationId_idx" ON public."ContractSigningPackage"("organizationId");
CREATE INDEX "ContractSigningPackage_contractId_idx" ON public."ContractSigningPackage"("contractId");
ALTER TABLE public."ContractSigningPackage" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."ContractSigningPackage" FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public."ContractSigningPackage" TO service_role;

CREATE INDEX "ContractVersion_sourceAssets_storage_idx" ON public."ContractVersion"
USING gin ("sourceAssets" jsonb_path_ops) WHERE "sourceAssets" IS NOT NULL;

CREATE FUNCTION public.guard_signing_package_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'signing_package_is_immutable' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER "ContractSigningPackage_immutable" BEFORE UPDATE OR DELETE ON public."ContractSigningPackage"
FOR EACH ROW EXECUTE FUNCTION public.guard_signing_package_immutable();
REVOKE ALL ON FUNCTION public.guard_signing_package_immutable() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_signing_package_immutable() TO service_role;

CREATE FUNCTION public.guard_signing_storage_immutable()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
  -- Storage may refresh access/update timestamps while serving a download.
  -- Object identity, version, content metadata and ownership remain immutable.
  IF TG_OP = 'UPDATE' AND
      (to_jsonb(NEW) - ARRAY['last_accessed_at','updated_at']) IS NOT DISTINCT FROM
      (to_jsonb(OLD) - ARRAY['last_accessed_at','updated_at']) THEN RETURN NEW; END IF;
  IF OLD.bucket_id = 'signed-contracts' OR (OLD.bucket_id = 'contract-drafts' AND EXISTS (
    SELECT 1 FROM public."ContractVersion" cv
    WHERE cv."sourceAssets" IS NOT NULL
      AND cv."sourceAssets" @> jsonb_build_array(jsonb_build_object('key', OLD.name))
  )) THEN
    RAISE EXCEPTION 'signing_object_is_immutable' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "signing_storage_immutable" BEFORE UPDATE OR DELETE ON storage.objects
FOR EACH ROW EXECUTE FUNCTION public.guard_signing_storage_immutable();
REVOKE ALL ON FUNCTION public.guard_signing_storage_immutable() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_signing_storage_immutable() TO service_role;

CREATE FUNCTION public.prepare_contract_signing_package(
  p_organization_id text, p_contract_id text, p_version_id text, p_document_hash text, p_assets jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_contract public."Contract"%ROWTYPE;
  v_version public."ContractVersion"%ROWTYPE;
  v_previous public."ContractSigningPackage"%ROWTYPE;
  v_asset jsonb;
  v_source jsonb;
  v_objects jsonb := '[]';
  v_object storage.objects%ROWTYPE;
  v_index integer := 0;
  v_total bigint := 0;
  v_key text;
BEGIN
  PERFORM public.assert_service_role();
  SELECT * INTO v_contract FROM public."Contract" WHERE id = p_contract_id
    AND "organizationId" = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'contract_not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_version FROM public."ContractVersion" WHERE id = p_version_id
    AND "contractId" = p_contract_id AND "documentHash" = p_document_hash
    AND NOT EXISTS (SELECT 1 FROM public."ContractVersion" newer
      WHERE newer."contractId" = p_contract_id AND newer."versionNumber" > "ContractVersion"."versionNumber");
  IF NOT FOUND OR v_version."sourceAssets" IS NULL THEN
    RAISE EXCEPTION 'contract_signing_source_required' USING ERRCODE = '55000';
  END IF;
  IF jsonb_typeof(p_assets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'signing_package_invalid' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_assets) NOT BETWEEN 1 AND 5 OR
      jsonb_array_length(p_assets) <> jsonb_array_length(v_version."sourceAssets") THEN
    RAISE EXCEPTION 'signing_package_invalid' USING ERRCODE = '22023';
  END IF;
  FOR v_asset IN SELECT value FROM jsonb_array_elements(p_assets) LOOP
    v_source := v_version."sourceAssets" -> v_index;
    v_key := p_organization_id || '/' || p_contract_id || '/' || p_version_id ||
      CASE WHEN v_index = 0 THEN '' ELSE '-' || v_index END || '.pdf';
    IF jsonb_typeof(v_asset) IS DISTINCT FROM 'object' OR
        v_asset->>'key' IS DISTINCT FROM v_key OR
        v_asset->>'name' IS DISTINCT FROM v_source->>'name' OR
        v_asset->>'sha256' IS DISTINCT FROM v_source->>'sha256' OR
        coalesce(v_asset->>'sizeBytes', '') !~ '^[1-9][0-9]{0,6}$' THEN
      RAISE EXCEPTION 'signing_package_invalid' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_object FROM storage.objects WHERE bucket_id = 'signed-contracts' AND name = v_key FOR SHARE;
    IF NOT FOUND OR coalesce((v_object.metadata->>'size')::bigint, 0) <> (v_asset->>'sizeBytes')::bigint THEN
      RAISE EXCEPTION 'signing_package_file_missing' USING ERRCODE = '55000';
    END IF;
    v_total := v_total + (v_asset->>'sizeBytes')::bigint;
    v_objects := v_objects || jsonb_build_array(jsonb_build_object(
      'name', v_asset->>'name', 'key', v_key, 'sha256', v_asset->>'sha256',
      'sizeBytes', (v_asset->>'sizeBytes')::integer, 'storageObjectId', v_object.id,
      'storageBucket', 'signed-contracts'));
    v_index := v_index + 1;
  END LOOP;
  IF v_total > 4194304 THEN RAISE EXCEPTION 'signing_package_too_large' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_previous FROM public."ContractSigningPackage" WHERE "contractVersionId" = p_version_id;
  IF FOUND THEN
    IF v_previous."documentHash" IS DISTINCT FROM p_document_hash OR
        v_previous."sourceAssets" IS DISTINCT FROM v_version."sourceAssets" OR
        v_previous.assets IS DISTINCT FROM v_objects THEN
      RAISE EXCEPTION 'signing_package_conflict' USING ERRCODE = '55000';
    END IF;
    RETURN jsonb_build_object('contractVersionId', p_version_id, 'isReplay', true);
  END IF;
  IF v_contract.status <> 'SIGNED' OR v_contract."landlordCountersignedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'contract_not_ready_for_countersign' USING ERRCODE = '55000';
  END IF;
  INSERT INTO public."ContractSigningPackage" ("contractVersionId", "organizationId", "contractId", "documentHash", "sourceAssets", assets)
  VALUES (p_version_id, p_organization_id, p_contract_id, p_document_hash, v_version."sourceAssets", v_objects);
  RETURN jsonb_build_object('contractVersionId', p_version_id, 'isReplay', false);
END;
$$;
REVOKE ALL ON FUNCTION public.prepare_contract_signing_package(text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_contract_signing_package(text,text,text,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.finalize_contract_signing_source(p_contract_id text, p_version_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_contract public."Contract"%ROWTYPE;
  v_version public."ContractVersion"%ROWTYPE;
  v_package public."ContractSigningPackage"%ROWTYPE;
  v_user_id text := public.current_app_user_id();
  v_signatures jsonb;
  v_evidence jsonb;
  v_file jsonb;
  v_index integer := 0;
BEGIN
  IF v_user_id IS NULL OR NOT public.app_has_permission('contracts:approve') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_contract FROM public."Contract" WHERE id = p_contract_id
    AND "organizationId" = public.current_app_organization_id() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'contract_not_found' USING ERRCODE = 'P0002'; END IF;
  IF EXISTS (SELECT 1 FROM public."ContractSignature" cs
      WHERE cs."contractId" = p_contract_id AND cs."personId" = public.current_app_person_id()) THEN
    RAISE EXCEPTION 'countersigner_cannot_be_tenant_signer' USING ERRCODE = '42501';
  END IF;
  SELECT v.* INTO v_version FROM public."ContractVersion" v
  WHERE v.id = p_version_id AND v."contractId" = p_contract_id AND v."sourceAssets" IS NOT NULL
    AND EXISTS (SELECT 1 FROM public."SigningSession" s WHERE s."contractVersionId" = v.id
      AND s."contractId" = v."contractId" AND s.status = 'COMPLETED')
    AND NOT EXISTS (SELECT 1 FROM public."ContractVersion" n WHERE n."contractId" = p_contract_id
      AND n."versionNumber" > v."versionNumber");
  IF NOT FOUND THEN RAISE EXCEPTION 'contract_signing_source_required' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO v_package FROM public."ContractSigningPackage" WHERE "contractVersionId" = p_version_id
    AND "contractId" = p_contract_id AND "organizationId" = v_contract."organizationId"
    AND "documentHash" = v_version."documentHash" AND "sourceAssets" = v_version."sourceAssets";
  IF NOT FOUND THEN RAISE EXCEPTION 'verified_signing_package_required' USING ERRCODE = '55000'; END IF;
  IF jsonb_array_length(v_package.assets) <> jsonb_array_length(v_version."sourceAssets") OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_package.assets) a WHERE NOT EXISTS (
      SELECT 1 FROM storage.objects o WHERE o.id::text = a->>'storageObjectId'
        AND o.bucket_id = 'signed-contracts' AND o.name = a->>'key'
        AND (o.metadata->>'size')::bigint = (a->>'sizeBytes')::bigint
    )
  ) THEN RAISE EXCEPTION 'verified_signing_package_incomplete' USING ERRCODE = '55000'; END IF;
  IF v_contract."landlordCountersignedAt" IS NOT NULL THEN
    IF v_contract."finalPdfStorageKey" = v_package.assets->0->>'key' AND EXISTS (
      SELECT 1 FROM public."EvidenceReport" er WHERE er."contractId" = p_contract_id
        AND er."contractVersionId" = p_version_id AND er."documentHash" = v_version."documentHash"
        AND er.report->'verifiedAssets' = v_package.assets
    ) THEN RETURN jsonb_build_object('contractId', p_contract_id, 'countersigned', true, 'isReplay', true); END IF;
    RAISE EXCEPTION 'contract_not_ready_for_countersign' USING ERRCODE = 'P0001';
  END IF;
  IF v_contract.status <> 'SIGNED' THEN
    RAISE EXCEPTION 'contract_not_ready_for_countersign' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public."ContractParty" cp WHERE cp."contractId" = p_contract_id
      AND cp."requiredSignature" AND cp.role <> 'LANDLORD'
      AND NOT EXISTS (SELECT 1 FROM public."ContractSignature" cs WHERE cs."contractPartyId" = cp.id
        AND cs."contractVersionId" = p_version_id AND cs."documentHash" = v_version."documentHash")) THEN
    RAISE EXCEPTION 'tenant_signature_evidence_incomplete' USING ERRCODE = 'P0001';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('signatureId', cs.id, 'partyId', cs."contractPartyId",
    'signedAt', cs."signedAt", 'method', cs."authenticationMethod") ORDER BY cs."signedAt", cs.id)
  INTO v_signatures FROM public."ContractSignature" cs WHERE cs."contractId" = p_contract_id
    AND cs."contractVersionId" = p_version_id AND cs."documentHash" = v_version."documentHash";
  IF v_signatures IS NULL THEN RAISE EXCEPTION 'tenant_signature_evidence_incomplete' USING ERRCODE = 'P0001'; END IF;
  v_evidence := jsonb_build_object('contractVersionId', p_version_id, 'versionNumber', v_version."versionNumber",
    'documentHash', v_version."documentHash", 'finalPdfHash', v_package.assets->0->>'sha256',
    'sourceAssets', v_version."sourceAssets", 'verifiedAssets', v_package.assets, 'verifiedAt', v_package."verifiedAt",
    'signatures', v_signatures, 'countersignedAt', CURRENT_TIMESTAMP, 'countersignedByUserId', v_user_id);
  UPDATE public."ContractVersion" SET "finalPdfHash" = v_package.assets->0->>'sha256',
    "finalPdfStorageKey" = v_package.assets->0->>'key', "lockedAt" = CURRENT_TIMESTAMP WHERE id = p_version_id;
  UPDATE public."Contract" SET "landlordCountersignedAt" = CURRENT_TIMESTAMP, "landlordCountersignedByUserId" = v_user_id,
    "finalDocumentHash" = v_package.assets->0->>'sha256', "finalPdfStorageKey" = v_package.assets->0->>'key',
    version = version + 1 WHERE id = p_contract_id;
  INSERT INTO public."EvidenceReport" ("organizationId", "contractId", "contractVersionId", "documentHash", "finalPdfHash", report)
  VALUES (v_contract."organizationId", p_contract_id, p_version_id, v_version."documentHash", v_package.assets->0->>'sha256', v_evidence);
  FOR v_file IN SELECT value FROM jsonb_array_elements(v_package.assets) LOOP
    INSERT INTO public."Document" ("organizationId", "contractId", type, title, "fileName", "mimeType",
      "sizeBytes", "storageKey", "storageBucket", sha256, version, "signStatus", "uploadedByUserId")
    VALUES (v_contract."organizationId", p_contract_id, 'CONTRACT',
      CASE WHEN v_index = 0 THEN 'Slutlig avtalsfil' ELSE 'Bilaga: ' || (v_file->>'name') END,
      v_file->>'name', 'application/pdf', (v_file->>'sizeBytes')::integer,
      v_file->>'key', 'signed-contracts', v_file->>'sha256', v_version."versionNumber", 'signed', v_user_id);
    v_index := v_index + 1;
  END LOOP;
  PERFORM public.write_audit_event(v_contract."organizationId", 'contract_countersigned', 'contract', p_contract_id,
    NULL, jsonb_build_object('contractVersionId', p_version_id, 'documentHash', v_version."documentHash", 'verifiedFileCount', v_index));
  RETURN jsonb_build_object('contractId', p_contract_id, 'countersigned', true, 'isReplay', false);
END;
$$;
REVOKE ALL ON FUNCTION public.finalize_contract_signing_source(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_contract_signing_source(text,text) TO authenticated;

COMMIT;
