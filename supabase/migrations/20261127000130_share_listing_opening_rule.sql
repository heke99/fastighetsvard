-- The public catalog decides whether a listing can accept an application.
-- Occupied units require a future move-in on or after a known future end.
-- Only a confirmed termination can replace the existing contractual end.

BEGIN;

CREATE OR REPLACE VIEW public.published_listing_catalog
WITH (security_barrier = true) AS
SELECT
  l."id",
  l."slug",
  l."title",
  l."description",
  l."category",
  l."publishedAt",
  l."applicationDeadline",
  l."moveInDate",
  COALESCE(l."rent", u."rent")::numeric(12,2) AS "rent",
  COALESCE(l."price", u."price")::numeric(14,2) AS "price",
  l."contactName",
  l."contactEmail",
  l."contactPhone",
  l."seoTitle",
  l."seoDescription",
  l."featured",
  b."slug" AS "brandSlug",
  u."id" AS "unitId",
  u."unitNumber",
  u."apartmentNumber",
  u."type" AS "unitType",
  u."address",
  u."postalCode",
  u."city",
  u."area",
  u."floorLevel",
  u."rooms",
  u."livingArea",
  u."secondaryArea",
  u."rent" AS "unitRent",
  u."price" AS "unitPrice",
  u."operatingCost",
  u."deposit",
  u."availableFrom",
  u."noticePeriodMonths",
  u."hasElevator",
  u."hasBalcony",
  u."hasPatio",
  u."hasStorage",
  u."hasParking",
  u."furnished",
  u."accessible",
  u."petsAllowed",
  u."internetIncluded",
  u."tvIncluded",
  u."heatingIncluded",
  u."waterIncluded",
  u."electricityIncluded",
  u."shortTermAllowed",
  u."seniorHousing",
  u."studentHousing",
  p."name" AS "propertyName",
  p."energyClass",
  p."yearBuilt",
  media."items" AS "media",
  viewings."items" AS "viewings",
  lower(concat_ws(' ', l."title", u."address", u."area", u."city")) AS "searchText",
  p."id" AS "propertyId"
FROM public."Listing" l
JOIN public."Brand" b
  ON b."id" = l."brandId" AND b."status" = 'ACTIVE'
JOIN public."Unit" u ON u."id" = l."unitId"
JOIN public."Property" p ON p."id" = u."propertyId"
CROSS JOIN LATERAL (
  SELECT COALESCE(l."moveInDate", u."availableFrom") AS "startAt"
) availability
CROSS JOIN LATERAL (
  SELECT
    count(*) FILTER (WHERE c."status" IN ('ACTIVE', 'TERMINATED')) AS "currentContracts",
    count(*) FILTER (
      WHERE (
        c."status" IN ('ACTIVE', 'TERMINATED')
        AND availability."startAt" > CURRENT_TIMESTAMP
        AND COALESCE(termination."endAt", c."endDate") > CURRENT_TIMESTAMP
        AND COALESCE(termination."endAt", c."endDate") <= availability."startAt"
      ) IS NOT TRUE
    ) AS "blockingContracts"
  FROM public."Contract" c
  LEFT JOIN LATERAL (
    SELECT MAX(t."effectiveEndDate") AS "endAt"
    FROM public."Termination" t
    WHERE t."contractId" = c."id"
      AND t."organizationId" = c."organizationId"
      AND t."status" IN ('CONFIRMED', 'INSPECTION_BOOKED')
  ) termination ON true
  WHERE c."unitId" = u."id"
    AND c."organizationId" = l."organizationId"
    AND c."status" IN ('SENT_FOR_SIGNING', 'PARTIALLY_SIGNED', 'SIGNED', 'ACTIVE', 'TERMINATED')
) occupancy
LEFT JOIN LATERAL (
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', um."id",
        'kind', um."kind",
        'url', um."url",
        'caption', um."caption",
        'sortOrder', um."sortOrder"
      )
      ORDER BY um."sortOrder", um."createdAt", um."id"
    ),
    '[]'::jsonb
  ) AS "items"
  FROM public."UnitMedia" um
  WHERE um."unitId" = u."id"
) media ON true
LEFT JOIN LATERAL (
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', v."id",
        'kind', v."kind",
        'startsAt', v."startsAt",
        'endsAt', v."endsAt",
        'location', v."location",
        'maxAttendees', v."maxAttendees"
      )
      ORDER BY v."startsAt", v."id"
    ),
    '[]'::jsonb
  ) AS "items"
  FROM public."Viewing" v
  WHERE v."listingId" = l."id"
    AND v."startsAt" >= CURRENT_TIMESTAMP
) viewings ON true
WHERE l."status" = 'PUBLISHED'
  AND (l."publishAt" IS NULL OR l."publishAt" <= CURRENT_TIMESTAMP)
  AND (l."applicationDeadline" IS NULL OR l."applicationDeadline" >= CURRENT_TIMESTAMP)
  AND u."status" NOT IN ('RESERVED', 'CONTRACT_SENT', 'SOLD', 'RENOVATING', 'BLOCKED', 'NOT_RENTABLE', 'ARCHIVED')
  AND occupancy."blockingContracts" = 0
  AND (u."status" <> 'RENTED' OR occupancy."currentContracts" > 0)
  AND NOT EXISTS (
    SELECT 1
    FROM public."Reservation" r
    WHERE r."unitId" = u."id"
      AND r."organizationId" = l."organizationId"
      AND r."status" = 'ACTIVE'
  );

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
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = '40001';
  END;

  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.published_listing_catalog AS catalog
    WHERE catalog."id" = v_listing."id"
  ) THEN
    RAISE EXCEPTION 'listing_not_open' USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public."Contract" c
    JOIN public."ContractParty" cp ON cp."contractId" = c."id"
    WHERE c."organizationId" = v_organization_id
      AND c."status" = 'ACTIVE'
      AND cp."personId" = p_person_id
      AND cp."role" IN ('TENANT','CO_TENANT')
  ) INTO v_internal_transfer;

  INSERT INTO public."Application" (
    "id", "organizationId", "listingId", "mainApplicantPersonId", "status",
    "isInternalTransfer", "desiredMoveInDate", "currentHousing", "currentLandlord",
    "employment", "employer", "employmentType", "monthlyIncome", "otherIncome",
    "references", "pets", "vehicles", "specialNeeds", "message", "consentGivenAt",
    "consentVersion", "consentTextHash", "submittedAt"
  ) VALUES (
    v_application_id, v_organization_id, p_listing_id, p_person_id, 'SUBMITTED',
    COALESCE((p_payload->>'isInternalTransfer')::boolean, v_internal_transfer),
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
    'submittedPayload', p_payload,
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
    'isInternalTransfer', COALESCE((p_payload->>'isInternalTransfer')::boolean, v_internal_transfer)
  );
  PERFORM public.complete_idempotent_operation(v_idempotency."recordId", 201, v_response);
  RETURN v_response;
END;
$$;

COMMIT;
