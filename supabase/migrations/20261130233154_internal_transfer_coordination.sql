BEGIN;

-- FAD-196: an accepted transfer offer creates a waiting case, never a notice.
-- Staff explicitly own and confirm the coordination after canonical activation.
CREATE TABLE public."InternalTransferCase" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "organizationId" text NOT NULL REFERENCES public."Organization"("id") ON DELETE RESTRICT,
  "personId" text NOT NULL REFERENCES public."Person"("id") ON DELETE RESTRICT,
  "offerId" text NOT NULL UNIQUE REFERENCES public."Offer"("id") ON DELETE RESTRICT,
  "newContractId" text NOT NULL UNIQUE REFERENCES public."Contract"("id") ON DELETE RESTRICT,
  "oldContractId" text REFERENCES public."Contract"("id") ON DELETE RESTRICT,
  "responsibleUserId" text REFERENCES public."User"("id") ON DELETE RESTRICT,
  "approvedEndDate" timestamp(3),
  "terminationId" text UNIQUE REFERENCES public."Termination"("id") ON DELETE RESTRICT,
  "status" text NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','COORDINATING','CONFIRMED','CANCELLED')),
  "version" integer NOT NULL DEFAULT 1,
  "reason" text,
  "confirmedAt" timestamp(3),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InternalTransferCase_distinct_contracts" CHECK ("oldContractId" IS DISTINCT FROM "newContractId"),
  CONSTRAINT "InternalTransferCase_confirmed_complete" CHECK (
    "status" <> 'CONFIRMED' OR ("oldContractId" IS NOT NULL AND "responsibleUserId" IS NOT NULL
      AND "approvedEndDate" IS NOT NULL AND "terminationId" IS NOT NULL AND "confirmedAt" IS NOT NULL)
  )
);
CREATE INDEX "InternalTransferCase_org_status_created_idx"
  ON public."InternalTransferCase" ("organizationId", "status", "createdAt" DESC, "id");
