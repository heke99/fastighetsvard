BEGIN;

-- Physical object type determines the public listing category. This mapping
-- contains domain constants only, and is read through the catalog and command.
CREATE VIEW public.listing_unit_categories AS
SELECT "unitType"::public."UnitType" AS "unitType", category::public."ListingCategory" AS category
FROM (VALUES
  ('APARTMENT', 'RENTAL'), ('STUDENT', 'RENTAL'), ('SHORT_TERM', 'RENTAL'),
  ('COMMERCIAL', 'COMMERCIAL'), ('OFFICE', 'COMMERCIAL'),
  ('RETAIL', 'COMMERCIAL'), ('WAREHOUSE', 'COMMERCIAL')
) AS mapping ("unitType", category);
REVOKE ALL ON public.listing_unit_categories FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.listing_unit_categories TO service_role;

CREATE OR REPLACE FUNCTION public.create_admin_listing_once(
  p_organization_id text, p_actor_user_id text, p_operation_id text,
  p_unit_id text, p_slug text, p_values jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_claim record;
  v_rent numeric;
  v_price numeric;
  v_available_from timestamp;
  v_category public."ListingCategory";
  v_values jsonb;
  v_created jsonb;
BEGIN
  PERFORM public.assert_service_role();
  IF p_operation_id IS NULL OR p_operation_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    OR jsonb_typeof(p_values) IS DISTINCT FROM 'object' OR nullif(p_slug, '') IS NULL
  THEN RAISE EXCEPTION 'invalid_listing_creation' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public."User" WHERE id=p_actor_user_id
    AND "organizationId"=p_organization_id AND "isActive") THEN
    RAISE EXCEPTION 'catalog_actor_inactive' USING ERRCODE='42501';
  END IF;

  -- The candidate slug and current Unit defaults are derived values. They must
  -- not turn a replay into a changed request after another catalog edit.
  SELECT * INTO v_claim FROM public.claim_idempotent_operation(
    p_organization_id, 'user', p_actor_user_id, 'admin_listing_create', p_operation_id,
    encode(digest(convert_to(jsonb_build_array(p_unit_id,p_values)::text,'UTF8'),'sha256'),'hex'),120);
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;

  SELECT u.rent, u.price, u."availableFrom", mapping.category
  INTO v_rent, v_price, v_available_from, v_category
  FROM public."Unit" u
  LEFT JOIN public.listing_unit_categories mapping ON mapping."unitType" = u.type
  WHERE u.id = p_unit_id AND u."organizationId" = p_organization_id
  FOR SHARE OF u;
  IF NOT FOUND THEN RAISE EXCEPTION 'catalog_unit_not_found' USING ERRCODE='P0002'; END IF;
  IF v_category IS NULL THEN RAISE EXCEPTION 'listing_category_not_public' USING ERRCODE='23514'; END IF;
  v_values := p_values || jsonb_build_object(
    'unitId',p_unit_id,'slug',p_slug,'category',v_category,
    'rent',COALESCE(NULLIF(p_values->'rent','null'::jsonb),to_jsonb(v_rent)),
    'price',COALESCE(NULLIF(p_values->'price','null'::jsonb),to_jsonb(v_price)),
    'moveInDate',COALESCE(NULLIF(p_values->'moveInDate','null'::jsonb),to_jsonb(v_available_from)));
  v_created := public.create_audited_admin_catalog_record(p_organization_id,p_actor_user_id,'listing',v_values);
  PERFORM public.complete_idempotent_operation(v_claim."recordId",201,v_created);
  RETURN v_created;
