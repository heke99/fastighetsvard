BEGIN;

ALTER TABLE public."MoveInCase"
  ADD COLUMN "scheduledAt" timestamptz,
  ADD COLUMN "meetingPlace" text,
  ADD COLUMN "nextStep" text,
  ADD CONSTRAINT "MoveInCase_plan_complete" CHECK (
    ("scheduledAt" IS NULL AND "meetingPlace" IS NULL AND "nextStep" IS NULL)
    OR ("scheduledAt" IS NOT NULL AND COALESCE(length(btrim("meetingPlace")), 0) BETWEEN 1 AND 200
      AND COALESCE(length(btrim("nextStep")), 0) BETWEEN 1 AND 500)
  );

CREATE FUNCTION public.confirm_move_in_plan(
  p_case_id text, p_expected_updated_at timestamp, p_scheduled_at timestamptz, p_meeting_place text, p_next_step text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_case public."MoveInCase"%ROWTYPE;
  v_contract public."Contract"%ROWTYPE;
  v_place text := NULLIF(btrim(p_meeting_place), '');
  v_step text := NULLIF(btrim(p_next_step), '');
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_org IS NULL OR NOT public.app_has_permission('contracts:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_case FROM public."MoveInCase" WHERE id = p_case_id AND "organizationId" = v_org;
  IF NOT FOUND THEN RAISE EXCEPTION 'move_in_not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO STRICT v_contract FROM public."Contract" WHERE id = v_case."contractId" AND "organizationId" = v_org FOR UPDATE;
  SELECT * INTO STRICT v_case FROM public."MoveInCase" WHERE id = p_case_id AND "organizationId" = v_org FOR UPDATE;
  IF v_case.status NOT IN ('PENDING','IN_PROGRESS') OR v_contract.status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'move_in_case_not_open' USING ERRCODE = 'P0001';
  END IF;
  IF v_case."scheduledAt" IS NOT NULL AND v_case."scheduledAt" = p_scheduled_at
    AND v_case."meetingPlace" = v_place AND v_case."nextStep" = v_step THEN
    RETURN jsonb_build_object('moveInId', v_case.id, 'scheduledAt', v_case."scheduledAt");
  END IF;
  IF v_case."updatedAt" IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END IF;
  IF p_scheduled_at IS NULL OR p_scheduled_at <= CURRENT_TIMESTAMP
    OR (p_scheduled_at AT TIME ZONE 'Europe/Stockholm')::date < v_contract."startDate"::date
    OR COALESCE(length(v_place), 0) NOT BETWEEN 1 AND 200 OR COALESCE(length(v_step), 0) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_move_in_plan' USING ERRCODE = '22023';
  END IF;

  UPDATE public."MoveInCase"
  SET status = 'IN_PROGRESS', "scheduledAt" = p_scheduled_at, "meetingPlace" = v_place, "nextStep" = v_step
  WHERE id = p_case_id;
  PERFORM public.write_audit_event(v_org, 'move_in_plan_confirmed', 'move_in', p_case_id,
    jsonb_build_object('scheduledAt', v_case."scheduledAt"),
    jsonb_build_object('scheduledAt', p_scheduled_at));
  RETURN jsonb_build_object('moveInId', p_case_id, 'scheduledAt', p_scheduled_at);
END;
$function$;
REVOKE ALL ON FUNCTION public.confirm_move_in_plan(text,timestamp,timestamptz,text,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.confirm_move_in_plan(text,timestamp,timestamptz,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.current_person_contract_catalog(
  p_contract_id text DEFAULT NULL,
  p_statuses public."ContractStatus"[] DEFAULT NULL,
  p_roles public."ContractPartyRole"[] DEFAULT NULL
)
RETURNS TABLE ("payload" jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'id', c."id",
    'contractNumber', c."contractNumber",
    'type', c."type",
    'status', c."status",
    'startDate', c."startDate",
    'endDate', c."endDate",
    'noticePeriodMonths', c."noticePeriodMonths",
    'rent', c."rent",
    'deposit', c."deposit",
    'invoiceReference', c."invoiceReference",
    'terminationEffectiveDate', c."terminationEffectiveDate",
    'activatedAt', c."activatedAt",
    'createdAt', c."createdAt",
    'isCurrentTenancy', c."status" = 'ACTIVE' AND
      public.rental_period_is_current(c."startDate", c."endDate", confirmed_end."endAt"),
    'moveIn', CASE WHEN p_contract_id IS NOT NULL AND c.status = 'ACTIVE' AND EXISTS (
      SELECT 1 FROM public."ContractParty" participant
      WHERE participant."contractId" = c.id AND participant."personId" = public.current_app_person_id()
        AND participant.role IN ('TENANT','CO_TENANT')
    ) THEN (
      SELECT jsonb_build_object('status', m.status, 'scheduledAt', m."scheduledAt",
        'meetingPlace', m."meetingPlace", 'nextStep', m."nextStep")
      FROM public."MoveInCase" m
      WHERE m."contractId" = c.id AND m."organizationId" = c."organizationId"
        AND m.status IN ('PENDING','IN_PROGRESS','COMPLETED')
    ) END,
    'unit', jsonb_build_object(
      'id', u."id",
      'propertyId', u."propertyId",
      'unitNumber', u."unitNumber",
      'address', u."address",
      'postalCode', u."postalCode",
      'city', u."city",
      'rooms', u."rooms",
      'livingArea', u."livingArea",
      'property', jsonb_build_object('id', p."id", 'name', p."name")
    ),
    'parties', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', cp."id",
          'personId', cp."personId",
          'role', cp."role",
          'signedAt', cp."signedAt",
          'signatureMethod', cp."signatureMethod",
          'person', jsonb_build_object(
            'firstName', person."firstName",
            'lastName', person."lastName"
          )
        )
        ORDER BY cp."createdAt", cp."id"
      )
      FROM public."ContractParty" cp
      JOIN public."Person" person ON person."id" = cp."personId"
      WHERE cp."contractId" = c."id"
    ), '[]'::jsonb),
    'documents', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', d."id",
          'title', d."title",
          'type', d."type",
          'version', d."version",
          'signStatus', d."signStatus"
        )
        ORDER BY d."createdAt" DESC, d."id"
      )
      FROM public."Document" d
      WHERE d."contractId" = c."id" AND d."archivedAt" IS NULL
    ), '[]'::jsonb),
    'terminations', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', t."id",
          'status', t."status",
          'requestedAt', t."requestedAt",
          'effectiveEndDate', t."effectiveEndDate",
          'isInternalTransfer', t."isInternalTransfer"
        )
        ORDER BY t."requestedAt" DESC, t."id"
      )
      FROM public."Termination" t
      WHERE t."contractId" = c."id" AND t."status" <> 'CANCELLED'
    ), '[]'::jsonb)
  )
  FROM public."Contract" c
  JOIN public."Unit" u ON u."id" = c."unitId"
  JOIN public."Property" p ON p."id" = u."propertyId"
    LEFT JOIN LATERAL (
      SELECT min(t."effectiveEndDate") AS "endAt"
      FROM public."Termination" t
      WHERE t."contractId" = c."id" AND t."organizationId" = c."organizationId"
        AND t."status" IN ('CONFIRMED', 'INSPECTION_BOOKED', 'COMPLETED')
    ) confirmed_end ON true
  WHERE c."organizationId" = public.current_app_organization_id()
    AND (p_contract_id IS NULL OR c."id" = p_contract_id)
    AND (p_statuses IS NULL OR c."status" = ANY(p_statuses))
    AND EXISTS (
      SELECT 1
      FROM public."ContractParty" mine
      WHERE mine."contractId" = c."id"
        AND mine."personId" = public.current_app_person_id()
        AND (p_roles IS NULL OR mine."role" = ANY(p_roles))
    )
  ORDER BY c."createdAt" DESC, c."id"
$function$;

COMMIT;
