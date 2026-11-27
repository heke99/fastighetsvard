BEGIN;

ALTER TABLE public."Document" ADD COLUMN "purgeRequestedAt" timestamp(3);
ALTER TABLE public."WebhookDelivery" ADD COLUMN "payloadPurgedAt" timestamp(3);

CREATE FUNCTION public.purge_retained_maintenance_document(
  p_organization_id text, p_actor_user_id text, p_document_id text, p_finish boolean
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_document public."Document"%ROWTYPE;
BEGIN
  PERFORM public.assert_service_role();
  IF NOT EXISTS (
    SELECT 1 FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId" = u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id = ur."roleId" AND r.slug = 'superadmin'
      AND r."isSystem" AND r."organizationId" IS NULL
    WHERE u.id = p_actor_user_id AND u."isActive" AND u."staffDeactivatedAt" IS NULL
      AND u."organizationId" = p_organization_id
  ) THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_document FROM public."Document"
  WHERE id = p_document_id AND "organizationId" = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    IF p_finish IS TRUE THEN RETURN NULL; END IF;
    RAISE EXCEPTION 'document_unavailable' USING ERRCODE = '55000';
  END IF;
  IF v_document."retentionUntil" IS NULL OR v_document."retentionUntil" > timezone('UTC', now())
    OR v_document."storageBucket" IS DISTINCT FROM 'maintenance-files'
    OR v_document.type <> 'OTHER' OR v_document."contractId" IS NOT NULL
    OR v_document."signStatus" IS NOT NULL OR v_document."maintenanceRequestId" IS NULL
    OR v_document."personId" IS NULL
    OR split_part(v_document."storageKey", '/', 1) <> p_organization_id
    OR split_part(v_document."storageKey", '/', 2) <> v_document."personId"
    OR split_part(v_document."storageKey", '/', 3) <> v_document."maintenanceRequestId"
    OR EXISTS (SELECT 1 FROM public."Document" d WHERE d.id <> p_document_id
      AND d."storageKey" = v_document."storageKey"
      AND (d."storageBucket" IS NULL OR d."storageBucket" = 'maintenance-files'))
    OR EXISTS (SELECT 1 FROM public."Brand" b WHERE b."logoDocumentId" = p_document_id OR b."faviconDocumentId" = p_document_id)
  THEN RAISE EXCEPTION 'document_purge_not_eligible' USING ERRCODE = '55000'; END IF;

  IF v_document."purgeRequestedAt" IS NULL AND NOT EXISTS (
    SELECT 1 FROM public."MaintenanceRequest" m WHERE m.id = v_document."maintenanceRequestId"
      AND m."organizationId" = p_organization_id AND m.status IN ('CLOSED','REJECTED')
  ) THEN RAISE EXCEPTION 'document_purge_not_eligible' USING ERRCODE = '55000'; END IF;

  IF p_finish IS TRUE THEN
    IF v_document."purgeRequestedAt" IS NULL OR EXISTS (
      SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'maintenance-files' AND o.name = v_document."storageKey"
    ) THEN RAISE EXCEPTION 'document_purge_not_ready' USING ERRCODE = '55000'; END IF;
    DELETE FROM public."Document" WHERE id = p_document_id;
    PERFORM public.write_audit_event(p_organization_id, 'maintenance_document_purged', 'document', p_document_id,
      NULL, jsonb_build_object('type', v_document.type), 'user', p_actor_user_id);
    RETURN NULL;
  END IF;

  IF v_document."purgeRequestedAt" IS NULL THEN
    UPDATE public."Document" SET "purgeRequestedAt" = timezone('UTC', now()),
      "archivedAt" = coalesce("archivedAt", timezone('UTC', now())) WHERE id = p_document_id;
    PERFORM public.write_audit_event(p_organization_id, 'maintenance_document_purge_requested', 'document', p_document_id,
      NULL, jsonb_build_object('type', v_document.type), 'user', p_actor_user_id);
  END IF;
  RETURN v_document."storageKey";
END;
$function$;

CREATE FUNCTION public.close_partial_contract_signing(p_contract_id text, p_version_id text, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_actor text := public.current_app_user_id();
  v_now timestamp := clock_timestamp() AT TIME ZONE 'UTC';
  v_contract public."Contract"%ROWTYPE;
  v_offer_id text;
  v_application_id text;
  v_reason text := btrim(p_reason);
BEGIN
  IF v_actor IS NULL OR v_org IS NULL OR NOT public.app_has_permission('contracts:approve') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF v_reason IS NULL OR length(v_reason) NOT BETWEEN 5 AND 500 THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public."SigningSession" s WHERE s."organizationId" = v_org
    AND s."contractId" = p_contract_id ORDER BY s.id FOR UPDATE NOWAIT;
  SELECT * INTO v_contract FROM public."Contract" WHERE id = p_contract_id AND "organizationId" = v_org
    FOR UPDATE NOWAIT;
  IF NOT FOUND OR v_contract.status <> 'PARTIALLY_SIGNED' OR NOT EXISTS (
    SELECT 1 FROM public."ContractVersion" v
    JOIN public."ContractSignature" cs ON cs."contractVersionId" = v.id
      AND cs."contractId" = p_contract_id AND cs."organizationId" = v_org
    WHERE v.id = p_version_id AND v."contractId" = p_contract_id
      AND cs."documentHash" = v."documentHash"
      AND NOT EXISTS (SELECT 1 FROM public."ContractVersion" newer
        WHERE newer."contractId" = p_contract_id AND newer."versionNumber" > v."versionNumber")
  ) OR NOT EXISTS (
    SELECT 1 FROM public."SigningSession" WHERE "organizationId" = v_org AND "contractId" = p_contract_id
      AND "contractVersionId" = p_version_id AND status IN ('OPEN','EXPIRED') AND "expiresAt" <= v_now
  ) OR EXISTS (
    SELECT 1 FROM public."SigningSession" WHERE "organizationId" = v_org AND "contractId" = p_contract_id
      AND (status = 'COMPLETED' OR (status = 'OPEN' AND "expiresAt" > v_now))
  ) THEN RAISE EXCEPTION 'expired_partial_signing_required' USING ERRCODE = '55000'; END IF;

  UPDATE public."Reservation" SET status = 'RELEASED', "releasedAt" = v_now, "updatedAt" = v_now
  WHERE "organizationId" = v_org AND "contractId" = p_contract_id
    AND "unitId" = v_contract."unitId" AND status = 'ACTIVE'
  RETURNING "offerId" INTO v_offer_id;

  UPDATE public."SigningSession" SET status = 'CANCELLED' WHERE "organizationId" = v_org
    AND "contractId" = p_contract_id AND status IN ('OPEN','EXPIRED');
  UPDATE public."Contract" SET status = 'RESCINDED', version = version + 1 WHERE id = p_contract_id;
  UPDATE public."Offer" SET status = 'WITHDRAWN', "respondedAt" = v_now, version = version + 1
  WHERE id = v_offer_id AND "organizationId" = v_org AND "contractId" = p_contract_id AND status = 'ACCEPTED'
  RETURNING "applicationId" INTO v_application_id;
  UPDATE public."Application" SET status = 'UNDER_REVIEW', version = version + 1
  WHERE id = v_application_id AND "organizationId" = v_org AND status = 'CONTRACT_SENT';
  IF FOUND THEN
    INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment")
    VALUES (v_application_id, 'CONTRACT_SENT', 'UNDER_REVIEW', 'Signeringen avslutades av handläggaren.');
  END IF;
  INSERT INTO public."ContractStatusEvent" ("contractId", "fromStatus", "toStatus", "comment")
  VALUES (p_contract_id, 'PARTIALLY_SIGNED', 'RESCINDED', 'Signeringen avslutades efter passerad frist.');
  PERFORM public.write_audit_event(v_org, 'partial_signing_closed', 'contract', p_contract_id,
    jsonb_build_object('status', 'PARTIALLY_SIGNED'),
    jsonb_build_object('status', 'RESCINDED', 'versionId', p_version_id, 'reason', v_reason), 'user', v_actor);
END;
$function$;

REVOKE ALL ON FUNCTION public.purge_retained_maintenance_document(text,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_retained_maintenance_document(text,text,text,boolean) TO service_role;
REVOKE ALL ON FUNCTION public.close_partial_contract_signing(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_partial_contract_signing(text,text,text) TO authenticated, service_role;

CREATE FUNCTION public.purge_retired_webhook_payloads(p_before date)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_actor text := public.current_app_user_id();
  v_count integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId" = u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id = ur."roleId" AND r.slug = 'superadmin'
      AND r."isSystem" AND r."organizationId" IS NULL
    WHERE u.id = v_actor AND u."isActive" AND u."staffDeactivatedAt" IS NULL AND u."organizationId" = v_org
  ) THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501'; END IF;
  IF p_before IS NULL OR p_before > (now() AT TIME ZONE 'UTC')::date THEN
    RAISE EXCEPTION 'purge_cutoff_required' USING ERRCODE = '22023';
  END IF;

  WITH eligible AS (
    SELECT d.id FROM public."WebhookDelivery" d
    JOIN public."WebhookSubscription" s ON s.id = d."subscriptionId" AND s."organizationId" = d."organizationId"
    WHERE d."organizationId" = v_org AND NOT s."isActive" AND s."retiredAt" IS NOT NULL
      AND d.status IN ('DELIVERED','DEAD_LETTER') AND d."payloadPurgedAt" IS NULL
      AND coalesce(d."lastAttemptAt", d."updatedAt") < p_before::timestamp
    ORDER BY d."updatedAt", d.id LIMIT 500 FOR UPDATE OF d SKIP LOCKED
  )
  UPDATE public."WebhookDelivery" d SET payload = '{}', "lastError" = NULL,
    "payloadPurgedAt" = now() AT TIME ZONE 'UTC'
  FROM eligible WHERE d.id = eligible.id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count > 0 THEN
    PERFORM public.write_audit_event(v_org, 'retired_webhook_payloads_purged', 'organization', v_org,
      NULL, jsonb_build_object('before', p_before, 'deliveries', v_count), 'user', v_actor);
  END IF;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.purge_retired_webhook_payloads(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_retired_webhook_payloads(date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.list_document_retention_review(
  p_organization_id text,
  p_actor_user_id text,
  p_offset integer,
  p_limit integer
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  IF NOT EXISTS (
    SELECT 1 FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId" = u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id = ur."roleId" AND r.slug = 'superadmin'
      AND r."isSystem" AND r."organizationId" IS NULL
    WHERE u.id = p_actor_user_id AND u."isActive" AND u."organizationId" = p_organization_id
  ) THEN RAISE EXCEPTION 'permission_denied'; END IF;

  RETURN jsonb_build_object(
    'total', (
      SELECT count(*) FROM public."Document"
      WHERE "organizationId" = p_organization_id AND "retentionUntil" <= timezone('UTC', now())
    ),
    'items', coalesce((
      SELECT jsonb_agg(to_jsonb(d) ORDER BY d."retentionUntil", d.id)
      FROM (
        SELECT id, type, "retentionUntil", ("archivedAt" IS NOT NULL) AS archived,
          ("purgeRequestedAt" IS NOT NULL) AS "purgePending",
          (type = 'OTHER' AND "storageBucket" = 'maintenance-files' AND "maintenanceRequestId" IS NOT NULL
            AND "contractId" IS NULL AND "signStatus" IS NULL
            AND ("purgeRequestedAt" IS NOT NULL OR EXISTS (
              SELECT 1 FROM public."MaintenanceRequest" m WHERE m.id = "Document"."maintenanceRequestId"
                AND m."organizationId" = p_organization_id AND m.status IN ('CLOSED','REJECTED')
            ))) AS "canPurge"
        FROM public."Document"
        WHERE "organizationId" = p_organization_id AND "retentionUntil" <= timezone('UTC', now())
        ORDER BY "retentionUntil", id
        LIMIT least(greatest(coalesce(p_limit, 25), 1), 100)
        OFFSET greatest(coalesce(p_offset, 0), 0)
      ) d
    ), '[]'::jsonb)
  );
END
$function$;

COMMIT;
