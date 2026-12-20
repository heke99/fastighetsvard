BEGIN;

CREATE OR REPLACE FUNCTION public.current_person_application_detail(p_application_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'id', a."id",
    'status', a."status",
    'title', COALESCE(s."snapshot" #>> '{listing,title}', l."title"),
    'submittedAt', a."submittedAt",
    'address', u."address",
    'city', u."city",
    'isMainApplicant', mine."role" = 'MAIN_APPLICANT',
    'coApplicantCount', (SELECT count(*) FROM public."ApplicationMember" m WHERE m."applicationId"=a.id AND m.role='CO_APPLICANT'),
    'canWithdraw', mine."role" = 'MAIN_APPLICANT' AND a."status" NOT IN ('CLOSED','WITHDRAWN','ACCEPTED','CONTRACT_SENT','CONTRACT_SIGNED')
      AND NOT EXISTS (
        SELECT 1 FROM public."Offer" o
        WHERE o."applicationId" = a."id" AND o."status" = 'SENT' AND o."expiresAt" > CURRENT_TIMESTAMP
      ),
    'supplementRequest', CASE WHEN mine."role" = 'MAIN_APPLICANT' THEN (
      SELECT e."comment" FROM public."ApplicationStatusEvent" e
      WHERE e."applicationId" = a."id" AND e."toStatus" = 'NEEDS_SUPPLEMENT'
      ORDER BY e."createdAt" DESC, e."id" DESC LIMIT 1
    ) END,
    'withdrawalReason', CASE WHEN mine."role" = 'MAIN_APPLICANT' THEN (
      SELECT CASE WHEN o.status = 'WITHDRAWN' THEN o."withdrawalReason" END
      FROM public."Offer" o WHERE o."applicationId" = a.id
        AND o."organizationId" = a."organizationId" AND o."personId" = mine."personId"
      ORDER BY o.version DESC, o.id LIMIT 1
    ) END,
    'answers', CASE WHEN mine."role" = 'MAIN_APPLICANT'
      THEN s."snapshot" -> 'submittedPayload'
      ELSE NULL END
  )
  FROM public."Application" a
  JOIN public."ApplicationMember" mine
    ON mine."applicationId" = a."id" AND mine."personId" = public.current_app_person_id()
  JOIN public."Listing" l ON l."id" = a."listingId"
  JOIN public."Unit" u ON u."id" = l."unitId"
  LEFT JOIN public."ApplicationSnapshot" s ON s."applicationId" = a."id"
  WHERE a."id" = p_application_id AND a."organizationId" = public.current_app_organization_id()
  ORDER BY CASE WHEN mine."role" = 'MAIN_APPLICANT' THEN 0 ELSE 1 END
  LIMIT 1
$function$;
REVOKE ALL ON FUNCTION public.current_person_application_detail(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_application_detail(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.current_person_application_catalog_page(
  p_statuses public."ApplicationStatus"[] DEFAULT NULL, p_offset integer DEFAULT 0, p_limit integer DEFAULT 50
)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
  WITH authorized AS (
    SELECT a.*, mine.role AS my_role, live."expiresAt" AS deadline, live.id AS offer_id
    FROM public."Application" a
    JOIN public."ApplicationMember" mine ON mine."applicationId" = a.id AND mine."personId" = public.current_app_person_id()
    -- Only the dedicated offers filter narrows history to actionable offers.
    LEFT JOIN LATERAL (
      SELECT o.id, o."expiresAt" FROM public."Offer" o
      WHERE p_statuses = ARRAY['OFFER_SENT']::public."ApplicationStatus"[]
        AND o."applicationId" = a.id AND o."organizationId" = a."organizationId"
        AND o."personId" = mine."personId" AND mine.role = 'MAIN_APPLICANT'
        AND o.status = 'SENT' AND o."respondedAt" IS NULL AND o."expiresAt" > CURRENT_TIMESTAMP
      ORDER BY o."expiresAt", o.id LIMIT 1
    ) live ON true
    WHERE (p_statuses IS DISTINCT FROM ARRAY['OFFER_SENT']::public."ApplicationStatus"[] OR live.id IS NOT NULL)
      AND a."organizationId" = public.current_app_organization_id()
      AND (p_statuses IS NULL OR a.status = ANY(p_statuses))
  ), selected AS (
    SELECT * FROM authorized ORDER BY deadline, offer_id, "createdAt" DESC, id
    OFFSET greatest(coalesce(p_offset, 0), 0) LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
  ), items AS (
    SELECT a.id, a."createdAt", a.deadline, a.offer_id, jsonb_build_object(
      'id', a.id, 'status', a.status, 'submittedAt', a."submittedAt", 'createdAt', a."createdAt", 'isInternalTransfer', a."isInternalTransfer",
      'listing', jsonb_build_object('id', l.id, 'slug', l.slug, 'title', l.title, 'unit', jsonb_build_object('address', u.address, 'city', u.city)),
      'members', jsonb_build_array(jsonb_build_object('personId', public.current_app_person_id(), 'role', a.my_role)),
      'offers', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', o.id, 'personId', o."personId", 'status', o.status, 'expiresAt', o."expiresAt", 'respondedAt', o."respondedAt",
        'offeredRent', o."offeredRent", 'offeredStartDate', o."offeredStartDate", 'offeredDeposit', o."offeredDeposit", 'offeredNoticePeriodMonths', o."offeredNoticePeriodMonths"
      ) ORDER BY o."createdAt" DESC, o.id) FROM public."Offer" o
        WHERE (a.offer_id IS NULL OR a.offer_id = o.id) AND o."applicationId" = a.id AND o."organizationId" = a."organizationId" AND o."personId" = public.current_app_person_id()), '[]'::jsonb)
    ) AS payload
    FROM selected a
    JOIN public."Listing" l ON l.id = a."listingId" AND l."organizationId" = a."organizationId"
    JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = a."organizationId"
  )
  SELECT jsonb_build_object('items', coalesce((SELECT jsonb_agg(payload ORDER BY deadline, offer_id, "createdAt" DESC, id) FROM items), '[]'::jsonb),
    'total', (SELECT count(*) FROM authorized));
