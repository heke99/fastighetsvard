BEGIN;

ALTER TABLE public."Viewing"
  ADD COLUMN "cancelledAt" timestamptz,
  ADD COLUMN "scheduleVersion" integer NOT NULL DEFAULT 0;

CREATE FUNCTION public.change_listing_viewing_schedule(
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
REVOKE ALL ON FUNCTION public.change_listing_viewing_schedule(text,text,integer,text,text,text,timestamp,timestamp,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.change_listing_viewing_schedule(text,text,integer,text,text,text,timestamp,timestamp,text)
  TO authenticated;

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
          WHERE v."listingId" = l.id AND v."startsAt" >= CURRENT_TIMESTAMP AND v."cancelledAt" IS NULL) viewings ON true
  WHERE l.status = 'PUBLISHED'
    AND cardinality(readiness.blockers) = 0
    AND readiness."visibleFrom" IS NULL;

CREATE OR REPLACE FUNCTION public.create_viewing_booking(p_viewing_id text, p_person_id text, p_application_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_viewing public."Viewing"%ROWTYPE;
  v_booking public."ViewingAttendee"%ROWTYPE;
  v_status public."ViewingAttendeeStatus";
  v_count integer;
  v_application_id text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
    AND public.current_app_person_id() IS DISTINCT FROM p_person_id
  THEN RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_viewing FROM public."Viewing" WHERE id = p_viewing_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public."Person" WHERE id = p_person_id AND "organizationId" = v_viewing."organizationId"
  ) THEN RAISE EXCEPTION 'viewing_not_found'; END IF;

  IF v_viewing."cancelledAt" IS NOT NULL THEN RAISE EXCEPTION 'viewing_closed'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('viewing:' || v_viewing."listingId", 0));
  SELECT * INTO v_booking FROM public."ViewingAttendee"
  WHERE "viewingId" = p_viewing_id AND "personId" = p_person_id;
  IF FOUND AND v_booking.status NOT IN ('CANCELLED','INVITED') AND (v_viewing."startsAt" <= CURRENT_TIMESTAMP OR NOT EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id=v_viewing."listingId")) THEN
    IF p_application_id IS NOT NULL AND p_application_id IS DISTINCT FROM v_booking."applicationId" THEN RAISE EXCEPTION 'viewing_closed'; END IF;
    RETURN jsonb_build_object('bookingId', v_booking.id, 'status', v_booking.status);
  END IF;
  IF v_viewing."startsAt" <= CURRENT_TIMESTAMP
    OR NOT EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id = v_viewing."listingId")
  THEN RAISE EXCEPTION 'viewing_closed'; END IF;

  SELECT a.id INTO v_application_id
  FROM public."Application" a JOIN public."ApplicationMember" am ON am."applicationId" = a.id
  WHERE a."organizationId" = v_viewing."organizationId" AND a."listingId" = v_viewing."listingId"
    AND am."personId" = p_person_id AND am.role = 'MAIN_APPLICANT'
    AND a.status IN ('QUALIFIED','VIEWING_OFFERED','VIEWING_BOOKED')
    AND (p_application_id IS NULL OR a.id = p_application_id)
  ORDER BY a."createdAt" DESC, a.id LIMIT 1;
  IF p_application_id IS NOT NULL AND v_application_id IS NULL THEN
    RAISE EXCEPTION 'viewing_application_invalid' USING ERRCODE = '42501';
  END IF;

  IF v_booking.id IS NOT NULL AND v_booking.status NOT IN ('CANCELLED','INVITED') THEN
    IF v_booking."applicationId" IS NOT NULL AND p_application_id IS NOT NULL AND v_booking."applicationId"<>p_application_id THEN RAISE EXCEPTION 'viewing_application_invalid' USING ERRCODE='42501'; END IF;
    IF v_booking."applicationId" IS NULL AND v_application_id IS NOT NULL AND v_booking.status IN ('BOOKED','WAITLISTED') THEN
      UPDATE public."ViewingAttendee" SET "applicationId"=v_application_id, status=v_booking.status WHERE id=v_booking.id;
    END IF;
    RETURN jsonb_build_object('bookingId',v_booking.id,'status',v_booking.status);
  END IF;
  SELECT count(*) INTO v_count FROM public."ViewingAttendee"
  WHERE "viewingId" = p_viewing_id AND status IN ('BOOKED','CHECKED_IN','ATTENDED');
  v_status := CASE WHEN v_viewing."maxAttendees" IS NOT NULL AND v_count >= v_viewing."maxAttendees"
    THEN 'WAITLISTED'::public."ViewingAttendeeStatus" ELSE 'BOOKED'::public."ViewingAttendeeStatus" END;
  INSERT INTO public."ViewingAttendee" ("viewingId", "personId", "applicationId", status)
  VALUES (p_viewing_id, p_person_id, v_application_id, v_status)
  ON CONFLICT ("viewingId", "personId") DO UPDATE
  SET id = CASE WHEN "ViewingAttendee".status = 'CANCELLED' THEN EXCLUDED.id ELSE "ViewingAttendee".id END,
      "applicationId" = EXCLUDED."applicationId", status = EXCLUDED.status, "createdAt" = CURRENT_TIMESTAMP
  RETURNING * INTO v_booking;
  PERFORM public.write_audit_event(v_viewing."organizationId", 'viewing_booked', 'viewing_attendee', v_booking.id,
    NULL, jsonb_build_object('viewingId', p_viewing_id, 'status', v_status), 'person', p_person_id);
  RETURN jsonb_build_object('bookingId', v_booking.id, 'status', v_status);
