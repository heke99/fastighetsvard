-- Keep property role assignments out of organization-wide authorization.
-- Listing, application and offer operations authorize against their own property.
BEGIN;

UPDATE public."Role"
SET "description" = 'Hanterar annonser, ansökningar och erbjudanden samt läser förvaltningsunderlag.'
WHERE "organizationId" IS NULL AND "slug" = 'property-owner';

INSERT INTO public."RolePermission" ("id", "roleId", "permission")
SELECT gen_random_uuid()::text, r.id, permission
FROM public."Role" r
CROSS JOIN unnest(ARRAY[
  'listings:create', 'listings:update', 'listings:delete',
  'applications:read', 'applications:update', 'offers:create'
]) AS permission
WHERE r."organizationId" IS NULL AND r.slug = 'property-owner'
ON CONFLICT ("roleId", "permission") DO NOTHING;

CREATE FUNCTION public.app_has_property_permission(p_permission text, p_property_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId" = u."id"
    JOIN public."Role" r ON r."id" = ur."roleId"
    JOIN public."RolePermission" rp ON rp."roleId" = r."id"
    WHERE u."authUserId" = auth.uid() AND u."isActive" = true
      AND (r."organizationId" IS NULL OR r."organizationId" = u."organizationId")
      AND (ur."propertyId" IS NULL OR ur."propertyId" = p_property_id)
      AND (
        p_property_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public."Property" p
          WHERE p."id" = p_property_id AND p."organizationId" = u."organizationId"
        )
      )
      AND rp."permission" IN ('*', p_permission, split_part(p_permission, ':', 1) || ':*')
  )
$function$;

REVOKE ALL ON FUNCTION public.app_has_property_permission(text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.app_has_permission(p_permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT public.app_has_property_permission(p_permission, NULL)
$function$;


CREATE OR REPLACE FUNCTION public.current_user_context()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'id', u."id",
    'email', u."email",
    'organizationId', u."organizationId",
    'personId', u."personId",
    'supplierId', u."supplierId",
    'permissions', COALESCE((
      SELECT jsonb_agg(DISTINCT rp."permission" ORDER BY rp."permission")
      FROM public."UserRole" ur
      JOIN public."Role" r ON r."id" = ur."roleId"
      JOIN public."RolePermission" rp ON rp."roleId" = r."id"
      WHERE ur."userId" = u."id"
        AND (r."organizationId" IS NULL OR r."organizationId" = u."organizationId")
        AND ur."propertyId" IS NULL
    ), '[]'::jsonb),
    'roleSlugs', COALESCE((
      SELECT to_jsonb(array_agg(DISTINCT
        CASE WHEN ur."propertyId" IS NULL THEN r."slug" ELSE 'property-scoped-staff' END
      ))
      FROM public."UserRole" ur
      JOIN public."Role" r ON r."id" = ur."roleId"
      WHERE ur."userId" = u."id"
        AND (r."organizationId" IS NULL OR r."organizationId" = u."organizationId")
        AND (
          ur."propertyId" IS NULL
          OR (
            r."slug" NOT IN ('contractor', 'tenant')
            AND EXISTS (
              SELECT 1 FROM public."Property" p
              WHERE p."id" = ur."propertyId" AND p."organizationId" = u."organizationId"
            )
          )
        )
    ), '[]'::jsonb),
    'roleNames', COALESCE((
      SELECT jsonb_agg(DISTINCT r."name" ORDER BY r."name")
      FROM public."UserRole" ur
      JOIN public."Role" r ON r."id" = ur."roleId"
      WHERE ur."userId" = u."id"
        AND (r."organizationId" IS NULL OR r."organizationId" = u."organizationId")
        AND (
          ur."propertyId" IS NULL
          OR (
            r."slug" NOT IN ('contractor', 'tenant')
            AND EXISTS (
              SELECT 1 FROM public."Property" p
              WHERE p."id" = ur."propertyId" AND p."organizationId" = u."organizationId"
            )
          )
        )
    ), '[]'::jsonb),
    'propertyPermissions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('propertyId', scoped.property_id, 'permissions', scoped.permissions)
        ORDER BY scoped.property_id)
      FROM (
        SELECT ur."propertyId" AS property_id,
          jsonb_agg(DISTINCT rp."permission" ORDER BY rp."permission") AS permissions
        FROM public."UserRole" ur
        JOIN public."Property" p ON p."id" = ur."propertyId" AND p."organizationId" = u."organizationId"
        JOIN public."Role" r ON r."id" = ur."roleId"
        JOIN public."RolePermission" rp ON rp."roleId" = r."id"
        WHERE ur."userId" = u."id"
          AND (r."organizationId" IS NULL OR r."organizationId" = u."organizationId")
        GROUP BY ur."propertyId"
      ) scoped
    ), '[]'::jsonb),
    'person', CASE WHEN p."id" IS NULL THEN NULL ELSE jsonb_build_object(
      'id', p."id",
      'firstName', p."firstName",
      'lastName', p."lastName",
      'roles', COALESCE((
        SELECT jsonb_agg(pr."role" ORDER BY pr."role")
        FROM public."PersonRole" pr
        WHERE pr."personId" = p."id"
      ), '[]'::jsonb)
    ) END
  )
  FROM public."User" u
  LEFT JOIN public."Person" p
    ON p."id" = u."personId"
   AND p."organizationId" = u."organizationId"
  WHERE u."authUserId" = auth.uid()
    AND u."isActive" = true
