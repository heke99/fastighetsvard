BEGIN;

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
  v_actor text := public.current_app_user_id();
  v_today date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date;
  v_reason text;
  v_decision jsonb;
  v_checklist jsonb;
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
  IF v_contract."version" IS DISTINCT FROM p_expected_contract_version THEN RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409'; END IF;
  IF v_contract."status" <> 'ACTIVE' THEN RAISE EXCEPTION 'contract_not_active' USING ERRCODE = 'P0001'; END IF;
  IF NOT (
    COALESCE((p_checklist->>'identityVerified')::boolean, false)
    AND COALESCE((p_checklist->>'inspectionCompleted')::boolean, false)
    AND COALESCE((p_checklist->>'keyReceiptCompleted')::boolean, false)
    AND COALESCE((p_checklist->>'tenantInformationAccepted')::boolean, false)
  ) THEN
    RAISE EXCEPTION 'move_in_checklist_incomplete' USING ERRCODE = 'P0001';
  END IF;
  v_checklist := p_checklist - 'earlyMoveInReason' - 'earlyMoveIn';
  IF v_contract."startDate"::date > v_today THEN
    v_reason := btrim(p_checklist->>'earlyMoveInReason');
    IF v_actor IS NULL OR jsonb_typeof(p_checklist->'earlyMoveInReason') IS DISTINCT FROM 'string'
       OR COALESCE(length(v_reason), 0) NOT BETWEEN 5 AND 500 THEN
      RAISE EXCEPTION 'documented_early_move_in_required' USING ERRCODE = '22023';
    END IF;
    v_decision := jsonb_build_object('reason', v_reason, 'decidedByUserId', v_actor,
      'decidedAt', CURRENT_TIMESTAMP, 'contractStartDate', v_contract."startDate"::date);
    v_checklist := v_checklist || jsonb_build_object('earlyMoveIn', v_decision);
  END IF;
  UPDATE public."MoveInCase" SET "status" = 'COMPLETED', "checklist" = v_checklist,
    "completedAt" = CURRENT_TIMESTAMP, "completedByUserId" = public.current_app_user_id() WHERE "id" = p_move_in_id;
  PERFORM public.write_audit_event(v_case."organizationId", 'move_in_completed', 'move_in', p_move_in_id,
    NULL, jsonb_strip_nulls(jsonb_build_object('contractId', v_case."contractId", 'earlyMoveIn', v_decision)));
  RETURN jsonb_build_object('moveInId', p_move_in_id, 'status', 'COMPLETED');
END;
$$;

COMMIT;