END
$function$;

CREATE OR REPLACE FUNCTION public.schedule_listing_viewing(
  p_listing_id text, p_kind public."ViewingKind", p_starts_at timestamp,
  p_ends_at timestamp, p_capacity integer, p_location text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_listing public."Listing"%ROWTYPE;
  v_property_id text;
  v_viewing_id text;
BEGIN
  SELECT * INTO v_listing FROM public."Listing" WHERE id = p_listing_id
    AND "organizationId" = public.current_app_organization_id() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'listing_not_found'; END IF;
  SELECT "propertyId" INTO v_property_id FROM public."Unit"
  WHERE id = v_listing."unitId" AND "organizationId" = v_listing."organizationId";
  IF v_property_id IS NULL OR NOT public.app_has_property_permission('listings:update', v_property_id) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF v_listing.status NOT IN ('DRAFT','SCHEDULED','PUBLISHED') THEN RAISE EXCEPTION 'listing_not_schedulable'; END IF;
  IF p_starts_at IS NULL OR p_ends_at IS NULL OR p_starts_at <= CURRENT_TIMESTAMP
    OR p_ends_at <= p_starts_at OR p_capacity IS NULL OR p_capacity NOT BETWEEN 1 AND 500
    OR p_kind IS NULL OR char_length(p_location) > 200
  THEN RAISE EXCEPTION 'viewing_time_invalid'; END IF;

  SELECT id INTO v_viewing_id FROM public."Viewing"
  WHERE "listingId" = p_listing_id AND "cancelledAt" IS NULL AND "startsAt" = p_starts_at AND "endsAt" = p_ends_at
    AND kind = p_kind AND "maxAttendees" = p_capacity AND location IS NOT DISTINCT FROM NULLIF(trim(p_location), '')
  ORDER BY id LIMIT 1;
  IF FOUND THEN RETURN v_viewing_id; END IF;
  INSERT INTO public."Viewing" ("organizationId","listingId",kind,"startsAt","endsAt","maxAttendees",location)
  VALUES (v_listing."organizationId", p_listing_id, p_kind, p_starts_at, p_ends_at, p_capacity, NULLIF(trim(p_location), ''))
  RETURNING id INTO v_viewing_id;
  PERFORM public.write_audit_event(v_listing."organizationId", 'viewing_scheduled', 'viewing', v_viewing_id,
    NULL, jsonb_build_object('listingId', p_listing_id, 'startsAt', p_starts_at));
  RETURN v_viewing_id;
END
$function$;

CREATE OR REPLACE FUNCTION public.queue_portal_notification_mail()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE v_event_id text;
BEGIN
  IF NEW.channel <> 'IN_APP' OR NEW."eventType" NOT IN (
    'application_received', 'application_supplement_requested', 'offer_sent',
    'contract_sent', 'maintenance_reply', 'viewing_waitlist_promoted', 'viewing_updated'
  ) THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public."Person" person WHERE person.id = NEW."personId"
    AND person."organizationId" = NEW."organizationId" AND person."gdprAnonymizedAt" IS NULL)
  THEN RETURN NEW; END IF;
  v_event_id := public.enqueue_outbox_event(NEW."organizationId", 'portal.mail.notification',
    'notification', NEW.id, NULL,
    jsonb_build_object('kind', NEW."eventType", 'personId', NEW."personId"),
    'portal/mail/notification/' || NEW.id);
  UPDATE public."OutboxEvent" SET "webhookEligible" = false WHERE id = v_event_id;
  RETURN NEW;
END;
$function$;
COMMIT;
