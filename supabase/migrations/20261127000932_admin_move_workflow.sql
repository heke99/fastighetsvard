BEGIN;

CREATE OR REPLACE FUNCTION public.complete_move_out(
  p_move_out_id text,
  p_checklist jsonb,
  p_unit_status public."UnitStatus" DEFAULT 'NOT_PUBLISHED'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $function$
DECLARE
  v_case public."MoveOutCase"%ROWTYPE;
  v_contract public."Contract"%ROWTYPE;
  v_termination public."Termination"%ROWTYPE;
  v_unit_status public."UnitStatus";
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.app_has_permission('contracts:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_case FROM public."MoveOutCase" WHERE "id" = p_move_out_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'move_out_not_found' USING ERRCODE = 'P0002'; END IF;
  IF auth.role() <> 'service_role' AND public.current_app_organization_id() IS DISTINCT FROM v_case."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO STRICT v_termination FROM public."Termination" WHERE "id" = v_case."terminationId" FOR UPDATE;
  SELECT * INTO STRICT v_contract FROM public."Contract" WHERE "id" = v_case."contractId" FOR UPDATE;
  SELECT * INTO STRICT v_case FROM public."MoveOutCase" WHERE "id" = p_move_out_id FOR UPDATE;
  IF v_case."status" = 'COMPLETED' THEN
    RETURN jsonb_build_object('moveOutId', p_move_out_id, 'status', 'COMPLETED',
      'contractStatus', 'ENDED', 'unitStatus', v_case."checklist"->>'finalUnitStatus');
  END IF;
  IF v_case.status = 'CANCELLED' OR v_termination.status NOT IN ('CONFIRMED','INSPECTION_BOOKED') THEN
    RAISE EXCEPTION 'termination_not_confirmed';
  END IF;
  IF v_contract.status NOT IN ('ACTIVE','TERMINATED') THEN RAISE EXCEPTION 'contract_not_active'; END IF;
  IF v_termination."effectiveEndDate" IS NULL OR v_termination."effectiveEndDate" > CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION 'contract_end_date_not_reached';
  END IF;
  IF p_unit_status NOT IN ('NOT_PUBLISHED','RENOVATING','BLOCKED') OR p_unit_status IS NULL THEN
    RAISE EXCEPTION 'move_out_unit_status_invalid';
  END IF;
  IF NOT (
    COALESCE((p_checklist->>'inspectionCompleted')::boolean, false)
    AND COALESCE((p_checklist->>'keysReturned')::boolean, false)
    AND COALESCE((p_checklist->>'meterReadingRecorded')::boolean, false)
    AND COALESCE((p_checklist->>'settlementReviewed')::boolean, false)
  ) THEN
    RAISE EXCEPTION 'move_out_checklist_incomplete' USING ERRCODE = 'P0001';
  END IF;
  SELECT status INTO STRICT v_unit_status FROM public."Unit" WHERE "id" = v_case."unitId" FOR UPDATE;
  IF EXISTS (
    SELECT 1 FROM public."Contract"
    WHERE "unitId" = v_case."unitId" AND id <> v_contract.id
      AND status IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED','SIGNED','ACTIVE')
  ) OR EXISTS (
    SELECT 1 FROM public."Reservation" WHERE "unitId" = v_case."unitId" AND status = 'ACTIVE'
  ) OR v_unit_status IN ('SOLD', 'ARCHIVED', 'NOT_RENTABLE', 'RENOVATING', 'BLOCKED') THEN
    -- Another workflow already manages the operational state of the unit.
    p_unit_status := v_unit_status;
  END IF;
  UPDATE public."MoveOutCase" SET "status" = 'COMPLETED', "checklist" = p_checklist || jsonb_build_object('finalUnitStatus', p_unit_status),
    "completedAt" = CURRENT_TIMESTAMP, "completedByUserId" = public.current_app_user_id() WHERE "id" = p_move_out_id;
  UPDATE public."Termination" SET "status" = 'COMPLETED', "version" = "version" + 1 WHERE "id" = v_termination."id";
  UPDATE public."Contract" SET "status" = 'ENDED', "endDate" = v_termination."effectiveEndDate",
    "terminatedAt" = CURRENT_TIMESTAMP, "version" = "version" + 1 WHERE "id" = v_contract."id";
  UPDATE public."Unit" SET "status" = p_unit_status,
    "availableFrom" = NULL WHERE "id" = v_case."unitId" AND "status" IS DISTINCT FROM p_unit_status;
  INSERT INTO public."ContractStatusEvent" ("contractId", "fromStatus", "toStatus", "comment", "changedByUserId")
  VALUES (v_contract."id", v_contract."status", 'ENDED', 'Avflyttning slutförd', public.current_app_user_id());
  PERFORM public.write_audit_event(v_case."organizationId", 'move_out_completed', 'move_out', p_move_out_id,
    NULL, jsonb_build_object('contractId', v_contract."id", 'unitStatus', p_unit_status));
  RETURN jsonb_build_object('moveOutId', p_move_out_id, 'status', 'COMPLETED', 'contractStatus', 'ENDED', 'unitStatus', p_unit_status);
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_move_in(p_move_in_id text,
  p_checklist jsonb,
  p_expected_contract_version integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_case public."MoveInCase"%ROWTYPE;
  v_contract public."Contract"%ROWTYPE;
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.app_has_permission('contracts:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_case FROM public."MoveInCase" WHERE "id" = p_move_in_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'move_in_not_found' USING ERRCODE = 'P0002'; END IF;
  IF auth.role() <> 'service_role' AND public.current_app_organization_id() IS DISTINCT FROM v_case."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_contract FROM public."Contract" WHERE "id" = v_case."contractId" FOR UPDATE;
  SELECT * INTO STRICT v_case FROM public."MoveInCase" WHERE "id" = p_move_in_id FOR UPDATE;
  IF v_case."status" = 'COMPLETED' THEN
    RETURN jsonb_build_object('moveInId', p_move_in_id, 'status', 'COMPLETED');
  END IF;
  IF v_case."status" NOT IN ('PENDING','IN_PROGRESS') THEN
    RAISE EXCEPTION 'move_in_case_not_open';
  END IF;
  IF v_contract."version" <> p_expected_contract_version THEN RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = '40001'; END IF;
  IF v_contract."status" <> 'ACTIVE' THEN RAISE EXCEPTION 'contract_not_active' USING ERRCODE = 'P0001'; END IF;
  IF NOT (
    COALESCE((p_checklist->>'identityVerified')::boolean, false)
    AND COALESCE((p_checklist->>'inspectionCompleted')::boolean, false)
    AND COALESCE((p_checklist->>'keyReceiptCompleted')::boolean, false)
    AND COALESCE((p_checklist->>'tenantInformationAccepted')::boolean, false)
  ) THEN
    RAISE EXCEPTION 'move_in_checklist_incomplete' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public."MoveInCase" SET "status" = 'COMPLETED', "checklist" = p_checklist,
    "completedAt" = CURRENT_TIMESTAMP, "completedByUserId" = public.current_app_user_id() WHERE "id" = p_move_in_id;
  PERFORM public.write_audit_event(v_case."organizationId", 'move_in_completed', 'move_in', p_move_in_id,
    NULL, jsonb_build_object('contractId', v_case."contractId"));
  RETURN jsonb_build_object('moveInId', p_move_in_id, 'status', 'COMPLETED');
END;
$$;

CREATE FUNCTION public.run_admin_move_workflow(
  p_intent text, p_entity_id text, p_version integer, p_checklist jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_termination public."Termination"%ROWTYPE;
  v_move_out public."MoveOutCase"%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated'
    OR public.current_app_user_id() IS NULL
    OR NOT public.app_has_permission('contracts:update')
  THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501'; END IF;
  CASE p_intent
    WHEN 'move_in' THEN
      RETURN public.complete_move_in(p_entity_id, p_checklist, p_version);
    WHEN 'confirm_termination' THEN
      SELECT * INTO v_termination FROM public."Termination"
      WHERE id = p_entity_id AND "organizationId" = public.current_app_organization_id()
      FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'termination_not_found'; END IF;
      IF v_termination.status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED') THEN
        RETURN jsonb_build_object('terminationId', p_entity_id, 'status', v_termination.status);
      END IF;
      RETURN public.confirm_contract_termination(p_entity_id, p_version, NULL);
    WHEN 'move_out' THEN
      SELECT * INTO v_move_out FROM public."MoveOutCase"
      WHERE id = p_entity_id AND "organizationId" = public.current_app_organization_id();
      IF NOT FOUND THEN RAISE EXCEPTION 'move_out_not_found'; END IF;
      SELECT * INTO STRICT v_termination FROM public."Termination"
      WHERE id = v_move_out."terminationId" FOR UPDATE;
      IF v_termination.status <> 'COMPLETED' AND v_termination.version IS DISTINCT FROM p_version THEN
        RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = '40001';
      END IF;
      RETURN public.complete_move_out(p_entity_id, p_checklist, 'NOT_PUBLISHED');
    ELSE RAISE EXCEPTION 'move_workflow_invalid';
  END CASE;
END
$function$;

REVOKE ALL ON FUNCTION public.run_admin_move_workflow(text,text,integer,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_admin_move_workflow(text,text,integer,jsonb) TO authenticated;

COMMIT;