$function$;


CREATE OR REPLACE FUNCTION public.change_application_status(
  p_application_id text,
  p_expected_status public."ApplicationStatus",
  p_to_status public."ApplicationStatus",
  p_comment text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $function$
DECLARE
  v_application public."Application"%ROWTYPE;
  v_allowed boolean := false;
  v_user_id text := public.current_app_user_id();
BEGIN
  SELECT * INTO v_application
  FROM public."Application"
  WHERE "id" = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF auth.role() <> 'service_role'
     AND public.current_app_organization_id() IS DISTINCT FROM v_application."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.app_has_property_permission('applications:update', (
    SELECT u."propertyId" FROM public."Listing" l
    JOIN public."Unit" u ON u."id" = l."unitId"
    WHERE l."id" = v_application."listingId" AND u."organizationId" = v_application."organizationId"
  )) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF v_application."status" IS DISTINCT FROM p_expected_status THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = '40001';
  END IF;

  -- Submission, applicant withdrawal, offers and contract states have
  -- dedicated commands and may not be forged by the review command.
  IF p_to_status IN (
    'SUBMITTED', 'OFFER_SENT', 'ACCEPTED', 'DECLINED',
    'CONTRACT_SENT', 'CONTRACT_SIGNED', 'WITHDRAWN'
  ) THEN
    RAISE EXCEPTION 'dedicated_application_command_required' USING ERRCODE = '55000';
  END IF;

  v_allowed := CASE v_application."status"
    WHEN 'SUBMITTED' THEN p_to_status = 'RECEIVED'
    WHEN 'RECEIVED' THEN p_to_status = 'UNDER_REVIEW'
    WHEN 'UNDER_REVIEW' THEN p_to_status IN ('NEEDS_SUPPLEMENT', 'QUALIFIED', 'NOT_QUALIFIED')
    WHEN 'NEEDS_SUPPLEMENT' THEN p_to_status = 'UNDER_REVIEW'
    WHEN 'QUALIFIED' THEN p_to_status IN ('VIEWING_OFFERED', 'CLOSED')
    WHEN 'NOT_QUALIFIED' THEN p_to_status IN ('CLOSED', 'UNDER_REVIEW')
    WHEN 'VIEWING_OFFERED' THEN p_to_status IN ('VIEWING_BOOKED', 'CLOSED')
    WHEN 'VIEWING_BOOKED' THEN p_to_status IN ('QUALIFIED', 'CLOSED')
    WHEN 'ACCEPTED' THEN p_to_status = 'CLOSED'
    WHEN 'DECLINED' THEN p_to_status = 'CLOSED'
    WHEN 'CONTRACT_SIGNED' THEN p_to_status = 'CLOSED'
    ELSE false
  END;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'invalid_application_transition' USING ERRCODE = '22023';
  END IF;

  UPDATE public."Application"
  SET
    "status" = p_to_status,
    "closedAt" = CASE WHEN p_to_status = 'CLOSED' THEN CURRENT_TIMESTAMP ELSE "closedAt" END,
    "version" = "version" + 1
  WHERE "id" = p_application_id;

  INSERT INTO public."ApplicationStatusEvent" (
    "applicationId", "fromStatus", "toStatus", "comment", "changedByUserId"
  ) VALUES (
    p_application_id, v_application."status", p_to_status, p_comment, v_user_id
  );

  PERFORM public.write_audit_event(
    v_application."organizationId",
    'application_status_changed',
    'application',
    p_application_id,
    jsonb_build_object('status', v_application."status", 'version', v_application."version"),
    jsonb_build_object('status', p_to_status, 'version', v_application."version" + 1)
  );
  PERFORM public.enqueue_outbox_event(
    v_application."organizationId",
    'application.status_changed',
    'application',
    p_application_id,
    NULL,
    jsonb_build_object(
      'applicationId', p_application_id,
      'fromStatus', v_application."status",
      'toStatus', p_to_status
    ),
    'application.status:' || p_application_id || ':' || (v_application."version" + 1)::text
  );

  RETURN jsonb_build_object(
    'applicationId', p_application_id,
    'fromStatus', v_application."status",
    'status', p_to_status,
    'version', v_application."version" + 1
  );