$function$;
REVOKE ALL ON FUNCTION public.current_person_application_catalog_page(public."ApplicationStatus"[],integer,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_application_catalog_page(public."ApplicationStatus"[],integer,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.current_person_application_catalog(
  p_statuses public."ApplicationStatus"[] DEFAULT NULL,
  p_limit integer DEFAULT 100
)
RETURNS TABLE ("payload" jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT item.payload
  FROM jsonb_array_elements(
    public.current_person_application_catalog_page(p_statuses, 0, LEAST(GREATEST(p_limit,1),200))->'items'
  ) WITH ORDINALITY AS item(payload, ordinal)
  ORDER BY item.ordinal
$function$;
REVOKE ALL ON FUNCTION public.current_person_application_catalog(public."ApplicationStatus"[],integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_application_catalog(public."ApplicationStatus"[],integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.current_person_application_prefill()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT jsonb_build_object('submittedAt', a."submittedAt", 'answers', jsonb_build_object(
    'currentHousing', s.snapshot #>> '{submittedPayload,currentHousing}',
    'currentLandlord', s.snapshot #>> '{submittedPayload,currentLandlord}',
    'employment', s.snapshot #>> '{submittedPayload,employment}',
    'employer', s.snapshot #>> '{submittedPayload,employer}',
    'employmentType', s.snapshot #>> '{submittedPayload,employmentType}',
    'monthlyIncome', s.snapshot #>> '{submittedPayload,monthlyIncome}',
    'otherIncome', s.snapshot #>> '{submittedPayload,otherIncome}',
    'pets', s.snapshot #>> '{submittedPayload,pets}',
    'vehicles', s.snapshot #>> '{submittedPayload,vehicles}'
  ))
  FROM public."Application" a
  JOIN public."ApplicationMember" mine ON mine."applicationId" = a.id
    AND mine."personId" = public.current_app_person_id() AND mine.role = 'MAIN_APPLICANT'
  JOIN public."ApplicationSnapshot" s ON s."applicationId" = a.id
  JOIN public."Listing" l ON l.id = a."listingId" AND l."organizationId" = a."organizationId"
  WHERE l.category = 'RENTAL' AND EXISTS (
    SELECT 1 FROM unnest(ARRAY['currentHousing','currentLandlord','employment','employer',
      'employmentType','monthlyIncome','otherIncome','pets','vehicles']) AS fields(key)
    WHERE (s.snapshot -> 'submittedPayload' ->> fields.key) ~ '[^[:space:]]'
  ) AND a."organizationId" = public.current_app_organization_id() AND a."submittedAt" IS NOT NULL
  ORDER BY a."submittedAt" DESC, a.id LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public.current_person_application_prefill() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_application_prefill() TO authenticated;

CREATE OR REPLACE FUNCTION public.current_person_contract_catalog(
  p_contract_id text DEFAULT NULL,
  p_statuses public."ContractStatus"[] DEFAULT NULL,
  p_roles public."ContractPartyRole"[] DEFAULT NULL
)
RETURNS TABLE ("payload" jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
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
          'requiredSignature', cp."requiredSignature",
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
REVOKE ALL ON FUNCTION public.current_person_contract_catalog(text,public."ContractStatus"[],public."ContractPartyRole"[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_contract_catalog(text,public."ContractStatus"[],public."ContractPartyRole"[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.current_person_inbox_context(p_entity_type text, p_entity_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE v_person text := public.current_app_person_id(); v_org text := public.current_app_organization_id(); v_result jsonb;
BEGIN
  IF v_person IS NULL OR v_org IS NULL THEN RETURN NULL; END IF;
  IF p_entity_type = 'maintenance_request' THEN
    SELECT jsonb_build_object('label', 'Öppna felanmälan #' || r."requestNumber", 'href', '/mina-sidor/felanmalan/' || r.id) INTO v_result
      FROM public."MaintenanceRequest" r WHERE r.id = p_entity_id AND r."personId" = v_person AND r."organizationId" = v_org;
  ELSIF p_entity_type = 'contract' THEN
    SELECT jsonb_build_object('label', 'Öppna avtal ' || c."contractNumber", 'href', '/mina-sidor/avtal/' || c.id) INTO v_result
      FROM public."Contract" c WHERE c.id = p_entity_id AND c."organizationId" = v_org
        AND EXISTS (SELECT 1 FROM public."ContractParty" cp WHERE cp."contractId" = c.id AND cp."personId" = v_person);
  ELSIF p_entity_type = 'application' THEN
    SELECT jsonb_build_object('label', 'Öppna din ansökan', 'href', '/mina-sidor/ansokningar/' || a.id) INTO v_result
      FROM public."Application" a WHERE a.id = p_entity_id AND a."organizationId" = v_org
        AND EXISTS (SELECT 1 FROM public."ApplicationMember" am WHERE am."applicationId" = a.id AND am."personId" = v_person);
  ELSIF p_entity_type = 'viewing' THEN
    SELECT jsonb_build_object('label', 'Öppna din visning', 'href', '/mina-sidor/visningar?bokning=' || a.id || '#visning-' || a.id) INTO v_result
      FROM public."Viewing" v JOIN public."ViewingAttendee" a ON a."viewingId" = v.id
      WHERE v.id = p_entity_id AND v."organizationId" = v_org AND a."personId" = v_person
        AND a.status IN ('BOOKED','WAITLISTED') AND v."startsAt" > CURRENT_TIMESTAMP LIMIT 1;
  ELSIF p_entity_type = 'property' THEN
    SELECT jsonb_build_object('label', 'Öppna information om ditt boende', 'href', '/mina-sidor/boende#boende-' || u.id) INTO v_result
      FROM public."Contract" c JOIN public."Unit" u ON u.id = c."unitId" AND u."organizationId" = v_org
      WHERE u."propertyId" = p_entity_id AND c."organizationId" = v_org AND c.status = 'ACTIVE'
        AND public.rental_period_is_current(c."startDate", c."endDate", (
          SELECT min(t."effectiveEndDate") FROM public."Termination" t
          WHERE t."contractId" = c.id AND t."organizationId" = v_org
            AND t.status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED')
        ))
        AND EXISTS (SELECT 1 FROM public."ContractParty" cp WHERE cp."contractId" = c.id AND cp."personId" = v_person AND cp.role IN ('TENANT','CO_TENANT'))
      ORDER BY c."createdAt" DESC, c.id LIMIT 1;
  END IF;
  RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.current_person_inbox_context(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_inbox_context(text,text) TO authenticated;

COMMIT;
