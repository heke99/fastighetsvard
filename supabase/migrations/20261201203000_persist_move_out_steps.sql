BEGIN;

CREATE TABLE public."MoveOutStep" (
  "moveOutId" text NOT NULL REFERENCES public."MoveOutCase"(id) ON DELETE RESTRICT,
  step text NOT NULL CHECK (step IN ('inspectionCompleted','keysReturned','meterReadingRecorded','settlementReviewed')),
  "recordedByUserId" text REFERENCES public."User"(id) ON DELETE SET NULL,
  "recordedAt" timestamptz NOT NULL,
  "evidenceRef" text CHECK (length("evidenceRef") BETWEEN 1 AND 200),
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  PRIMARY KEY ("moveOutId", step)
);
ALTER TABLE public."MoveOutStep" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."MoveOutStep" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public."MoveOutStep" TO service_role;
CREATE INDEX "MoveOutStep_recorded_by_idx" ON public."MoveOutStep" ("recordedByUserId");

CREATE FUNCTION public.record_current_move_out_step(
  p_move_out_id text, p_step text, p_evidence_ref text, p_expected_revision uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor text := public.current_app_user_id();
  v_organization text := public.current_app_organization_id();
  v_case public."MoveOutCase"%ROWTYPE;
  v_termination_status public."TerminationStatus";
  v_saved public."MoveOutStep"%ROWTYPE;
  v_ref text := nullif(btrim(p_evidence_ref), '');
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_actor IS NULL OR v_organization IS NULL
    OR NOT public.app_has_permission('contracts:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF p_step IS NULL OR p_step NOT IN ('inspectionCompleted','keysReturned','meterReadingRecorded','settlementReviewed')
    OR length(v_ref) > 200 OR v_ref ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'invalid_move_out_step' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_case FROM public."MoveOutCase" WHERE id = p_move_out_id AND "organizationId" = v_organization;
  IF NOT FOUND THEN RAISE EXCEPTION 'move_out_not_found' USING ERRCODE = 'P0002'; END IF;
  -- Match termination → move-out ordering in the completion command.
  SELECT status INTO STRICT v_termination_status FROM public."Termination" WHERE id = v_case."terminationId" FOR UPDATE;
  SELECT * INTO STRICT v_case FROM public."MoveOutCase" WHERE id = p_move_out_id AND "organizationId" = v_organization FOR UPDATE;
  SELECT * INTO v_saved FROM public."MoveOutStep" WHERE "moveOutId" = p_move_out_id AND step = p_step;
  IF v_saved."recordedByUserId" = v_actor AND v_saved."evidenceRef" IS NOT DISTINCT FROM v_ref THEN
    RETURN to_jsonb(v_saved);
  END IF;
  IF v_termination_status NOT IN ('CONFIRMED','INSPECTION_BOOKED') OR v_case.status NOT IN ('PENDING','IN_PROGRESS')
    OR v_saved.revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'move_out_step_changed' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public."MoveOutStep" ("moveOutId", step, "recordedByUserId", "recordedAt", "evidenceRef")
    VALUES (p_move_out_id, p_step, v_actor, clock_timestamp(), v_ref)
    ON CONFLICT ("moveOutId", step) DO UPDATE SET
      "recordedByUserId" = EXCLUDED."recordedByUserId", "recordedAt" = EXCLUDED."recordedAt",
      "evidenceRef" = EXCLUDED."evidenceRef", revision = EXCLUDED.revision
    RETURNING * INTO v_saved;
  UPDATE public."MoveOutCase" SET status = 'IN_PROGRESS' WHERE id = p_move_out_id AND status = 'PENDING';
  PERFORM public.write_audit_event(v_organization, 'move_out_step_recorded', 'move_out', p_move_out_id,
    NULL, jsonb_build_object('step', p_step, 'revision', v_saved.revision, 'evidenceRecorded', v_ref IS NOT NULL),
    'user', v_actor);
  RETURN to_jsonb(v_saved);
END;
$$;
REVOKE ALL ON FUNCTION public.record_current_move_out_step(text,text,text,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_current_move_out_step(text,text,text,uuid) TO authenticated;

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
  IF v_termination."effectiveEndDate" IS NULL OR v_termination."effectiveEndDate" > CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION 'contract_end_date_not_reached';
  END IF;
  IF p_unit_status NOT IN ('NOT_PUBLISHED','RENOVATING','BLOCKED') OR p_unit_status IS NULL THEN
    RAISE EXCEPTION 'move_out_unit_status_invalid';
  END IF;
  IF (SELECT count(*) FROM public."MoveOutStep" WHERE "moveOutId" = p_move_out_id) <> 4 THEN
    RAISE EXCEPTION 'move_out_checklist_incomplete' USING ERRCODE = 'P0001';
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