END
$function$;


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
  v_unit public."Unit"%ROWTYPE;
  v_amount numeric;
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
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = '40001';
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
    IF NULLIF(trim(v_listing."title"), '') IS NULL
       OR NULLIF(trim(v_listing."description"), '') IS NULL THEN
      RAISE EXCEPTION 'listing_not_publishable' USING ERRCODE = '23514';
    END IF;
    IF v_listing."applicationDeadline" IS NOT NULL
       AND v_listing."applicationDeadline" <= CURRENT_TIMESTAMP THEN
      RAISE EXCEPTION 'application_deadline_passed' USING ERRCODE = '22007';
    END IF;

    SELECT * INTO v_unit
    FROM public."Unit"
    WHERE "id" = v_listing."unitId" AND "organizationId" = v_listing."organizationId"
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'listing_not_publishable' USING ERRCODE = '23514';
    END IF;

    IF v_listing."category" = 'SALE' THEN
      v_amount := COALESCE(v_listing."price", v_unit."price");
      IF v_amount IS NULL OR v_amount <= 0 OR v_amount = 'NaN'::numeric THEN
        RAISE EXCEPTION 'listing_price_required' USING ERRCODE = '23514';
      END IF;
    ELSE
      v_amount := COALESCE(v_listing."rent", v_unit."rent");
      IF v_amount IS NULL OR v_amount <= 0 OR v_amount = 'NaN'::numeric THEN
        RAISE EXCEPTION 'listing_rent_required' USING ERRCODE = '23514';
      END IF;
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


