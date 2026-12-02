BEGIN;

ALTER TABLE public."Inspection" ADD COLUMN "terminationId" text REFERENCES public."Termination"(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX "Inspection_termination_type_key" ON public."Inspection" ("terminationId",type) WHERE "terminationId" IS NOT NULL;

CREATE FUNCTION public.schedule_current_move_out_inspection(
  p_termination_id text, p_type public."InspectionType", p_action text,
  p_scheduled_at timestamptz, p_expected_version integer, p_operation_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor text := public.current_app_user_id();
  v_organization text := public.current_app_organization_id();
  v_termination public."Termination"%ROWTYPE;
  v_case public."MoveOutCase"%ROWTYPE;
  v_inspection public."Inspection"%ROWTYPE;
  v_claim record;
  v_receipt jsonb;
  v_previous timestamp;
  v_scheduled timestamp(3) := p_scheduled_at AT TIME ZONE 'UTC';
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_actor IS NULL OR v_organization IS NULL
    OR NOT public.app_has_permission('contracts:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF p_type IS NULL OR p_type NOT IN ('PRE_MOVE_OUT', 'FINAL') OR p_action IS NULL
    OR p_action NOT IN ('book','reschedule','cancel') OR p_expected_version IS NULL OR p_operation_id IS NULL
    OR (p_action = 'cancel') IS DISTINCT FROM (p_scheduled_at IS NULL) THEN
    RAISE EXCEPTION 'invalid_inspection_schedule' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_termination FROM public."Termination"
    WHERE id = p_termination_id AND "organizationId" = v_organization FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'termination_not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_claim FROM public.claim_idempotent_operation(v_organization, 'user', v_actor,
    'move_out_inspection', p_operation_id::text,
    encode(extensions.digest(convert_to(jsonb_build_array(p_termination_id,p_type,p_action,v_scheduled,p_expected_version)::text,'UTF8'), 'sha256'), 'hex'),120);
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;

  IF v_termination.version IS DISTINCT FROM p_expected_version
    OR v_termination.status NOT IN ('CONFIRMED','INSPECTION_BOOKED') THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END IF;

  IF p_scheduled_at IS NOT NULL AND (NOT isfinite(p_scheduled_at) OR p_scheduled_at <= clock_timestamp()) THEN
    RAISE EXCEPTION 'inspection_time_in_past' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_case FROM public."MoveOutCase"
    WHERE "terminationId" = p_termination_id AND "organizationId" = v_organization FOR UPDATE;
  IF NOT FOUND OR v_case.status NOT IN ('PENDING','IN_PROGRESS') THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END IF;
  SELECT * INTO v_inspection FROM public."Inspection"
    WHERE "terminationId" = p_termination_id AND "organizationId" = v_organization AND type = p_type FOR UPDATE;
  v_previous := v_inspection."scheduledAt";
  IF v_inspection."completedAt" IS NOT NULL OR (p_action = 'book') IS DISTINCT FROM (v_previous IS NULL) THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public."Inspection" ("organizationId","unitId","terminationId",type,"scheduledAt")
    VALUES (v_organization,v_case."unitId",p_termination_id,p_type,v_scheduled)
    ON CONFLICT ("terminationId",type) WHERE "terminationId" IS NOT NULL DO UPDATE SET "scheduledAt" = EXCLUDED."scheduledAt"
    RETURNING * INTO v_inspection;
  UPDATE public."Termination" t SET version = t.version + 1,
    status = CASE WHEN EXISTS (SELECT 1 FROM public."Inspection" i WHERE i."terminationId" = t.id
      AND i."organizationId" = v_organization AND i."scheduledAt" IS NOT NULL AND i."completedAt" IS NULL)
      THEN 'INSPECTION_BOOKED'::public."TerminationStatus" ELSE 'CONFIRMED'::public."TerminationStatus" END
    WHERE t.id = p_termination_id RETURNING * INTO v_termination;
  PERFORM public.write_audit_event(v_organization, 'move_out_inspection_scheduled', 'termination', p_termination_id,
    jsonb_build_object('scheduledAt',v_previous),
    jsonb_build_object('inspectionId',v_inspection.id,'type',p_type,'action',p_action,'scheduledAt',v_scheduled,
      'version',v_termination.version,'changedAt',clock_timestamp()),
    'user', v_actor);
  v_receipt := jsonb_build_object('terminationId',p_termination_id,'type',p_type,'scheduledAt',v_scheduled,'version',v_termination.version);
  PERFORM public.complete_idempotent_operation(v_claim."recordId",200,v_receipt);
  RETURN v_receipt;
END;
$$;
REVOKE ALL ON FUNCTION public.schedule_current_move_out_inspection(text,public."InspectionType",text,timestamptz,integer,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.schedule_current_move_out_inspection(text,public."InspectionType",text,timestamptz,integer,uuid) TO authenticated;

-- Internal shared read model. Raw audit and operational inspection rows remain private.
CREATE FUNCTION public.move_out_inspection_summary(p_organization_id text, p_termination_id text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('type',i.type,'scheduledAt',i."scheduledAt",'completedAt',i."completedAt",
    'history', (SELECT coalesce(jsonb_agg(events.payload ORDER BY events.version DESC), '[]'::jsonb)
      FROM (
        SELECT (a."after"->>'version')::integer AS version, jsonb_build_object('action',a."after"->>'action',
          'previousAt',a."before"->>'scheduledAt','scheduledAt',a."after"->>'scheduledAt','changedAt',a."after"->>'changedAt') AS payload
        FROM public."AuditEvent" a WHERE a."organizationId"=p_organization_id AND a."entityId"=p_termination_id
          AND a."entityType"='termination' AND a.action='move_out_inspection_scheduled' AND a."after"->>'type'=i.type::text
        ORDER BY (a."after"->>'version')::integer DESC LIMIT 10
      ) events)
    ) ORDER BY i.type), '[]'::jsonb)
  FROM public."Inspection" i WHERE i."organizationId"=p_organization_id AND i."terminationId"=p_termination_id
$$;
REVOKE ALL ON FUNCTION public.move_out_inspection_summary(text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.move_out_inspection_summary(text,text) TO service_role;
CREATE INDEX "AuditEvent_move_out_inspections_idx" ON public."AuditEvent" ("organizationId","entityId","createdAt" DESC,id DESC)
  WHERE "entityType"='termination' AND action='move_out_inspection_scheduled';

CREATE FUNCTION public.admin_move_out_inspections(p_organization_id text, p_termination_ids text[])
RETURNS TABLE(id text, inspections jsonb) LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT t.id, public.move_out_inspection_summary(p_organization_id,t.id)
  FROM public."Termination" t
  WHERE t."organizationId"=p_organization_id AND t.id=ANY(p_termination_ids)
    AND cardinality(p_termination_ids) <= 100
$$;
REVOKE ALL ON FUNCTION public.admin_move_out_inspections(text,text[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_move_out_inspections(text,text[]) TO service_role;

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
          'isInternalTransfer', t."isInternalTransfer",
          'inspections', CASE WHEN p_contract_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public."ContractParty" resident
            WHERE resident."contractId"=c.id AND resident."personId"=public.current_app_person_id()
              AND resident.role IN ('TENANT','CO_TENANT')
          ) THEN public.move_out_inspection_summary(c."organizationId",t.id) END
        )
        ORDER BY t."requestedAt" DESC, t."id"
      )
      FROM public."Termination" t
      WHERE t."contractId" = c."id" AND t."organizationId" = c."organizationId" AND t."status" <> 'CANCELLED'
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
