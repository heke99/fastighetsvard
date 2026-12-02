BEGIN;

CREATE FUNCTION public.apply_sync_review_decision(
  p_organization_id text, p_item_id text, p_actor_user_id text, p_reject boolean,
  p_person_id text, p_note text, p_expected_payload jsonb, p_invoice_plan jsonb,
  p_expected_updated_at timestamp
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp
AS $$
DECLARE
  item public."SyncReviewItem"%ROWTYPE;
  target text;
  result jsonb;
  result_status public."ReviewItemStatus";
  decision_hash text;
BEGIN
  PERFORM public.assert_service_role();
  IF NOT EXISTS (
    SELECT 1 FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId"=u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id=ur."roleId" AND (r."organizationId" IS NULL OR r."organizationId"=p_organization_id)
    JOIN public."RolePermission" rp ON rp."roleId"=r.id
    WHERE u.id=p_actor_user_id AND u."organizationId"=p_organization_id AND u."isActive"
      AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL
      AND rp.permission IN ('*','integrations:*','integrations:update')
  ) THEN RAISE EXCEPTION 'sync_review_permission_denied' USING ERRCODE='42501'; END IF;

  SELECT * INTO item FROM public."SyncReviewItem" WHERE id=p_item_id AND "organizationId"=p_organization_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'sync_review_not_found' USING ERRCODE='P0002'; END IF;
  decision_hash := encode(digest(jsonb_build_array(p_actor_user_id,p_reject,p_person_id,p_note)::text,'sha256'),'hex');
  IF item.status <> 'PENDING' THEN
    IF item."decisionHash"=decision_hash THEN
      RETURN jsonb_build_object('id',item.id,'status',item.status);
    END IF;
    RAISE EXCEPTION 'sync_review_decision_conflict' USING ERRCODE='PT409';
  END IF;
  IF p_reject IS NULL OR length(p_note)>500 THEN RAISE EXCEPTION 'sync_review_invalid' USING ERRCODE='22023'; END IF;
  -- A screen's reviewed version is checked while this transaction owns the
  -- row lock. Terminal exact-decision replays have already returned above.
  IF p_expected_updated_at IS NOT NULL AND item."updatedAt" IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'sync_review_version_changed' USING ERRCODE='PT409';
  END IF;
  IF item.payload IS DISTINCT FROM p_expected_payload THEN
    RAISE EXCEPTION 'sync_review_payload_changed' USING ERRCODE='PT409';
  END IF;

  IF p_reject THEN
    result_status := 'REJECTED';
  ELSE
    result_status := 'RESOLVED';
    CASE item."entityType"
    WHEN 'customer' THEN
      IF EXISTS (SELECT 1 FROM public."Person" protected
        WHERE protected."organizationId"=p_organization_id AND protected."protectedIdentity"
          AND (protected."personalNumber"=item.payload->>'personalNumber'
            OR protected."orgNumber"=item.payload->>'orgNumber'
            OR lower(protected.email)=lower(item.payload->>'email'))) THEN
        RAISE EXCEPTION 'sync_review_customer_protected' USING ERRCODE='42501';
      END IF;
      PERFORM 1 FROM public."Person" WHERE id=p_person_id AND "organizationId"=p_organization_id
        AND NOT "protectedIdentity" AND "gdprAnonymizedAt" IS NULL FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'sync_review_person_unavailable' USING ERRCODE='22023'; END IF;
      INSERT INTO public."ExternalReference" AS ref
        ("organizationId","externalSystem","entityType","externalId","personId","lastSyncedAt")
      VALUES(p_organization_id,item."externalSystem",'customer',item."externalId",p_person_id,CURRENT_TIMESTAMP)
      ON CONFLICT ("organizationId","externalSystem","entityType","externalId") DO UPDATE
        SET "personId"=EXCLUDED."personId","lastSyncedAt"=EXCLUDED."lastSyncedAt","syncStatus"='synced'
        WHERE ref."personId" IS NULL OR ref."personId"=EXCLUDED."personId";
      IF NOT FOUND THEN RAISE EXCEPTION 'sync_review_customer_bound' USING ERRCODE='PT409'; END IF;
      UPDATE public."Person" SET phone=CASE WHEN item.payload ? 'phone' THEN item.payload->>'phone' ELSE phone END,
        address=CASE WHEN item.payload ? 'address' THEN item.payload->>'address' ELSE address END
      WHERE id=p_person_id AND (item.payload ? 'phone' OR item.payload ? 'address');
    WHEN 'contract' THEN
      IF p_person_id IS NOT NULL OR item."externalId" IS DISTINCT FROM item.payload->>'externalContractId'
        THEN RAISE EXCEPTION 'sync_review_contract_ambiguous' USING ERRCODE='22023'; END IF;
      SELECT CASE WHEN count(*)=1 THEN min(id) END INTO target FROM public."Contract"
        WHERE "organizationId"=p_organization_id AND
          ("contractNumber"=item.payload->>'contractNumber' OR "invoiceReference"=item.payload->>'contractNumber');
      IF target IS NULL THEN RAISE EXCEPTION 'sync_review_contract_ambiguous' USING ERRCODE='22023'; END IF;
      INSERT INTO public."ExternalReference" AS ref
        ("organizationId","externalSystem","entityType","externalId","contractId","lastSyncedAt")
      VALUES(p_organization_id,item."externalSystem",'contract',item."externalId",target,CURRENT_TIMESTAMP)
      ON CONFLICT ("organizationId","externalSystem","entityType","externalId") DO UPDATE
        SET "contractId"=EXCLUDED."contractId","lastSyncedAt"=EXCLUDED."lastSyncedAt","syncStatus"='synced'
        WHERE ref."contractId" IS NULL OR ref."contractId"=EXCLUDED."contractId";
      IF NOT FOUND THEN RAISE EXCEPTION 'sync_review_contract_ambiguous' USING ERRCODE='PT409'; END IF;
    WHEN 'invoice' THEN
      PERFORM 1 FROM public."ExternalReference" ref JOIN public."Person" person ON person.id=ref."personId"
        AND person."organizationId"=ref."organizationId"
      WHERE ref."organizationId"=p_organization_id AND ref."externalSystem"=item."externalSystem" AND ref."entityType"='customer'
        AND ref."externalId"=item.payload->>'externalCustomerId' AND ref."personId"=p_person_id
        AND NOT person."protectedIdentity" AND person."gdprAnonymizedAt" IS NULL FOR SHARE;
      IF NOT FOUND THEN RAISE EXCEPTION 'sync_review_customer_mapping_required' USING ERRCODE='22023'; END IF;
      IF p_invoice_plan IS NULL OR item."externalId" IS DISTINCT FROM item.payload->>'externalId' THEN
        RAISE EXCEPTION 'sync_review_invoice_unresolved' USING ERRCODE='22023';
      END IF;
      IF nullif(item.payload->>'creditsExternalInvoiceId','') IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public."ExternalReference" WHERE "organizationId"=p_organization_id AND "externalSystem"=item."externalSystem"
          AND "entityType"='invoice' AND "externalId"=item.payload->>'creditsExternalInvoiceId'
          AND "invoiceId"=p_invoice_plan->>'creditsInvoiceId' FOR SHARE
      ) THEN RAISE EXCEPTION 'sync_review_invoice_unresolved' USING ERRCODE='22023'; END IF;
      result := public.persist_external_invoice(p_organization_id,item."externalSystem",
        CASE WHEN item.payload->>'isCreditNote'='true' THEN 'credit_note' ELSE 'invoice' END,
        item."externalId",p_person_id,p_invoice_plan->>'contractId',p_invoice_plan->>'unitId',
        p_invoice_plan->>'creditsInvoiceId',(p_invoice_plan->>'status')::public."InvoiceStatus",item.payload,
        item.payload->>'sourceVersion',(item.payload->>'sourceUpdatedAt')::timestamptz AT TIME ZONE 'UTC');
      IF COALESCE(result->>'status','review')='review' THEN
        RAISE EXCEPTION 'sync_review_invoice_unresolved' USING ERRCODE='22023';
      END IF;
    WHEN 'payment' THEN
      IF item."externalId" IS DISTINCT FROM item.payload->>'externalId' THEN
        RAISE EXCEPTION 'sync_review_payment_unresolved' USING ERRCODE='22023';
      END IF;
      result := public.apply_external_payment(p_organization_id,item."externalSystem",item."externalId",
        item.payload->>'externalInvoiceId',(item.payload->>'amount')::numeric,item.payload->>'currency',
        (item.payload->>'paidAt')::timestamptz AT TIME ZONE 'UTC',item.payload->>'method',item.payload->>'reference',
        (item.payload->>'sourceUpdatedAt')::timestamptz AT TIME ZONE 'UTC');
      IF COALESCE(result->>'status','review')='review' THEN
        RAISE EXCEPTION 'sync_review_payment_unresolved' USING ERRCODE='22023';
      END IF;
    ELSE RAISE EXCEPTION 'sync_review_invalid' USING ERRCODE='22023';
    END CASE;
  END IF;
  UPDATE public."SyncReviewItem" SET status=result_status,"resolvedByUserId"=p_actor_user_id,
    "resolvedAt"=CURRENT_TIMESTAMP,"resolutionNote"=p_note,"decisionHash"=decision_hash WHERE id=item.id;
  PERFORM public.write_audit_event(p_organization_id,'sync_review_resolved','sync_review_item',item.id,
    jsonb_build_object('status','PENDING'),jsonb_build_object('status',result_status,'personId',p_person_id,'rejected',p_reject),
    'user',p_actor_user_id);
  RETURN jsonb_build_object('id',item.id,'status',result_status);
END;
$$;
REVOKE ALL ON FUNCTION public.apply_sync_review_decision(text,text,text,boolean,text,text,jsonb,jsonb,timestamp) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_sync_review_decision(text,text,text,boolean,text,text,jsonb,jsonb,timestamp) TO service_role;

-- The previous deployment can still call the payload-checked signature while
-- the newer app always submits its screen version.
CREATE OR REPLACE FUNCTION public.apply_sync_review_decision(
  p_organization_id text, p_item_id text, p_actor_user_id text, p_reject boolean,
  p_person_id text, p_note text, p_expected_payload jsonb, p_invoice_plan jsonb
) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT public.apply_sync_review_decision(p_organization_id,p_item_id,p_actor_user_id,p_reject,
    p_person_id,p_note,p_expected_payload,p_invoice_plan,NULL::timestamp)
$$;

COMMIT;