CREATE OR REPLACE FUNCTION public.complete_unit_listings(
  p_unit_id text,
  p_reason text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $function$
DECLARE
  v_unit public."Unit"%ROWTYPE;
  v_listing record;
  v_count integer := 0;
BEGIN
  SELECT * INTO v_unit
  FROM public."Unit"
  WHERE "id" = p_unit_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unit_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF auth.role() <> 'service_role'
     AND public.current_app_organization_id() IS DISTINCT FROM v_unit."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.app_has_property_permission('listings:update', v_unit."propertyId") THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;

  FOR v_listing IN
    SELECT *
    FROM public."Listing"
    WHERE "unitId" = p_unit_id
      AND "organizationId" = v_unit."organizationId"
      AND "status" IN ('PUBLISHED', 'PAUSED', 'SCHEDULED')
    FOR UPDATE
  LOOP
    UPDATE public."Listing"
    SET "status" = 'COMPLETED', "completedAt" = CURRENT_TIMESTAMP
    WHERE "id" = v_listing."id";
    UPDATE public."ListingPublication"
    SET "unpublishedAt" = CURRENT_TIMESTAMP
    WHERE "listingId" = v_listing."id" AND "unpublishedAt" IS NULL;
    PERFORM public.write_audit_event(
      v_unit."organizationId",
      'listing_auto_unpublished',
      'listing',
      v_listing."id",
      jsonb_build_object('status', v_listing."status"),
      jsonb_build_object('status', 'COMPLETED', 'reason', p_reason),
      'system'
    );
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END
$function$;


CREATE OR REPLACE FUNCTION public.send_rental_offer(
  p_application_id text,
  p_expires_at timestamp,
  p_expected_application_version integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_application public."Application"%ROWTYPE;
  v_listing public."Listing"%ROWTYPE;
  v_person_id text;
  v_offer_id text := gen_random_uuid()::text;
  v_offer_version integer;
BEGIN
  IF p_expires_at <= CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION 'offer_expiry_must_be_future' USING ERRCODE = '22007';
  END IF;

  SELECT * INTO v_application
  FROM public."Application"
  WHERE "id" = p_application_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002'; END IF;
  IF auth.role() <> 'service_role'
     AND public.current_app_organization_id() IS DISTINCT FROM v_application."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.app_has_property_permission('offers:create', (
    SELECT u."propertyId" FROM public."Listing" l
    JOIN public."Unit" u ON u."id" = l."unitId"
    WHERE l."id" = v_application."listingId" AND u."organizationId" = v_application."organizationId"
  )) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF p_expected_application_version IS NOT NULL
     AND v_application."version" <> p_expected_application_version THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = '40001';
  END IF;
  IF v_application."status" NOT IN ('QUALIFIED','UNDER_REVIEW','VIEWING_BOOKED','VIEWING_OFFERED') THEN
    RAISE EXCEPTION 'application_not_offerable' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_listing FROM public."Listing"
  WHERE "id" = v_application."listingId" FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'listing_not_found' USING ERRCODE = 'P0002'; END IF;
  IF EXISTS (
    SELECT 1 FROM public."Reservation" r
    WHERE r."unitId" = v_listing."unitId" AND r."status" = 'ACTIVE'
  ) OR EXISTS (
    SELECT 1 FROM public."Contract" c
    WHERE c."unitId" = v_listing."unitId"
      AND c."status" IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED','SIGNED','ACTIVE')
  ) THEN
    RAISE EXCEPTION 'unit_not_available' USING ERRCODE = '23P01';
  END IF;

  SELECT am."personId" INTO v_person_id
  FROM public."ApplicationMember" am
  WHERE am."applicationId" = p_application_id AND am."role" = 'MAIN_APPLICANT'
  FOR UPDATE;
  IF v_person_id IS NULL THEN RAISE EXCEPTION 'main_applicant_missing' USING ERRCODE = 'P0002'; END IF;

  SELECT COALESCE(max(o."version"), 0) + 1 INTO v_offer_version
  FROM public."Offer" o WHERE o."applicationId" = p_application_id;

  INSERT INTO public."Offer" (
    "id", "organizationId", "listingId", "applicationId", "personId",
    "status", "expiresAt", "isInternalTransfer", "version"
  ) VALUES (
    v_offer_id, v_application."organizationId", v_application."listingId",
    p_application_id, v_person_id, 'SENT', p_expires_at,
    v_application."isInternalTransfer", v_offer_version
  );
  UPDATE public."Application"
  SET "status" = 'OFFER_SENT', "version" = "version" + 1
  WHERE "id" = p_application_id;
  INSERT INTO public."ApplicationStatusEvent" (
    "applicationId", "fromStatus", "toStatus", "comment", "changedByUserId"
  ) VALUES (
    p_application_id, v_application."status", 'OFFER_SENT',
    'Erbjudande skickat atomiskt', public.current_app_user_id()
  );
  UPDATE public."Unit" SET "status" = 'OFFER_SENT' WHERE "id" = v_listing."unitId";
  INSERT INTO public."Notification" (
    "organizationId", "personId", "eventType", "title", "body"
  ) VALUES (
    v_application."organizationId", v_person_id, 'offer_sent',
    'Du har fått ett erbjudande',
    'Du har fått ett bostadserbjudande. Svara före ' || to_char(p_expires_at, 'YYYY-MM-DD HH24:MI') || '.'
  );
  PERFORM public.enqueue_outbox_event(
    v_application."organizationId", 'offer.sent', 'offer', v_offer_id,
    v_person_id,
    jsonb_build_object('offerId', v_offer_id, 'applicationId', p_application_id,
      'listingId', v_application."listingId", 'expiresAt', p_expires_at),
    'offer.sent:' || v_offer_id
  );
  PERFORM public.write_audit_event(
    v_application."organizationId", 'offer_sent', 'offer', v_offer_id,
    NULL, jsonb_build_object('applicationId', p_application_id, 'personId', v_person_id,
      'expiresAt', p_expires_at, 'version', v_offer_version),
    'user', public.current_app_user_id()
  );
  RETURN jsonb_build_object(
    'offerId', v_offer_id, 'applicationId', p_application_id, 'personId', v_person_id,
    'status', 'SENT', 'expiresAt', p_expires_at, 'version', v_offer_version
  );
