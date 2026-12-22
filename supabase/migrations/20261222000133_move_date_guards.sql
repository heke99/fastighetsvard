BEGIN;

CREATE OR REPLACE FUNCTION public.confirm_move_in_plan(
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
  IF (p_scheduled_at AT TIME ZONE 'Europe/Stockholm')::date > LEAST(v_contract."endDate"::date,
    (SELECT min("effectiveEndDate"::date) FROM public."Termination" WHERE "contractId"=v_contract.id
      AND status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED'))) THEN
    RAISE EXCEPTION 'move_in_after_end' USING ERRCODE='22023';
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
  IF v_today > LEAST(v_contract."endDate"::date,
    (SELECT min("effectiveEndDate"::date) FROM public."Termination" WHERE "contractId"=v_contract.id
      AND status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED'))) THEN
    RAISE EXCEPTION 'move_in_after_end' USING ERRCODE='22023';
  END IF;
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

CREATE OR REPLACE FUNCTION public.guard_termination_period()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  fixed_end date;
BEGIN
  IF NEW.status IN ('REQUESTED', 'CONFIRMED', 'INSPECTION_BOOKED', 'COMPLETED') THEN
    SELECT "endDate"::date INTO STRICT fixed_end FROM public."Contract"
      WHERE id=NEW."contractId" AND "organizationId"=NEW."organizationId" FOR UPDATE;
    IF NEW."effectiveEndDate"::date > fixed_end THEN
      RAISE EXCEPTION 'termination_after_fixed_end' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF NEW.status IN ('CONFIRMED','INSPECTION_BOOKED') AND EXISTS (
    SELECT 1 FROM public."MoveInCase" WHERE "contractId"=NEW."contractId" AND status IN ('PENDING','IN_PROGRESS')
      AND ("scheduledAt" AT TIME ZONE 'Europe/Stockholm')::date > NEW."effectiveEndDate"::date
  ) THEN RAISE EXCEPTION 'move_in_after_end' USING ERRCODE='22023'; END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.schedule_current_move_out_inspection(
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
  IF v_scheduled IS NOT NULL AND EXISTS (
    SELECT 1 FROM public."Inspection" WHERE "terminationId"=p_termination_id AND "completedAt" IS NULL AND
      ((p_type='PRE_MOVE_OUT' AND type='FINAL' AND "scheduledAt"<=v_scheduled)
       OR (p_type='FINAL' AND type='PRE_MOVE_OUT' AND "scheduledAt">=v_scheduled))
  ) THEN RAISE EXCEPTION 'inspection_order_invalid' USING ERRCODE='22023'; END IF;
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
  v_pause_ids text[];
  v_listing_id text;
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
  PERFORM pg_advisory_xact_lock(hashtextextended('rental_offer_unit:' || v_case."unitId", 0));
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
  IF v_contract."endDate"::date < v_termination."effectiveEndDate"::date THEN
    RAISE EXCEPTION 'termination_after_fixed_end' USING ERRCODE = '22023';
  END IF;
  IF v_termination."effectiveEndDate" IS NULL OR
     v_termination."effectiveEndDate"::date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date THEN
    RAISE EXCEPTION 'contract_end_date_not_reached';
  END IF;
  IF p_unit_status NOT IN ('NOT_PUBLISHED','RENOVATING','BLOCKED') OR p_unit_status IS NULL THEN
    RAISE EXCEPTION 'move_out_unit_status_invalid';
  END IF;
  IF (SELECT count(*) FROM public."MoveOutStep" WHERE "moveOutId" = p_move_out_id) <> 4 THEN
    RAISE EXCEPTION 'move_out_checklist_incomplete' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public."Inspection" WHERE "terminationId"=v_termination.id
      AND "scheduledAt" IS NOT NULL AND "completedAt" IS NULL) THEN
    RAISE EXCEPTION 'inspection_still_booked' USING ERRCODE='22023';
  END IF;
  -- Keep the original completion projection, deriving it only from saved evidence.
  SELECT jsonb_object_agg(step, true) INTO p_checklist FROM public."MoveOutStep" WHERE "moveOutId" = p_move_out_id;
  -- Publication takes the listing lock before the unit lock. Use the same
  -- order so an in-flight review cannot invert the lock order with move-out.
  SELECT array_agg(older.id) INTO v_pause_ids
  FROM (
    SELECT l.id FROM public."Listing" l
    WHERE l."organizationId" = v_case."organizationId" AND l."unitId" = v_case."unitId"
      AND l.status = 'PUBLISHED' AND l.category IN ('RENTAL', 'COMMERCIAL')
      AND (l."publishAt" IS NULL OR l."publishAt" <= CURRENT_TIMESTAMP)
      AND (l."moveInDate" IS NULL OR l."moveInDate"::date <= v_termination."effectiveEndDate"::date)
      AND NOT EXISTS (
        SELECT 1 FROM public."Reservation" r
        JOIN public."Contract" c ON c.id = r."contractId" AND c."organizationId" = r."organizationId"
        WHERE r."organizationId" = v_case."organizationId" AND r."unitId" = v_case."unitId"
          AND c.id <> v_contract.id AND c."startDate" > v_termination."effectiveEndDate"
          AND (r.status = 'ACTIVE' OR (r.status = 'CONVERTED' AND c.status = 'ACTIVE'))
          AND (r."listingId" = l.id OR EXISTS (
            SELECT 1 FROM public."ReservationRoundListing" rl
            WHERE rl."reservationId" = r.id AND rl."listingId" = l.id
          ))
      )
    ORDER BY l.id FOR UPDATE
  ) older;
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
  FOR v_listing_id IN
    UPDATE public."Listing" SET status = 'PAUSED' WHERE id = ANY(v_pause_ids) RETURNING id
  LOOP
    UPDATE public."ListingPublication" SET "unpublishedAt" = CURRENT_TIMESTAMP
    WHERE "listingId" = v_listing_id AND "unpublishedAt" IS NULL AND "publishedAt" <= CURRENT_TIMESTAMP;
    PERFORM public.write_audit_event(v_case."organizationId", 'listing_paused_after_move_out', 'listing', v_listing_id,
      jsonb_build_object('status', 'PUBLISHED'),
      jsonb_build_object('status', 'PAUSED', 'moveOutId', p_move_out_id));
    PERFORM public.enqueue_outbox_event(v_case."organizationId", 'listing.status_changed', 'listing', v_listing_id,
      NULL, jsonb_build_object('listingId', v_listing_id, 'fromStatus', 'PUBLISHED', 'toStatus', 'PAUSED',
        'reason', 'move_out_completed'), 'move-out.listing:' || p_move_out_id || ':' || v_listing_id);
  END LOOP;
  INSERT INTO public."ContractStatusEvent" ("contractId", "fromStatus", "toStatus", "comment", "changedByUserId")
  VALUES (v_contract."id", v_contract."status", 'ENDED', 'Avflyttning slutförd', public.current_app_user_id());
  PERFORM public.write_audit_event(v_case."organizationId", 'move_out_completed', 'move_out', p_move_out_id,
    NULL, jsonb_build_object('contractId', v_contract."id", 'unitStatus', p_unit_status));
  RETURN jsonb_build_object('moveOutId', p_move_out_id, 'status', 'COMPLETED', 'contractStatus', 'ENDED', 'unitStatus', p_unit_status);
END;
$function$;

COMMIT;
