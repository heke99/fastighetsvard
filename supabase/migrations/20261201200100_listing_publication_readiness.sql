BEGIN;

SET LOCAL search_path = public, pg_catalog;

-- Internal read model used by the catalog, preflight and write command.
CREATE VIEW public.listing_publication_readiness WITH (security_barrier = true) AS
SELECT l.id,
       l."updatedAt",
       ARRAY_REMOVE(ARRAY[
         CASE WHEN NULLIF(btrim(l.title), '') IS NULL OR NULLIF(btrim(l.description), '') IS NULL
              THEN 'listing_not_publishable' END,
         CASE WHEN b.status IS DISTINCT FROM 'ACTIVE' THEN 'listing_brand_inactive' END,
         CASE WHEN l.category NOT IN ('RENTAL', 'COMMERCIAL')
                OR u.type NOT IN ('APARTMENT','STUDENT','SHORT_TERM','COMMERCIAL','OFFICE','RETAIL','WAREHOUSE')
              THEN 'listing_category_not_public' END,
         CASE WHEN COALESCE(l.rent, u.rent) IS NULL OR COALESCE(l.rent, u.rent) <= 0
                OR COALESCE(l.rent, u.rent) = 'NaN'::numeric THEN 'listing_rent_required' END,
         CASE WHEN l."applicationDeadline" <= CURRENT_TIMESTAMP THEN 'application_deadline_passed' END,
         CASE WHEN l."applicationDeadline" <= l."publishAt" AND l."publishAt" > CURRENT_TIMESTAMP
              THEN 'listing_deadline_before_publication' END,
         CASE WHEN u.status IN ('RESERVED','CONTRACT_SENT','SOLD','RENOVATING','BLOCKED','NOT_RENTABLE','ARCHIVED')
                OR (u.status = 'RENTED' AND occupancy."currentContracts" = 0)
              THEN 'listing_unit_unavailable' END,
         CASE WHEN occupancy."blockingContracts" > 0 THEN 'unit_has_binding_contract' END,
         CASE WHEN EXISTS (
           SELECT 1 FROM public."Reservation" r
           WHERE r."unitId" = u.id AND r."organizationId" = l."organizationId" AND r.status = 'ACTIVE'
         ) THEN 'unit_already_reserved' END
       ], NULL) AS blockers,
       CASE WHEN l."publishAt" > CURRENT_TIMESTAMP THEN l."publishAt" END AS "visibleFrom"
FROM public."Listing" l
JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = l."organizationId"
JOIN public."Property" p ON p.id = u."propertyId" AND p."organizationId" = l."organizationId"
LEFT JOIN public."Brand" b ON b.id = l."brandId" AND b."organizationId" = l."organizationId"
     CROSS JOIN LATERAL ( SELECT COALESCE(l."moveInDate", u."availableFrom") AS "startAt") availability
     CROSS JOIN LATERAL ( SELECT count(*) FILTER (WHERE c.status = ANY (ARRAY['ACTIVE'::"ContractStatus", 'TERMINATED'::"ContractStatus"])) AS "currentContracts",
            count(*) FILTER (WHERE ((c.status = ANY (ARRAY['ACTIVE'::"ContractStatus", 'TERMINATED'::"ContractStatus"])) AND availability."startAt" > CURRENT_TIMESTAMP AND COALESCE(termination."endAt", c."endDate") > CURRENT_TIMESTAMP AND COALESCE(termination."endAt", c."endDate") <= availability."startAt") IS NOT TRUE) AS "blockingContracts"
           FROM "Contract" c
             LEFT JOIN LATERAL ( SELECT max(t."effectiveEndDate") AS "endAt"
                   FROM "Termination" t
                  WHERE t."contractId" = c.id AND t."organizationId" = c."organizationId" AND (t.status = ANY (ARRAY['CONFIRMED'::"TerminationStatus", 'INSPECTION_BOOKED'::"TerminationStatus"]))) termination ON true
          WHERE c."unitId" = u.id AND c."organizationId" = l."organizationId" AND (c.status = ANY (ARRAY['SENT_FOR_SIGNING'::"ContractStatus", 'PARTIALLY_SIGNED'::"ContractStatus", 'SIGNED'::"ContractStatus", 'ACTIVE'::"ContractStatus", 'TERMINATED'::"ContractStatus"]))) occupancy;