END;
$$;


CREATE OR REPLACE FUNCTION public.create_custom_role(
  p_organization_id text,
  p_actor_user_id text,
  p_name text,
  p_slug text,
  p_description text,
  p_permissions text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_role_id text := gen_random_uuid()::text;
  v_permission text;
  v_resource text;
  v_action text;
  v_resources constant text[] := ARRAY[
    'organizations','persons','users','roles','properties','buildings','units',
    'listings','applications','viewings','offers','contracts','terminations',
    'inspections','invoices','payments','maintenance','workorders','suppliers',
    'documents','messages','notifications','integrations','webhooks','apikeys',
    'imports','reports','audit','settings'
  ];
  v_actions constant text[] := ARRAY['read','create','update','delete','approve','export','*'];
BEGIN
  PERFORM public.assert_service_role();
  IF nullif(trim(p_name), '') IS NULL
     OR nullif(trim(p_slug), '') IS NULL
     OR nullif(trim(p_description), '') IS NULL
     OR coalesce(array_length(p_permissions, 1), 0) = 0 THEN
    RAISE EXCEPTION 'invalid_role';
  END IF;
  -- The service-role caller is not sufficient authorization on its own. The
  -- named actor must still be an active user in the same organization and hold
  -- the canonical permission to create roles through an organization-scoped or
  -- global system role.
  IF NOT EXISTS (
    SELECT 1
    FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId" = u."id"
    JOIN public."Role" r ON r."id" = ur."roleId"
    JOIN public."RolePermission" rp ON rp."roleId" = r."id"
    WHERE u."id" = p_actor_user_id
      AND u."organizationId" = p_organization_id
      AND u."isActive" = true
      AND ur."propertyId" IS NULL
      AND (r."organizationId" IS NULL OR r."organizationId" = p_organization_id)
      AND rp."permission" IN ('*', 'roles:*', 'roles:create')
  ) THEN
    RAISE EXCEPTION 'role_actor_forbidden';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public."Role"
    WHERE "organizationId" = p_organization_id AND "slug" = p_slug
  ) THEN
    RAISE EXCEPTION 'role_slug_exists';
  END IF;

  IF '*' = ANY(p_permissions) AND NOT EXISTS (
    SELECT 1
    FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId" = u."id"
    JOIN public."Role" r ON r."id" = ur."roleId"
    WHERE u."id" = p_actor_user_id
      AND u."organizationId" = p_organization_id
      AND u."isActive" = true
      AND ur."propertyId" IS NULL
      AND (r."organizationId" IS NULL OR r."organizationId" = p_organization_id)
      AND r."slug" = 'superadmin'
  ) THEN
    RAISE EXCEPTION 'privileged_role_assignment_denied';
  END IF;

  FOREACH v_permission IN ARRAY p_permissions LOOP
    v_permission := trim(v_permission);
    IF v_permission = '*' THEN CONTINUE; END IF;
    IF v_permission !~ '^[a-z]+:[a-z*]+$' THEN
      RAISE EXCEPTION 'invalid_permission:%', v_permission;
    END IF;
    v_resource := split_part(v_permission, ':', 1);
    v_action := split_part(v_permission, ':', 2);
    IF NOT (v_resource = ANY(v_resources)) OR NOT (v_action = ANY(v_actions)) THEN
      RAISE EXCEPTION 'invalid_permission:%', v_permission;
    END IF;
  END LOOP;

  INSERT INTO public."Role" (
    "id", "organizationId", "name", "slug", "description", "isSystem"
  ) VALUES (
    v_role_id, p_organization_id, trim(p_name), trim(p_slug), trim(p_description), false
  );

  FOREACH v_permission IN ARRAY p_permissions LOOP
    INSERT INTO public."RolePermission" ("id", "roleId", "permission")
    VALUES (gen_random_uuid()::text, v_role_id, trim(v_permission))
    ON CONFLICT ("roleId", "permission") DO NOTHING;
  END LOOP;

  INSERT INTO public."AuditEvent" (
    "id", "organizationId", "userId", "actorType", "actorId", "action",
    "entityType", "entityId", "after"
  ) VALUES (
    gen_random_uuid()::text, p_organization_id, p_actor_user_id, 'user',
    p_actor_user_id, 'create', 'role', v_role_id,
    jsonb_build_object(
      'name', trim(p_name),
      'description', trim(p_description),
      'permissions', to_jsonb(p_permissions)
    )
  );
  RETURN jsonb_build_object('roleId', v_role_id);