END;
$function$;
REVOKE ALL ON FUNCTION public.create_admin_listing_once(text,text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_admin_listing_once(text,text,text,text,text,jsonb) TO service_role;

-- Normalize standard drafts that have never been offered to an applicant.
-- Keep earlier published listings and all existing applicant workflows on
-- their original listing. The catalog excludes any remaining mismatch.
WITH candidates AS (
  SELECT l.id, l.category AS old_category, mapping.category
  FROM public."Listing" l
  JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = l."organizationId"
  JOIN public.listing_unit_categories mapping ON mapping."unitType" = u.type
  WHERE l.category IN ('RENTAL', 'COMMERCIAL') AND l.category IS DISTINCT FROM mapping.category
    AND l.status IN ('DRAFT', 'SCHEDULED') AND l."publishedAt" IS NULL
    AND NOT EXISTS (SELECT 1 FROM public."ListingPublication" publication WHERE publication."listingId" = l.id)
    AND NOT EXISTS (SELECT 1 FROM public."Application" application WHERE application."listingId" = l.id)
    AND NOT EXISTS (SELECT 1 FROM public."Viewing" viewing WHERE viewing."listingId" = l.id)
  FOR UPDATE OF l
), corrected AS (
  UPDATE public."Listing" l SET category = candidates.category
  FROM candidates WHERE l.id = candidates.id
  RETURNING l.id, l."organizationId", candidates.old_category, l.category
)
INSERT INTO public."AuditEvent" ("organizationId", "actorType", action, "entityType", "entityId", "before", "after")
SELECT "organizationId", 'system', 'listing_category_corrected', 'listing', id,
  jsonb_build_object('category', old_category), jsonb_build_object('category', category)
FROM corrected;

-- Replace readiness after locking candidates, following the listing-to-readiness order.
CREATE OR REPLACE VIEW public.listing_publication_readiness WITH (security_barrier = true) AS
SELECT l.id,
       l."updatedAt",
       ARRAY_REMOVE(ARRAY[
         CASE WHEN NULLIF(btrim(l.title), '') IS NULL OR NULLIF(btrim(l.description), '') IS NULL
              THEN 'listing_not_publishable' END,
         CASE WHEN b.status IS DISTINCT FROM 'ACTIVE' THEN 'listing_brand_inactive' END,
         CASE WHEN l.category NOT IN ('RENTAL', 'COMMERCIAL')
                OR mapping.category IS NULL THEN 'listing_category_not_public'
              WHEN l.category IS DISTINCT FROM mapping.category THEN 'listing_category_mismatch' END,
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
       CASE WHEN l."publishAt" > CURRENT_TIMESTAMP THEN l."publishAt" END AS "visibleFrom",
       availability."startAt" AS "moveInDate"
FROM public."Listing" l
JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = l."organizationId"
LEFT JOIN public.listing_unit_categories mapping ON mapping."unitType" = u.type
JOIN public."Property" p ON p.id = u."propertyId" AND p."organizationId" = l."organizationId"
LEFT JOIN public."Brand" b ON b.id = l."brandId" AND b."organizationId" = l."organizationId"
     CROSS JOIN LATERAL ( SELECT GREATEST(l."moveInDate", u."availableFrom") AS "startAt") availability
     CROSS JOIN LATERAL ( SELECT count(*) FILTER (WHERE c.status = ANY (ARRAY['ACTIVE'::"ContractStatus", 'TERMINATED'::"ContractStatus"])) AS "currentContracts",
            count(*) FILTER (WHERE ((c.status = ANY (ARRAY['ACTIVE'::"ContractStatus", 'TERMINATED'::"ContractStatus"])) AND availability."startAt" > CURRENT_TIMESTAMP AND COALESCE(termination."endAt", c."endDate") > CURRENT_TIMESTAMP AND COALESCE(termination."endAt", c."endDate") <= availability."startAt") IS NOT TRUE) AS "blockingContracts"
           FROM "Contract" c
             LEFT JOIN LATERAL ( SELECT max(t."effectiveEndDate") AS "endAt"
                   FROM "Termination" t
                  WHERE t."contractId" = c.id AND t."organizationId" = c."organizationId" AND (t.status = ANY (ARRAY['CONFIRMED'::"TerminationStatus", 'INSPECTION_BOOKED'::"TerminationStatus"]))) termination ON true
          WHERE c."unitId" = u.id AND c."organizationId" = l."organizationId" AND (c.status = ANY (ARRAY['SENT_FOR_SIGNING'::"ContractStatus", 'PARTIALLY_SIGNED'::"ContractStatus", 'SIGNED'::"ContractStatus", 'ACTIVE'::"ContractStatus", 'TERMINATED'::"ContractStatus"]))) occupancy;

COMMIT;