CREATE INDEX "InternalTransferCase_person_idx" ON public."InternalTransferCase" ("personId");
CREATE INDEX "InternalTransferCase_old_contract_idx" ON public."InternalTransferCase" ("oldContractId");
CREATE INDEX "InternalTransferCase_handler_idx" ON public."InternalTransferCase" ("responsibleUserId");
ALTER TABLE public."InternalTransferCase" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."InternalTransferCase" FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public."InternalTransferCase" TO service_role;
CREATE TRIGGER "InternalTransferCase_set_updated_at"
  BEFORE UPDATE ON public."InternalTransferCase"
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE FUNCTION public.queue_internal_transfer(p_offer_id text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_offer public."Offer"%ROWTYPE;
  v_new public."Contract"%ROWTYPE;
  v_case_id text;
  v_source text := CASE WHEN pg_trigger_depth() > 0 THEN 'offer_acceptance' ELSE 'accepted_offer_recovery' END;
BEGIN
  SELECT * INTO v_offer FROM public."Offer" WHERE id = p_offer_id;
  IF NOT FOUND OR NOT v_offer."isInternalTransfer" OR v_offer.status <> 'ACCEPTED'
    OR v_offer."contractId" IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO v_new FROM public."Contract" WHERE id = v_offer."contractId"
    AND "organizationId" = v_offer."organizationId";
  IF NOT FOUND THEN RAISE EXCEPTION 'transfer_contract_mismatch' USING ERRCODE = '23514'; END IF;
  IF v_new.status NOT IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED','SIGNED','ACTIVE')
    OR v_new."replacesContractId" IS NOT NULL THEN RETURN NULL; END IF;

  -- The old lease is always selected by staff, including on upgrade. Merely
  -- having a current lease is not consent to give that particular lease notice.
  INSERT INTO public."InternalTransferCase" ("organizationId","personId","offerId","newContractId")
  VALUES (v_offer."organizationId",v_offer."personId",v_offer.id,v_new.id)
  ON CONFLICT ("offerId") DO NOTHING RETURNING id INTO v_case_id;
  IF v_case_id IS NOT NULL THEN
    PERFORM public.write_audit_event(v_offer."organizationId", 'internal_transfer_opened', 'internal_transfer', v_case_id,
      NULL, jsonb_build_object('status','PENDING','offerId',v_offer.id,'oldContractId',NULL,
        'newContractId',v_new.id,'oldContractUnchanged',true,'source',v_source),
      CASE WHEN v_source = 'offer_acceptance' THEN 'person' ELSE 'system' END,
      CASE WHEN v_source = 'offer_acceptance' THEN v_offer."personId" ELSE 'internal_transfer_recovery' END);
  ELSE
    SELECT id INTO v_case_id FROM public."InternalTransferCase" WHERE "offerId" = v_offer.id;
  END IF;
  RETURN v_case_id;
END
$function$;
REVOKE ALL ON FUNCTION public.queue_internal_transfer(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_internal_transfer(text) TO service_role;

CREATE FUNCTION public.queue_accepted_internal_transfer()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  PERFORM public.queue_internal_transfer(NEW.id);
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public.queue_accepted_internal_transfer() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_accepted_internal_transfer() TO service_role;
CREATE TRIGGER "Offer_queue_internal_transfer"
  AFTER INSERT OR UPDATE ON public."Offer"
  FOR EACH ROW WHEN (NEW.status = 'ACCEPTED' AND NEW."isInternalTransfer" AND NEW."contractId" IS NOT NULL)
  EXECUTE FUNCTION public.queue_accepted_internal_transfer();

-- Recover existing accepted offers with no completed contract link. This only
-- adds pending work; it neither changes leases nor rewrites historical audit.
SELECT public.queue_internal_transfer(o.id)
FROM public."Offer" o
JOIN public."Contract" c ON c.id = o."contractId" AND c."organizationId" = o."organizationId"
WHERE o.status = 'ACCEPTED' AND o."isInternalTransfer"
  AND c.status IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED','SIGNED','ACTIVE')
  AND c."replacesContractId" IS NULL
  AND NOT EXISTS (SELECT 1 FROM public."Termination" t WHERE t."newContractId" = c.id
    AND t.status <> 'CANCELLED');

CREATE FUNCTION public.run_admin_internal_transfer(
  p_case_id text, p_intent text, p_expected_version integer,
  p_old_contract_id text DEFAULT NULL, p_approved_end_date timestamp DEFAULT NULL,
  p_reason text DEFAULT NULL, p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_case public."InternalTransferCase"%ROWTYPE;
  v_old public."Contract"%ROWTYPE;
  v_new public."Contract"%ROWTYPE;
  v_actor text := public.current_app_user_id();
  v_idempotency record;
  v_notice jsonb;
  v_response jsonb;
  v_earliest timestamp;
  v_hash text := encode(digest(convert_to(jsonb_build_object('caseId',p_case_id,'intent',p_intent,
    'version',p_expected_version,'oldContractId',p_old_contract_id,'approvedEndDate',p_approved_end_date,
    'reason',nullif(btrim(p_reason),''))::text,'UTF8'),'sha256'),'hex');
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_actor IS NULL
    OR NOT public.app_has_permission('contracts:update') OR NOT EXISTS (SELECT 1 FROM public."User" u
      JOIN public."UserRole" ur ON ur."userId" = u.id AND ur."propertyId" IS NULL
      JOIN public."Role" r ON r.id = ur."roleId" AND r.slug NOT IN ('tenant','contractor')
        AND (r."organizationId" IS NULL OR r."organizationId" = u."organizationId")
      WHERE u.id = public.current_app_user_id() AND u."authUserId" = auth.uid()
        AND u."isActive" AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL
        AND u."organizationId" = public.current_app_organization_id()) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF p_intent NOT IN ('claim','plan','confirm','cancel') OR p_intent IS NULL THEN
    RAISE EXCEPTION 'transfer_intent_invalid' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_case FROM public."InternalTransferCase"
    WHERE id = p_case_id AND "organizationId" = public.current_app_organization_id() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'transfer_case_not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_idempotency FROM public.claim_idempotent_operation(v_case."organizationId",'user',v_actor,
    'run_admin_internal_transfer',p_idempotency_key,v_hash,120);
  IF v_idempotency."isReplay" THEN RETURN v_idempotency."responseBody"; END IF;

  IF v_case.status = 'CONFIRMED' AND p_intent = 'confirm'
    AND v_case."oldContractId" = p_old_contract_id AND v_case."approvedEndDate" = p_approved_end_date
    AND v_case."responsibleUserId" = v_actor THEN
    v_response := jsonb_build_object('caseId',v_case.id,'status','CONFIRMED','version',v_case.version,
      'oldContractId',v_case."oldContractId",'newContractId',v_case."newContractId",
      'approvedEndDate',v_case."approvedEndDate",'terminationId',v_case."terminationId",'responsibleUserId',v_actor);
    PERFORM public.complete_idempotent_operation(v_idempotency."recordId",200,v_response);
    RETURN v_response;
  END IF;
  IF v_case.status <> 'PENDING' THEN RAISE EXCEPTION 'transfer_case_not_pending' USING ERRCODE = '55000'; END IF;
  IF v_case.version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END IF;

  IF p_intent = 'claim' THEN
    IF v_case."responsibleUserId" IS DISTINCT FROM v_actor THEN
      UPDATE public."InternalTransferCase" SET "responsibleUserId" = v_actor, version = version + 1 WHERE id = v_case.id;
      PERFORM public.write_audit_event(v_case."organizationId",'internal_transfer_assigned','internal_transfer',v_case.id,
        jsonb_build_object('responsibleUserId',v_case."responsibleUserId"),jsonb_build_object('responsibleUserId',v_actor),
        'user',v_actor,p_idempotency_key);
    END IF;
  ELSIF p_intent = 'cancel' THEN
    IF nullif(btrim(p_reason),'') IS NULL OR length(p_reason) > 1000 THEN
      RAISE EXCEPTION 'transfer_reason_required' USING ERRCODE = '22023';
    END IF;
    IF v_case."responsibleUserId" IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'transfer_responsible_required' USING ERRCODE = '42501';
    END IF;
    UPDATE public."InternalTransferCase" SET status = 'CANCELLED', reason = btrim(p_reason), version = version + 1 WHERE id = v_case.id;
    PERFORM public.write_audit_event(v_case."organizationId",'internal_transfer_cancelled','internal_transfer',v_case.id,
      jsonb_build_object('status','PENDING'),jsonb_build_object('status','CANCELLED','reason',btrim(p_reason)),
      'user',v_actor,p_idempotency_key);
  ELSE
    IF v_case."responsibleUserId" IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'transfer_responsible_required' USING ERRCODE = '42501';
    END IF;
    IF p_old_contract_id IS NULL OR p_old_contract_id = v_case."newContractId"
      OR p_approved_end_date IS NULL OR NOT isfinite(p_approved_end_date)
      OR p_approved_end_date <> date_trunc('day',p_approved_end_date) THEN
      RAISE EXCEPTION 'transfer_plan_invalid' USING ERRCODE = '22023';
    END IF;
    -- Every coordinator uses this lock order. No lease change occurs before
    -- both current rows and their tenant relationship have been validated.
    PERFORM 1 FROM public."Contract" WHERE id IN (p_old_contract_id,v_case."newContractId") ORDER BY id FOR UPDATE;
    SELECT * INTO v_old FROM public."Contract" WHERE id = p_old_contract_id AND "organizationId" = v_case."organizationId";
    IF NOT FOUND OR v_old.status <> 'ACTIVE' THEN
      RAISE EXCEPTION 'old_contract_not_active' USING ERRCODE = '55000';
    END IF;
    SELECT * INTO v_new FROM public."Contract" WHERE id = v_case."newContractId" AND "organizationId" = v_case."organizationId";
    IF NOT FOUND OR (p_intent = 'confirm' AND v_new.status <> 'ACTIVE')
      OR v_new.status NOT IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED','SIGNED','ACTIVE') THEN
      RAISE EXCEPTION 'new_contract_not_active' USING ERRCODE = '55000';
    END IF;
    IF v_old."unitId" = v_new."unitId" OR v_new."replacesContractId" IS NOT NULL THEN
      RAISE EXCEPTION 'transfer_contract_conflict' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public."ContractParty" WHERE "contractId" = v_old.id
      AND "personId" = v_case."personId" AND role IN ('TENANT','CO_TENANT'))
      OR NOT EXISTS (SELECT 1 FROM public."ContractParty" WHERE "contractId" = v_new.id
      AND "personId" = v_case."personId" AND role IN ('TENANT','CO_TENANT')) THEN
      RAISE EXCEPTION 'person_not_party_to_both_contracts' USING ERRCODE = '42501';
    END IF;
    IF NOT public.rental_period_is_current(v_old."startDate",v_old."endDate",(
        SELECT min(t."effectiveEndDate") FROM public."Termination" t
        WHERE t."contractId" = v_old.id AND t."organizationId" = v_case."organizationId"
          AND t.status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED')))
      OR (v_new."endDate" IS NOT NULL AND v_new."endDate"::date < greatest(v_new."startDate"::date,
        (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date))
      OR EXISTS (SELECT 1 FROM public."Termination" t WHERE t."contractId" = v_new.id
        AND t."organizationId" = v_case."organizationId" AND t.status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED')
        AND t."effectiveEndDate"::date < greatest(v_new."startDate"::date,
          (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date)) THEN
      RAISE EXCEPTION 'transfer_contract_period_invalid' USING ERRCODE = '22023';
    END IF;
    v_earliest := (date_trunc('month',CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')
      + make_interval(months => v_old."noticePeriodMonths" + 1) - INTERVAL '1 day')::timestamp;
    IF p_approved_end_date < v_earliest OR p_approved_end_date < v_old."startDate"
      OR p_approved_end_date::date < v_new."startDate"::date - 1
      OR (v_old."endDate" IS NOT NULL AND p_approved_end_date > v_old."endDate") THEN
      RAISE EXCEPTION 'transfer_end_date_invalid' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public."Termination" WHERE "contractId" = v_old.id
      AND status IN ('REQUESTED','CONFIRMED','INSPECTION_BOOKED')) THEN
      RAISE EXCEPTION 'termination_already_open' USING ERRCODE = '23505';
    END IF;
    IF p_intent = 'plan' THEN
      IF v_case."oldContractId" IS DISTINCT FROM v_old.id OR v_case."approvedEndDate" IS DISTINCT FROM p_approved_end_date THEN
        UPDATE public."InternalTransferCase" SET "oldContractId" = v_old.id,
          "approvedEndDate" = p_approved_end_date, version = version + 1 WHERE id = v_case.id;
        PERFORM public.write_audit_event(v_case."organizationId",'internal_transfer_planned','internal_transfer',v_case.id,
          jsonb_build_object('oldContractId',v_case."oldContractId",'approvedEndDate',v_case."approvedEndDate"),
          jsonb_build_object('oldContractId',v_old.id,'newContractId',v_new.id,'approvedEndDate',p_approved_end_date,
            'responsibleUserId',v_actor,'oldContractUnchanged',true),'user',v_actor,p_idempotency_key);
      END IF;
    ELSE
    IF v_case."oldContractId" IS DISTINCT FROM p_old_contract_id OR v_case."approvedEndDate" IS DISTINCT FROM p_approved_end_date THEN
      RAISE EXCEPTION 'transfer_plan_changed' USING ERRCODE = 'PT409';
    END IF;
    -- COORDINATING is transaction-local. The canonical notice RPC permits staff
    -- on-behalf-of-person only for this exact locked case, actor and approved date.
    UPDATE public."InternalTransferCase" SET status = 'COORDINATING', "oldContractId" = v_old.id,
      "approvedEndDate" = p_approved_end_date WHERE id = v_case.id;
    v_notice := public.request_contract_termination(v_old.id,v_case."personId",p_approved_end_date,
      'Intern omflyttning',true,v_new.id,'internal-transfer:' || v_case.id,v_hash);
    IF v_notice->>'status' IS DISTINCT FROM 'REQUESTED'
      OR (v_notice->>'effectiveEndDate')::timestamp IS DISTINCT FROM p_approved_end_date THEN
      RAISE EXCEPTION 'transfer_notice_receipt_invalid' USING ERRCODE = '55000';
    END IF;
    PERFORM public.confirm_contract_termination(v_notice->>'terminationId',1,'Bekräftad intern omflyttning');
    UPDATE public."Contract" SET "replacesContractId" = v_old.id, version = version + 1 WHERE id = v_new.id;
    UPDATE public."InternalTransferCase" SET status = 'CONFIRMED', "terminationId" = v_notice->>'terminationId',
      "confirmedAt" = CURRENT_TIMESTAMP, version = version + 1 WHERE id = v_case.id;
    PERFORM public.write_audit_event(v_case."organizationId",'internal_transfer_confirmed','internal_transfer',v_case.id,
      jsonb_build_object('status','PENDING','oldContractId',v_case."oldContractId",'newContractId',v_new.id),
      jsonb_build_object('status','CONFIRMED','oldContractId',v_old.id,'newContractId',v_new.id,
        'approvedEndDate',p_approved_end_date,'terminationId',v_notice->>'terminationId',
        'responsibleUserId',v_actor,'oldContractStatus','ACTIVE','newContractStatus','ACTIVE'),
      'user',v_actor,p_idempotency_key);
    END IF;
  END IF;
  SELECT * INTO STRICT v_case FROM public."InternalTransferCase" WHERE id = p_case_id;
  v_response := jsonb_build_object('caseId',v_case.id,'status',v_case.status,'version',v_case.version,
    'oldContractId',v_case."oldContractId",'newContractId',v_case."newContractId",'approvedEndDate',v_case."approvedEndDate",
    'terminationId',v_case."terminationId",'responsibleUserId',v_case."responsibleUserId");
  PERFORM public.complete_idempotent_operation(v_idempotency."recordId",200,v_response);
  RETURN v_response;
END
$function$;
REVOKE ALL ON FUNCTION public.run_admin_internal_transfer(text,text,integer,text,timestamp,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_admin_internal_transfer(text,text,integer,text,timestamp,text,text) TO authenticated, service_role;

CREATE FUNCTION public.current_admin_internal_transfers(p_offset integer DEFAULT 0,p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_items jsonb;
  v_total bigint;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_org IS NULL OR NOT public.app_has_permission('contracts:read') OR NOT EXISTS (SELECT 1 FROM public."User" u
      JOIN public."UserRole" ur ON ur."userId" = u.id AND ur."propertyId" IS NULL
      JOIN public."Role" r ON r.id = ur."roleId" AND r.slug NOT IN ('tenant','contractor')
        AND (r."organizationId" IS NULL OR r."organizationId" = u."organizationId")
      WHERE u.id = public.current_app_user_id() AND u."authUserId" = auth.uid()
        AND u."isActive" AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL
        AND u."organizationId" = public.current_app_organization_id()) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT count(*) INTO v_total FROM public."InternalTransferCase" WHERE "organizationId" = v_org;
  SELECT coalesce(jsonb_agg(row_data ORDER BY pending DESC,created_at DESC,id),'[]'::jsonb) INTO v_items
  FROM (
    SELECT x.id,x.status = 'PENDING' AS pending,x."createdAt" AS created_at,
      jsonb_build_object('id',x.id,'status',x.status,'version',x.version,'createdAt',x."createdAt",
        'oldContractId',x."oldContractId",'approvedEndDate',x."approvedEndDate",'terminationId',x."terminationId",
        'responsibleUserId',x."responsibleUserId",'responsibleName',CASE WHEN handler_person."protectedIdentity" THEN 'Skyddad handläggare'
          ELSE nullif(concat_ws(' ',handler_person."firstName",handler_person."lastName"),'') END,
        'newContract',jsonb_build_object('id',n.id,'contractNumber',n."contractNumber",'status',n.status,
          'startDate',n."startDate",'address',nu.address),
        'oldContract',CASE WHEN old.id IS NOT NULL THEN jsonb_build_object('id',old.id,'contractNumber',old."contractNumber",
          'status',old.status,'startDate',old."startDate",'address',ou.address) END,
        'oldContractOptions',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'contractNumber',c."contractNumber",
          'address',u.address,'noticePeriodMonths',c."noticePeriodMonths",'earliestEndDate',
          (date_trunc('month',CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')
            + make_interval(months => c."noticePeriodMonths" + 1) - interval '1 day')::date) ORDER BY c."contractNumber",c.id)
          FROM public."Contract" c JOIN public."Unit" u ON u.id = c."unitId" AND u."organizationId" = v_org
          WHERE c."organizationId" = v_org AND c.status = 'ACTIVE' AND c.id <> n.id AND c."unitId" <> n."unitId"
            AND EXISTS (SELECT 1 FROM public."ContractParty" cp WHERE cp."contractId" = c.id AND cp."personId" = x."personId"
              AND cp.role IN ('TENANT','CO_TENANT'))
            AND public.rental_period_is_current(c."startDate",c."endDate",(
              SELECT min(t."effectiveEndDate") FROM public."Termination" t
              WHERE t."contractId" = c.id AND t."organizationId" = v_org
                AND t.status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED')))
            AND NOT EXISTS (SELECT 1 FROM public."Termination" t WHERE t."contractId" = c.id
              AND t.status IN ('REQUESTED','CONFIRMED','INSPECTION_BOOKED'))),'[]'::jsonb)) AS row_data
    FROM public."InternalTransferCase" x
    JOIN public."Contract" n ON n.id = x."newContractId" AND n."organizationId" = v_org
    JOIN public."Unit" nu ON nu.id = n."unitId" AND nu."organizationId" = v_org
    LEFT JOIN public."Contract" old ON old.id = x."oldContractId" AND old."organizationId" = v_org
    LEFT JOIN public."Unit" ou ON ou.id = old."unitId" AND ou."organizationId" = v_org
    LEFT JOIN public."User" handler ON handler.id = x."responsibleUserId" AND handler."organizationId" = v_org
    LEFT JOIN public."Person" handler_person ON handler_person.id = handler."personId" AND handler_person."organizationId" = v_org
    WHERE x."organizationId" = v_org
    ORDER BY (x.status = 'PENDING') DESC,x."createdAt" DESC,x.id
    OFFSET greatest(coalesce(p_offset,0),0) LIMIT least(greatest(coalesce(p_limit,50),1),100)
  ) case_rows;
  RETURN jsonb_build_object('items',v_items,'total',v_total);
END
$function$;
REVOKE ALL ON FUNCTION public.current_admin_internal_transfers(integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_admin_internal_transfers(integer,integer) TO authenticated, service_role;


CREATE OR REPLACE FUNCTION public.request_contract_termination(
  p_contract_id text,
  p_person_id text,
  p_desired_move_out_date timestamp,
  p_reason text DEFAULT NULL,
  p_is_internal_transfer boolean DEFAULT false,
  p_new_contract_id text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_request_hash text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp
AS $$
DECLARE
  v_contract public."Contract"%ROWTYPE;
  v_staff_transfer boolean := false;
  v_actor_type text := 'person';
  v_actor_id text := p_person_id;
  v_earliest timestamp;
  v_effective timestamp;
  v_id text := gen_random_uuid()::text;
  v_idempotency record;
  v_response jsonb;
  v_key text := COALESCE(NULLIF(p_idempotency_key,''), gen_random_uuid()::text);
  v_req_hash text := COALESCE(NULLIF(p_request_hash,''), encode(digest(convert_to(
    p_contract_id || ':' || p_person_id || ':' || p_desired_move_out_date::text || ':' || COALESCE(p_reason,''), 'UTF8'), 'sha256'), 'hex'));
BEGIN
  IF coalesce(p_is_internal_transfer,false) OR p_new_contract_id IS NOT NULL THEN
    -- Only the coordinator can create this temporary state; table DML is not
    -- granted to authenticated. No client can independently give transfer notice.
    SELECT EXISTS (SELECT 1 FROM public."InternalTransferCase" x
      WHERE x.status = 'COORDINATING' AND x."oldContractId" = p_contract_id
        AND x."newContractId" = p_new_contract_id AND x."personId" = p_person_id
        AND x."approvedEndDate" = p_desired_move_out_date
        AND x."responsibleUserId" = public.current_app_user_id()
        AND x."organizationId" = public.current_app_organization_id()
        AND p_is_internal_transfer AND auth.role() = 'authenticated'
        AND public.app_has_permission('contracts:update') AND EXISTS (SELECT 1 FROM public."User" u
      JOIN public."UserRole" ur ON ur."userId" = u.id AND ur."propertyId" IS NULL
      JOIN public."Role" r ON r.id = ur."roleId" AND r.slug NOT IN ('tenant','contractor')
        AND (r."organizationId" IS NULL OR r."organizationId" = u."organizationId")
      WHERE u.id = public.current_app_user_id() AND u."authUserId" = auth.uid()
        AND u."isActive" AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL
        AND u."organizationId" = public.current_app_organization_id())) INTO v_staff_transfer;
    IF NOT v_staff_transfer THEN
      RAISE EXCEPTION 'internal_transfer_coordination_required' USING ERRCODE = '55000';
    END IF;
    v_actor_type := 'user';
    v_actor_id := public.current_app_user_id();
  END IF;
  IF auth.role() <> 'service_role' AND public.current_app_person_id() IS DISTINCT FROM p_person_id
    AND NOT v_staff_transfer THEN
    RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_contract FROM public."Contract" WHERE "id" = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'contract_not_found' USING ERRCODE = 'P0002'; END IF;
  IF auth.role() <> 'service_role' AND public.current_app_organization_id() IS DISTINCT FROM v_contract."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."ContractParty" WHERE "contractId" = p_contract_id
                 AND "personId" = p_person_id AND "role" IN ('TENANT','CO_TENANT')) THEN
    RAISE EXCEPTION 'not_contract_party' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_idempotency FROM public.claim_idempotent_operation(
    v_contract."organizationId", v_actor_type, v_actor_id, 'request_contract_termination', v_key, v_req_hash, 120
  );
  IF v_idempotency."isReplay" THEN RETURN v_idempotency."responseBody"; END IF;

  IF v_contract."status" <> 'ACTIVE' THEN RAISE EXCEPTION 'contract_not_active' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM public."Termination" WHERE "contractId" = p_contract_id
             AND "status" IN ('REQUESTED','CONFIRMED','INSPECTION_BOOKED')) THEN
    RAISE EXCEPTION 'termination_already_open' USING ERRCODE = '23505';
  END IF;
  v_earliest := (date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm') + make_interval(months => v_contract."noticePeriodMonths" + 1) - INTERVAL '1 day')::timestamp;
  v_effective := GREATEST(p_desired_move_out_date, v_earliest);
  INSERT INTO public."Termination" (
    "id", "organizationId", "contractId", "requestedByPersonId", "desiredMoveOutDate",
    "earliestEndDate", "effectiveEndDate", "status", "reason", "isInternalTransfer", "newContractId"
  ) VALUES (
    v_id, v_contract."organizationId", p_contract_id, p_person_id, p_desired_move_out_date,
    v_earliest, v_effective, 'REQUESTED', p_reason, p_is_internal_transfer, p_new_contract_id
  );
  UPDATE public."Contract"
  SET "terminationEffectiveDate" = v_effective, "version" = "version" + 1
  WHERE "id" = p_contract_id;
  -- Operational holds remain authoritative independently of a termination.
  UPDATE public."Unit" SET "status" = 'UPCOMING', "availableFrom" = v_effective
  WHERE "id" = v_contract."unitId" AND "organizationId" = v_contract."organizationId"
    AND "status" IN ('RENTED','UPCOMING');
  INSERT INTO public."MoveOutCase" ("organizationId", "contractId", "terminationId", "unitId")
  VALUES (v_contract."organizationId", p_contract_id, v_id, v_contract."unitId");
  PERFORM public.write_audit_event(v_contract."organizationId", 'termination_requested', 'termination', v_id,
    NULL, jsonb_build_object('contractId', p_contract_id, 'effectiveEndDate', v_effective,
      'contractRemainsActive', true, 'isInternalTransfer', p_is_internal_transfer,
      'newContractId', p_new_contract_id), v_actor_type, v_actor_id, v_key);
  v_response := jsonb_build_object('terminationId', v_id, 'status', 'REQUESTED',
    'effectiveEndDate', v_effective, 'contractStatus', 'ACTIVE');
  PERFORM public.complete_idempotent_operation(v_idempotency."recordId", 201, v_response);
  RETURN v_response;
END;
$$;


CREATE OR REPLACE FUNCTION public.submit_rental_application(
  p_listing_id text,
  p_person_id text,
  p_payload jsonb,
  p_idempotency_key text,
  p_request_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp
AS $$
DECLARE
  v_listing public."Listing"%ROWTYPE;
  v_application_id text := gen_random_uuid()::text;
  v_organization_id text;
  v_snapshot jsonb;
  v_snapshot_hash text;
  v_internal_transfer boolean;
  v_idempotency record;
  v_response jsonb;
  v_member jsonb;
BEGIN
  IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'application_payload_invalid' USING ERRCODE = '22023';
  END IF;
  IF auth.role() <> 'service_role' AND public.current_app_person_id() IS DISTINCT FROM p_person_id THEN
    RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_listing
  FROM public."Listing"
  WHERE "id" = p_listing_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'listing_not_found' USING ERRCODE = 'P0002'; END IF;
  v_organization_id := v_listing."organizationId";

  IF public.current_app_organization_id() IS DISTINCT FROM v_organization_id AND auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_idempotency
  FROM public.claim_idempotent_operation(
    v_organization_id, 'person', p_person_id, 'submit_rental_application',
    p_idempotency_key, p_request_hash, 120
  );
  IF v_idempotency."isReplay" THEN RETURN v_idempotency."responseBody"; END IF;

  IF v_listing."applicationDeadline" IS NOT NULL AND v_listing."applicationDeadline" < CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION 'application_deadline_passed' USING ERRCODE = 'P0001';
  END IF;

  -- Coordinate with tenancy commands that write the unit. Fail with a
  -- recoverable conflict if a command already holds its lock.
  BEGIN
    PERFORM 1 FROM public."Unit"
    WHERE "id" = v_listing."unitId" AND "organizationId" = v_organization_id
    FOR SHARE NOWAIT;
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END;

  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.published_listing_catalog AS catalog
    WHERE catalog."id" = v_listing."id"
  ) THEN
    RAISE EXCEPTION 'listing_not_open' USING ERRCODE = 'P0001';
  END IF;

  -- Serialize submissions by person and object across different listing rows.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('rental_application', v_organization_id, v_listing."unitId", p_person_id)::text, 0));
  IF EXISTS (
    SELECT 1
    FROM public."Application" a
    JOIN public."Listing" l ON l."id" = a."listingId" AND l."organizationId" = a."organizationId"
    WHERE a."organizationId" = v_organization_id AND a."mainApplicantPersonId" = p_person_id
      AND l."unitId" = v_listing."unitId" AND a."status" NOT IN ('CLOSED', 'WITHDRAWN', 'DECLINED')
  ) THEN
    RAISE EXCEPTION 'active_application_exists' USING ERRCODE = '23505';
  END IF;

  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
      OR nullif(btrim(p_payload->>'employment'), '') IS NULL
      OR jsonb_typeof(p_payload->'monthlyIncome') IS DISTINCT FROM 'number'
      OR (p_payload->>'monthlyIncome')::numeric < 0
      OR (p_payload->>'monthlyIncome')::numeric > 100000000
      OR p_payload->>'consentVersion' IS DISTINCT FROM 'privacy-notice-ack-v1'
      OR coalesce(p_payload->>'consentTextHash','') !~ '^[0-9a-f]{64}$'
    THEN RAISE EXCEPTION 'application_payload_invalid' USING ERRCODE = '22023'; END IF;
  END IF;
  IF auth.role() IS DISTINCT FROM 'service_role'
     AND COALESCE(p_payload->'coApplicants', '[]'::jsonb) <> '[]'::jsonb THEN
    RAISE EXCEPTION 'co_applicants_not_supported' USING ERRCODE = '22023';
  END IF;

  -- FAD-237: one effective boolean is used everywhere. An explicit false is
  -- authoritative; only an absent field uses the current-tenancy fallback.
  IF p_payload ? 'isInternalTransfer' THEN
    IF jsonb_typeof(p_payload->'isInternalTransfer') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'application_transfer_flag_invalid' USING ERRCODE = '22023';
    END IF;
    v_internal_transfer := (p_payload->>'isInternalTransfer')::boolean;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public."Contract" c
      JOIN public."ContractParty" cp ON cp."contractId" = c.id
      WHERE c."organizationId" = v_organization_id AND c.status = 'ACTIVE'
        AND cp."personId" = p_person_id AND cp.role IN ('TENANT','CO_TENANT')
        AND public.rental_period_is_current(c."startDate",c."endDate",(
          SELECT min(t."effectiveEndDate") FROM public."Termination" t
          WHERE t."contractId" = c.id AND t."organizationId" = c."organizationId"
            AND t.status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED')))
    ) INTO v_internal_transfer;
  END IF;

  INSERT INTO public."Application" (
    "id", "organizationId", "listingId", "mainApplicantPersonId", "status",
    "isInternalTransfer", "desiredMoveInDate", "currentHousing", "currentLandlord",
    "employment", "employer", "employmentType", "monthlyIncome", "otherIncome",
    "references", "pets", "vehicles", "specialNeeds", "message", "consentGivenAt",
    "consentVersion", "consentTextHash", "submittedAt"
  ) VALUES (
    v_application_id, v_organization_id, p_listing_id, p_person_id, 'SUBMITTED',
    v_internal_transfer,
    NULLIF(p_payload->>'desiredMoveInDate','')::timestamp,
    NULLIF(p_payload->>'currentHousing',''), NULLIF(p_payload->>'currentLandlord',''),
    NULLIF(p_payload->>'employment',''), NULLIF(p_payload->>'employer',''),
    NULLIF(p_payload->>'employmentType',''), NULLIF(p_payload->>'monthlyIncome','')::numeric,
    NULLIF(p_payload->>'otherIncome',''), NULLIF(p_payload->>'references',''),
    NULLIF(p_payload->>'pets',''), NULLIF(p_payload->>'vehicles',''),
    NULLIF(p_payload->>'specialNeeds',''), NULLIF(p_payload->>'message',''), CURRENT_TIMESTAMP,
    COALESCE(NULLIF(p_payload->>'consentVersion',''), 'privacy-v1'),
    NULLIF(p_payload->>'consentTextHash',''), CURRENT_TIMESTAMP
  );

  INSERT INTO public."ApplicationMember" ("applicationId", "personId", "role")
  VALUES (v_application_id, p_person_id, 'MAIN_APPLICANT');

  FOR v_member IN SELECT value FROM jsonb_array_elements(COALESCE(p_payload->'coApplicants', '[]'::jsonb))
  LOOP
    IF NULLIF(v_member->>'personId','') IS NOT NULL THEN
      INSERT INTO public."ApplicationMember" ("applicationId", "personId", "role")
      SELECT v_application_id, p."id", 'CO_APPLICANT'
      FROM public."Person" p
      WHERE p."id" = v_member->>'personId' AND p."organizationId" = v_organization_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'co_applicant_not_found' USING ERRCODE = 'P0002'; END IF;
      INSERT INTO public."PersonRole" ("personId", "role")
      VALUES (v_member->>'personId', 'CO_APPLICANT') ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;

  INSERT INTO public."PersonRole" ("personId", "role")
  VALUES (p_person_id, 'APPLICANT') ON CONFLICT DO NOTHING;

  INSERT INTO public."ApplicationStatusEvent" ("applicationId", "toStatus", "comment")
  VALUES (v_application_id, 'SUBMITTED', 'Ansökan inskickad atomiskt');

  v_snapshot := jsonb_build_object(
    'applicationId', v_application_id,
    'listing', jsonb_build_object(
      'id', v_listing."id", 'title', v_listing."title", 'version', v_listing."updatedAt",
      'requirementProfile', v_listing."requirementProfile"
    ),
    'mainApplicantPersonId', p_person_id,
    'isInternalTransfer', v_internal_transfer,
    'submittedPayload', p_payload || jsonb_build_object('isInternalTransfer',v_internal_transfer),
    'submittedAt', CURRENT_TIMESTAMP
  );
  v_snapshot_hash := encode(digest(convert_to(v_snapshot::text, 'UTF8'), 'sha256'), 'hex');

  INSERT INTO public."ApplicationSnapshot" (
    "organizationId", "applicationId", "snapshot", "snapshotHash"
  ) VALUES (v_organization_id, v_application_id, v_snapshot, v_snapshot_hash);

  INSERT INTO public."Notification" (
    "organizationId", "personId", "eventType", "title", "body"
  ) VALUES (
    v_organization_id, p_person_id, 'application_received', 'Ansökan mottagen',
    'Vi har tagit emot din ansökan för ' || v_listing."title" || '.'
  );

  PERFORM public.enqueue_outbox_event(
    v_organization_id, 'application.submitted', 'application', v_application_id,
    p_person_id, jsonb_build_object('applicationId', v_application_id, 'listingId', p_listing_id),
    'application.submitted:' || v_application_id
  );
  PERFORM public.write_audit_event(
    v_organization_id, 'application_submitted', 'application', v_application_id,
    NULL, jsonb_build_object('listingId', p_listing_id, 'personId', p_person_id,
      'snapshotHash', v_snapshot_hash, 'internalTransfer', v_internal_transfer),
    'person', p_person_id, p_idempotency_key
  );

  v_response := jsonb_build_object(
    'applicationId', v_application_id,
    'listingId', p_listing_id,
    'status', 'SUBMITTED',
    'snapshotHash', v_snapshot_hash,
    'isInternalTransfer', v_internal_transfer
  );
  PERFORM public.complete_idempotent_operation(v_idempotency."recordId", 201, v_response);
  RETURN v_response;
END;
$$;


-- The former untracked service entry point must not bypass the owned case.
CREATE OR REPLACE FUNCTION public.complete_internal_transfer(
  p_old_contract_id text,p_new_contract_id text,p_person_id text,p_effective_end_date timestamp
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  RAISE EXCEPTION 'internal_transfer_coordination_required' USING ERRCODE = '55000';
END
$function$;
REVOKE ALL ON FUNCTION public.complete_internal_transfer(text,text,text,timestamp) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_internal_transfer(text,text,text,timestamp) TO service_role;

COMMIT;