END
$function$;


CREATE OR REPLACE FUNCTION public.provision_staff_user(
  p_auth_user_id uuid,
  p_organization_id text,
  p_email text,
  p_first_name text,
  p_last_name text,
  p_role_id text,
  p_actor_user_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $function$
DECLARE
  v_auth auth.users%ROWTYPE;
  v_role public."Role"%ROWTYPE;
  v_person_id text := gen_random_uuid()::text;
  v_user_id text := gen_random_uuid()::text;
  v_email text := lower(trim(p_email));
  v_actor_is_superadmin boolean := false;
  v_actor_can_create_users boolean := false;
  v_claim_mode text;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'service_role_required'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public."User" u
    WHERE u."id" = p_actor_user_id
      AND u."organizationId" = p_organization_id
      AND u."isActive" = true
  ) THEN RAISE EXCEPTION 'actor_not_found'; END IF;

  SELECT
    COALESCE(bool_or(r."slug" = 'superadmin'), false),
    COALESCE(bool_or(rp."permission" IN ('*', 'users:*', 'users:create')), false)
  INTO v_actor_is_superadmin, v_actor_can_create_users
  FROM public."UserRole" ur
  JOIN public."Role" r ON r."id" = ur."roleId"
  LEFT JOIN public."RolePermission" rp ON rp."roleId" = r."id"
  WHERE ur."userId" = p_actor_user_id
    AND ur."propertyId" IS NULL
    AND (r."organizationId" IS NULL OR r."organizationId" = p_organization_id);

  IF NOT v_actor_can_create_users THEN RAISE EXCEPTION 'permission_denied'; END IF;

  SELECT * INTO v_auth FROM auth.users WHERE id = p_auth_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'auth_user_not_found'; END IF;
  IF lower(v_auth.email) <> v_email THEN RAISE EXCEPTION 'auth_email_mismatch'; END IF;

  v_claim_mode := COALESCE(v_auth.raw_user_meta_data->>'claim_mode', '');
  IF v_auth.email_confirmed_at IS NULL
     AND v_claim_mode NOT IN ('staff_invitation', 'bootstrap') THEN
    RAISE EXCEPTION 'managed_auth_invitation_required';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public."User"
    WHERE "authUserId" = p_auth_user_id OR lower("email") = v_email
  ) THEN RAISE EXCEPTION 'user_already_exists'; END IF;

  SELECT * INTO v_role
  FROM public."Role"
  WHERE "id" = p_role_id
    AND ("organizationId" = p_organization_id OR "organizationId" IS NULL)
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'role_not_found'; END IF;

  IF v_role."slug" IN ('superadmin', 'org-admin') AND NOT v_actor_is_superadmin THEN
    RAISE EXCEPTION 'privileged_role_assignment_denied';
  END IF;

  INSERT INTO public."Person" (
    "id", "organizationId", "firstName", "lastName", "email"
  ) VALUES (
    v_person_id, p_organization_id, trim(p_first_name), trim(p_last_name), v_email
  );

  INSERT INTO public."User" (
    "id", "authUserId", "organizationId", "personId", "email",
    "emailVerifiedAt", "isActive"
  ) VALUES (
    v_user_id, p_auth_user_id, p_organization_id, v_person_id, v_email,
    v_auth.email_confirmed_at, v_auth.email_confirmed_at IS NOT NULL
  );

  INSERT INTO public."UserRole" ("userId", "roleId") VALUES (v_user_id, v_role."id");

  INSERT INTO public."AuditEvent" (
    "organizationId", "userId", "actorType", "actorId", "action",
    "entityType", "entityId", "after"
  ) VALUES (
    p_organization_id, p_actor_user_id, 'user', p_actor_user_id, 'create',
    'user', v_user_id,
    jsonb_build_object(
      'email', v_email,
      'role', v_role."slug",
      'activationPending', v_auth.email_confirmed_at IS NULL
    )
  );

  RETURN jsonb_build_object(
    'userId', v_user_id,
    'personId', v_person_id,
    'roleSlug', v_role."slug",
    'roleName', v_role."name",
    'activationPending', v_auth.email_confirmed_at IS NULL
  );
END
$function$;


COMMIT;
