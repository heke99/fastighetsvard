BEGIN;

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
  IF auth.role() <> 'service_role' AND NOT public.app_has_permission('listings:update') THEN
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

COMMIT;