REVOKE ALL ON public.listing_publication_readiness FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE VIEW public.published_listing_catalog WITH (security_barrier = true) AS
SELECT l.id,
    l.slug,
    l.title,
    l.description,
    l.category,
    l."publishedAt",
    l."applicationDeadline",
    l."moveInDate",
    COALESCE(l.rent, u.rent) AS rent,
    COALESCE(l.price, u.price) AS price,
    l."contactName",
    l."contactEmail",
    l."contactPhone",
    l."seoTitle",
    l."seoDescription",
    l.featured,
    b.slug AS "brandSlug",
    u.id AS "unitId",
    u."unitNumber",
    u."apartmentNumber",
    u.type AS "unitType",
    u.address,
    u."postalCode",
    u.city,
    u.area,
    u."floorLevel",
    u.rooms,
    u."livingArea",
    u."secondaryArea",
    u.rent AS "unitRent",
    u.price AS "unitPrice",
    u."operatingCost",
    u.deposit,
    u."availableFrom",
    u."noticePeriodMonths",
    u."hasElevator",
    u."hasBalcony",
    u."hasPatio",
    u."hasStorage",
    false AS "hasParking",
    u.furnished,
    u.accessible,
    u."petsAllowed",
    u."internetIncluded",
    u."tvIncluded",
    u."heatingIncluded",
    u."waterIncluded",
    u."electricityIncluded",
    u."shortTermAllowed",
    u."seniorHousing",
    u."studentHousing",
    p.name AS "propertyName",
    p."energyClass",
    p."yearBuilt",
    media.items AS media,
    viewings.items AS viewings,
    lower(concat_ws(' '::text, l.title, u.address, u.area, u.city)) AS "searchText",
    p.id AS "propertyId"
   FROM "Listing" l
     JOIN "Brand" b ON b.id = l."brandId" AND b.status = 'ACTIVE'::"BrandStatus"
     JOIN "Unit" u ON u.id = l."unitId"
     JOIN "Property" p ON p.id = u."propertyId"
     JOIN public.listing_publication_readiness readiness ON readiness.id = l.id
     LEFT JOIN LATERAL ( SELECT COALESCE(jsonb_agg(jsonb_build_object('id', um.id, 'kind', um.kind, 'url', um.url, 'caption', um.caption, 'sortOrder', um."sortOrder") ORDER BY um."sortOrder", um."createdAt", um.id), '[]'::jsonb) AS items
           FROM "UnitMedia" um
          WHERE um."unitId" = u.id) media ON true
     LEFT JOIN LATERAL ( SELECT COALESCE(jsonb_agg(jsonb_build_object('id', v.id, 'kind', v.kind, 'startsAt', v."startsAt", 'endsAt', v."endsAt", 'location', v.location, 'maxAttendees', v."maxAttendees") ORDER BY v."startsAt", v.id), '[]'::jsonb) AS items
           FROM "Viewing" v
          WHERE v."listingId" = l.id AND v."startsAt" >= CURRENT_TIMESTAMP) viewings ON true
  WHERE l.status = 'PUBLISHED'
    AND cardinality(readiness.blockers) = 0
    AND readiness."visibleFrom" IS NULL;

CREATE FUNCTION public.current_listing_publication_readiness(p_listing_id text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'updatedAt', readiness."updatedAt",
    'blockers', readiness.blockers,
    'visibleFrom', readiness."visibleFrom",
    'visible', l.status = 'PUBLISHED' AND cardinality(readiness.blockers) = 0 AND readiness."visibleFrom" IS NULL
  )
  FROM public.listing_publication_readiness readiness
  JOIN public."Listing" l ON l.id = readiness.id
  JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = l."organizationId"
  WHERE l.id = p_listing_id
    AND l."organizationId" = public.current_app_organization_id()
    AND (public.app_has_property_permission('listings:update', u."propertyId")
      OR public.app_has_property_permission('listings:read', u."propertyId"));
