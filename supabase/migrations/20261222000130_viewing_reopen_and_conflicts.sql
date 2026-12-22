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
  v_blocker text;
  v_viewing_id text;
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
    -- Booking takes the viewing row before its listing advisory lock.
    -- Lock all rows in a fixed order before taking that same lock.
    PERFORM 1 FROM public."Viewing" WHERE "listingId" = p_listing_id
      AND "cancelledAt" IS NULL AND "startsAt" > CURRENT_TIMESTAMP ORDER BY id FOR UPDATE;
    PERFORM pg_advisory_xact_lock(hashtextextended('viewing:' || p_listing_id, 0));
    IF EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id=p_listing_id) THEN
      FOR v_viewing_id IN SELECT id FROM public."Viewing" WHERE "listingId"=p_listing_id
        AND "cancelledAt" IS NULL AND "startsAt" > CURRENT_TIMESTAMP ORDER BY id
      LOOP
        PERFORM public.fill_viewing_waitlist(v_viewing_id);
      END LOOP;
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

CREATE OR REPLACE FUNCTION public.change_listing_viewing_schedule(
  p_viewing_id text, p_listing_id text, p_expected_version integer, p_operation_id text,
  p_action text, p_reason text, p_starts_at timestamp, p_ends_at timestamp, p_location text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_actor text := public.current_app_user_id();
  v_viewing public."Viewing"%ROWTYPE;
  v_property text;
  v_claim record;
  v_result jsonb;
  v_reason text := nullif(btrim(p_reason), '');
  v_location text := nullif(btrim(p_location), '');
BEGIN
  IF v_actor IS NULL OR v_org IS NULL THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
  SELECT u."propertyId" INTO v_property
    FROM public."Listing" l JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = v_org
    WHERE l.id = p_listing_id AND l."organizationId" = v_org;
  IF v_property IS NULL OR NOT public.app_has_property_permission('listings:update',v_property) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('reschedule','cancel') OR p_expected_version IS NULL OR p_expected_version < 0
    OR v_reason IS NULL OR char_length(v_reason) > 500 OR char_length(v_location) > 200
    OR p_operation_id IS NULL OR p_operation_id !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN
    RAISE EXCEPTION 'invalid_viewing_schedule_change' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_claim FROM public.claim_idempotent_operation(v_org,'user',v_actor,'viewing_schedule_change',p_operation_id,
    encode(digest(convert_to(jsonb_build_array(p_viewing_id,p_listing_id,p_expected_version,p_action,v_reason,p_starts_at,p_ends_at,v_location)::text,'UTF8'),'sha256'),'hex'),120);
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;
  SELECT * INTO v_viewing FROM public."Viewing"
    WHERE id=p_viewing_id AND "listingId"=p_listing_id AND "organizationId"=v_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'viewing_not_found' USING ERRCODE='P0002'; END IF;
  -- Lock order matches the resident booking and cancellation commands.
  PERFORM pg_advisory_xact_lock(hashtextextended('viewing:' || p_listing_id, 0));
  IF v_viewing."scheduleVersion" <> p_expected_version OR v_viewing."cancelledAt" IS NOT NULL THEN
    RAISE EXCEPTION 'viewing_schedule_changed' USING ERRCODE='PT409';
  END IF;
  IF v_viewing."startsAt" <= CURRENT_TIMESTAMP OR (p_action = 'reschedule' AND
    (p_starts_at IS NULL OR p_ends_at IS NULL OR p_starts_at <= CURRENT_TIMESTAMP OR p_ends_at <= p_starts_at
     OR (p_starts_at,p_ends_at,v_location) IS NOT DISTINCT FROM (v_viewing."startsAt",v_viewing."endsAt",v_viewing.location))) THEN
    RAISE EXCEPTION 'invalid_viewing_schedule_change' USING ERRCODE='22023';
  END IF;
  IF p_action='reschedule' AND EXISTS (
    SELECT 1 FROM public."Viewing" other
    JOIN public."ViewingAttendee" joined ON joined."viewingId"=other.id
    JOIN public."ViewingAttendee" moving ON moving."viewingId"=p_viewing_id AND moving."personId"=joined."personId"
    WHERE other."listingId"=p_listing_id AND other.id<>p_viewing_id AND other."cancelledAt" IS NULL
      AND other."startsAt"<p_ends_at AND other."endsAt">p_starts_at
      AND moving.status IN ('BOOKED','WAITLISTED','CHECKED_IN') AND joined.status IN ('BOOKED','WAITLISTED','CHECKED_IN')
  ) THEN RAISE EXCEPTION 'viewing_attendee_overlap' USING ERRCODE='PT409'; END IF;
  UPDATE public."Viewing" SET "scheduleVersion"="scheduleVersion"+1,
    "cancelledAt"=CASE WHEN p_action='cancel' THEN CURRENT_TIMESTAMP ELSE "cancelledAt" END,
    "startsAt"=CASE WHEN p_action='reschedule' THEN p_starts_at ELSE "startsAt" END,
    "endsAt"=CASE WHEN p_action='reschedule' THEN p_ends_at ELSE "endsAt" END,
    location=CASE WHEN p_action='reschedule' THEN v_location ELSE location END
  WHERE id=p_viewing_id;
  INSERT INTO public."Notification" ("organizationId","personId","eventType",title,body,"relatedEntityType","relatedEntityId")
  SELECT v_org,attendee."personId",CASE WHEN p_action='cancel' THEN 'viewing_cancelled' ELSE 'viewing_updated' END,
    CASE WHEN p_action='cancel' THEN 'Visningen är inställd' ELSE 'Visningen har bokats om' END,
    CASE WHEN p_action='cancel' THEN 'Din bokning eller köplats har tagits bort.' ELSE 'Din bokning eller köplats gäller den nya tiden. Öppna Mina visningar för att se ändringen.' END,
    'viewing',p_viewing_id
  FROM public."ViewingAttendee" attendee
  JOIN public."Person" person ON person.id=attendee."personId" AND person."organizationId"=v_org AND person."gdprAnonymizedAt" IS NULL
  WHERE attendee."viewingId"=p_viewing_id AND attendee.status IN ('BOOKED','WAITLISTED');
  IF p_action='cancel' THEN
    UPDATE public."ViewingAttendee" SET status='CANCELLED'
      WHERE "viewingId"=p_viewing_id AND status IN ('BOOKED','WAITLISTED','INVITED');
  END IF;
  PERFORM public.write_audit_event(v_org,CASE WHEN p_action='cancel' THEN 'viewing_cancelled' ELSE 'viewing_rescheduled' END,
    'viewing',p_viewing_id,jsonb_build_object('startsAt',v_viewing."startsAt",'endsAt',v_viewing."endsAt"),
    jsonb_build_object('reason',v_reason,'startsAt',p_starts_at,'endsAt',p_ends_at), 'user',v_actor);
  v_result := jsonb_build_object('viewingId',p_viewing_id,'cancelled',p_action='cancel','version',p_expected_version+1);
  PERFORM public.complete_idempotent_operation(v_claim."recordId",200,v_result);
  RETURN v_result;
END;
$function$;

COMMIT;
