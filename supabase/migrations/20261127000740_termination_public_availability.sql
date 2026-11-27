BEGIN;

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
SET search_path = public, extensions
AS $$
DECLARE
  v_contract public."Contract"%ROWTYPE;
  v_earliest timestamp;
  v_effective timestamp;
  v_id text := gen_random_uuid()::text;
  v_idempotency record;
  v_response jsonb;
  v_key text := COALESCE(NULLIF(p_idempotency_key,''), gen_random_uuid()::text);
  v_req_hash text := COALESCE(NULLIF(p_request_hash,''), encode(digest(convert_to(
    p_contract_id || ':' || p_person_id || ':' || p_desired_move_out_date::text || ':' || COALESCE(p_reason,''), 'UTF8'), 'sha256'), 'hex'));
BEGIN
  IF auth.role() <> 'service_role' AND public.current_app_person_id() IS DISTINCT FROM p_person_id THEN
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
    v_contract."organizationId", 'person', p_person_id, 'request_contract_termination', v_key, v_req_hash, 120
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
  UPDATE public."Unit" SET "status" = 'UPCOMING', "availableFrom" = v_effective WHERE "id" = v_contract."unitId";
  INSERT INTO public."MoveOutCase" ("organizationId", "contractId", "terminationId", "unitId")
  VALUES (v_contract."organizationId", p_contract_id, v_id, v_contract."unitId");
  PERFORM public.write_audit_event(v_contract."organizationId", 'termination_requested', 'termination', v_id,
    NULL, jsonb_build_object('contractId', p_contract_id, 'effectiveEndDate', v_effective,
      'contractRemainsActive', true, 'isInternalTransfer', p_is_internal_transfer), 'person', p_person_id, v_key);
  v_response := jsonb_build_object('terminationId', v_id, 'status', 'REQUESTED',
    'effectiveEndDate', v_effective, 'contractStatus', 'ACTIVE');
  PERFORM public.complete_idempotent_operation(v_idempotency."recordId", 201, v_response);
  RETURN v_response;
END;
$$;

CREATE OR REPLACE VIEW public.upcoming_unit_catalog
WITH (security_barrier = true) AS
SELECT
  u."id",
  b."slug" AS "brandSlug",
  u."unitNumber",
  u."type" AS "unitType",
  u."address",
  u."postalCode",
  u."city",
  u."area",
  u."rooms",
  u."livingArea",
  u."availableFrom"
FROM public."Unit" u
JOIN public."Property" p
  ON p."id" = u."propertyId"
  AND p."publiclyListed"
  AND p."status" IN ('ACTIVE', 'UNDER_RENOVATION')
JOIN public."Brand" b
  ON b."organizationId" = u."organizationId"
  AND b."isPrimary" = true
  AND b."status" = 'ACTIVE'
WHERE u."status" = 'UPCOMING'
  AND NOT EXISTS (
    SELECT 1
    FROM public."Contract" c
    JOIN public."Termination" t
      ON t."contractId" = c."id" AND t."organizationId" = c."organizationId"
    WHERE c."organizationId" = u."organizationId"
      AND c."unitId" = u."id"
      AND c."status" = 'ACTIVE'
      AND t."status" = 'REQUESTED'
  );

COMMIT;