$function$;
REVOKE ALL ON FUNCTION public.current_listing_publication_readiness(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_listing_publication_readiness(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.change_listing_status(
  p_listing_id text,
  p_expected_status public."ListingStatus",
  p_to_status public."ListingStatus"
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $function$
DECLARE
  v_listing public."Listing"%ROWTYPE;
  v_blocker text;
  v_allowed boolean := false;
  v_user_id text := public.current_app_user_id();
BEGIN
  SELECT * INTO v_listing
  FROM public."Listing"
  WHERE "id" = p_listing_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'listing_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF auth.role() <> 'service_role'
     AND public.current_app_organization_id() IS DISTINCT FROM v_listing."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.app_has_property_permission('listings:update', (
    SELECT u."propertyId" FROM public."Unit" u
    WHERE u."id" = v_listing."unitId" AND u."organizationId" = v_listing."organizationId"
  )) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF v_listing."status" IS DISTINCT FROM p_expected_status THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END IF;

  v_allowed := CASE v_listing."status"
    WHEN 'DRAFT' THEN p_to_status IN ('PUBLISHED', 'UNPUBLISHED')
    WHEN 'SCHEDULED' THEN p_to_status IN ('PUBLISHED', 'DRAFT', 'UNPUBLISHED')
    WHEN 'PUBLISHED' THEN p_to_status IN ('PAUSED', 'UNPUBLISHED', 'COMPLETED')
    WHEN 'PAUSED' THEN p_to_status IN ('PUBLISHED', 'UNPUBLISHED')
    WHEN 'UNPUBLISHED' THEN p_to_status IN ('PUBLISHED', 'COMPLETED', 'DRAFT')
    ELSE false
  END;
  IF NOT v_allowed THEN
    RAISE EXCEPTION 'invalid_listing_transition' USING ERRCODE = '22023';
  END IF;

  IF p_to_status = 'PUBLISHED' THEN
    PERFORM 1 FROM public."Unit"
    WHERE id = v_listing."unitId" AND "organizationId" = v_listing."organizationId"
    FOR UPDATE;

    SELECT blockers[1] INTO v_blocker
    FROM public.listing_publication_readiness WHERE id = p_listing_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'listing_not_publishable' USING ERRCODE = '23514';
    END IF;
    IF v_blocker IS NOT NULL THEN
      RAISE EXCEPTION '%', v_blocker USING ERRCODE =
        CASE WHEN v_blocker = 'application_deadline_passed' THEN '22007' ELSE '23514' END;
    END IF;
  END IF;

  UPDATE public."Listing"
  SET
    "status" = p_to_status,
    "publishedAt" = CASE
      WHEN p_to_status = 'PUBLISHED' THEN COALESCE("publishedAt", CURRENT_TIMESTAMP)
      ELSE "publishedAt"
    END,
    "unpublishedAt" = CASE
      WHEN p_to_status = 'UNPUBLISHED' THEN CURRENT_TIMESTAMP
      WHEN p_to_status = 'PUBLISHED' THEN NULL
      ELSE "unpublishedAt"
    END,
    "completedAt" = CASE WHEN p_to_status = 'COMPLETED' THEN CURRENT_TIMESTAMP ELSE "completedAt" END
  WHERE "id" = p_listing_id;

  IF p_to_status = 'PUBLISHED' THEN
    UPDATE public."Unit"
    SET "status" = 'PUBLISHED'
    WHERE "id" = v_listing."unitId"
      AND "organizationId" = v_listing."organizationId"
      AND "status" IN ('DRAFT', 'NOT_PUBLISHED', 'UPCOMING', 'PUBLISHED');

    UPDATE public."ListingPublication"
    SET "publishedAt" = CURRENT_TIMESTAMP, "unpublishedAt" = NULL
    WHERE "listingId" = p_listing_id AND "channel" = 'web';
    IF NOT FOUND THEN
      INSERT INTO public."ListingPublication" (
        "listingId", "channel", "publishedAt", "unpublishedAt"
      ) VALUES (
        p_listing_id, 'web', CURRENT_TIMESTAMP, NULL
      );
    END IF;
  ELSIF p_to_status IN ('UNPUBLISHED', 'COMPLETED') THEN
    UPDATE public."ListingPublication"
    SET "unpublishedAt" = CURRENT_TIMESTAMP
    WHERE "listingId" = p_listing_id AND "unpublishedAt" IS NULL;
  END IF;

  PERFORM public.write_audit_event(
    v_listing."organizationId",
    'listing_status_changed',
    'listing',
    p_listing_id,
    jsonb_build_object('status', v_listing."status"),
    jsonb_build_object('status', p_to_status)
  );
  PERFORM public.enqueue_outbox_event(
    v_listing."organizationId",
    'listing.status_changed',
    'listing',
    p_listing_id,
    NULL,
    jsonb_build_object(
      'listingId', p_listing_id,
      'fromStatus', v_listing."status",
      'toStatus', p_to_status
    ),
    'listing.status:' || p_listing_id || ':' || p_to_status::text || ':' || gen_random_uuid()::text
  );

  IF p_to_status = 'PUBLISHED' THEN
    PERFORM public.enqueue_outbox_event(
      v_listing."organizationId",
      'listing.published',
      'listing',
      p_listing_id,
      NULL,
      jsonb_build_object('listingId', p_listing_id, 'slug', v_listing."slug"),
      'listing.published:' || p_listing_id || ':' || gen_random_uuid()::text
    );
  END IF;

  RETURN jsonb_build_object(
    'listingId', p_listing_id,
    'unitId', v_listing."unitId",
    'slug', v_listing."slug",
    'title', v_listing."title",
    'fromStatus', v_listing."status",
    'status', p_to_status
  );
END
$function$;

COMMIT;
