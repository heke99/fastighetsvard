BEGIN;

CREATE FUNCTION public.rental_application_is_pending(p_status public."ApplicationStatus")
RETURNS boolean
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT p_status NOT IN ('CLOSED', 'WITHDRAWN', 'DECLINED', 'NOT_QUALIFIED', 'CONTRACT_SIGNED')
$function$;

REVOKE ALL ON FUNCTION public.rental_application_is_pending(public."ApplicationStatus")
FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.rental_application_blocking_id(
  p_organization_id text,
  p_unit_id text,
  p_listing_id text,
  p_person_id text,
  p_excluded_application_id text DEFAULT NULL
)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT a.id
  FROM public."Listing" AS l
  JOIN public."Application" AS a ON a."listingId" = l.id AND a."organizationId" = l."organizationId"
  WHERE l."organizationId" = p_organization_id
    AND l."unitId" = p_unit_id
    AND a."mainApplicantPersonId" = p_person_id
    AND a.id IS DISTINCT FROM p_excluded_application_id
    AND (
      public.rental_application_is_pending(a.status)
      OR (a."listingId" = p_listing_id AND a.status IN ('NOT_QUALIFIED', 'CONTRACT_SIGNED'))
    )
  ORDER BY (a."listingId" = p_listing_id) DESC, a."createdAt" DESC, a.id
  LIMIT 1
$function$;

REVOKE ALL ON FUNCTION public.rental_application_blocking_id(text, text, text, text, text)
FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.current_person_active_application_id(p_listing_id text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT public.rental_application_blocking_id(
    target."organizationId", target."unitId", target.id, public.current_app_person_id()
  )
  FROM public."Listing" AS target
  WHERE target.id = p_listing_id AND target."organizationId" = public.current_app_organization_id()
$function$;

REVOKE ALL ON FUNCTION public.current_person_active_application_id(text)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_person_active_application_id(text) TO authenticated;

-- Keep the existing RPC usable while the web application rolls out.
CREATE OR REPLACE FUNCTION public.current_person_has_active_application(p_listing_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT public.current_person_active_application_id(p_listing_id) IS NOT NULL
$function$;

CREATE OR REPLACE FUNCTION public.current_person_active_application_count()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT count(*)::integer
  FROM public."Application" AS a
  WHERE a."organizationId" = public.current_app_organization_id()
    AND public.rental_application_is_pending(a.status)
    AND EXISTS (
      SELECT 1
      FROM public."ApplicationMember" AS am
      WHERE am."applicationId" = a.id AND am."personId" = public.current_app_person_id()
    )
$function$;

CREATE FUNCTION public.guard_rental_application_reentry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_unit_id text;
BEGIN
  IF NEW."mainApplicantPersonId" IS NULL
    OR NOT public.rental_application_is_pending(NEW.status)
    OR public.rental_application_is_pending(OLD.status) THEN
    RETURN NEW;
  END IF;

  SELECT l."unitId" INTO STRICT v_unit_id
  FROM public."Listing" AS l
  WHERE l.id = NEW."listingId" AND l."organizationId" = NEW."organizationId";

  -- Serialize reopening with submissions and other reopens for this person and unit.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('rental_application', NEW."organizationId", v_unit_id, NEW."mainApplicantPersonId")::text, 0));
  IF public.rental_application_blocking_id(
    NEW."organizationId", v_unit_id, NEW."listingId", NEW."mainApplicantPersonId", NEW.id
  ) IS NOT NULL THEN
    RAISE EXCEPTION 'application_reopen_conflict' USING ERRCODE = 'PT409';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_rental_application_reentry()
FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER application_guard_reentry
BEFORE UPDATE OF status ON public."Application"
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.guard_rental_application_reentry();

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
  IF public.rental_application_blocking_id(
    v_organization_id, v_listing."unitId", p_listing_id, p_person_id
  ) IS NOT NULL THEN
    RAISE EXCEPTION 'active_application_exists' USING ERRCODE = '23505';
  END IF;

  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF p_payload->>'consentVersion' IS DISTINCT FROM 'privacy-notice-ack-v1'
      OR coalesce(p_payload->>'consentTextHash','') !~ '^[0-9a-f]{64}$'
    THEN RAISE EXCEPTION 'application_payload_invalid' USING ERRCODE = '22023'; END IF;

    -- The commercial form sends the company and intended use in the message.
    -- The locked listing category determines which validation applies.
    IF v_listing.category = 'COMMERCIAL'
      AND p_payload->>'employment' IS NULL
      AND p_payload->>'monthlyIncome' IS NULL
    THEN
      IF jsonb_typeof(p_payload->'message') IS DISTINCT FROM 'string'
        OR char_length(btrim(p_payload->>'message')) NOT BETWEEN 10 AND 4000
      THEN RAISE EXCEPTION 'application_payload_invalid' USING ERRCODE = '22023'; END IF;
    ELSIF nullif(btrim(p_payload->>'employment'), '') IS NULL
      OR jsonb_typeof(p_payload->'monthlyIncome') IS DISTINCT FROM 'number'
      OR (p_payload->>'monthlyIncome')::numeric < 0
      OR (p_payload->>'monthlyIncome')::numeric > 100000000
    THEN
      RAISE EXCEPTION 'application_payload_invalid' USING ERRCODE = '22023';
    END IF;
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

COMMIT;
