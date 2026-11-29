BEGIN;

-- Context is supplied by the canonical sender, never guessed from message text.
ALTER TABLE public."Message"
  ADD COLUMN "relatedEntityType" text,
  ADD COLUMN "relatedEntityId" text,
  ADD COLUMN "isImportant" boolean NOT NULL DEFAULT false;
ALTER TABLE public."Notification"
  ADD COLUMN "relatedEntityType" text,
  ADD COLUMN "relatedEntityId" text,
  ADD COLUMN "isImportant" boolean NOT NULL DEFAULT false;
ALTER TABLE public."Message" ADD CONSTRAINT "Message_related_entity_check" CHECK (
  ("relatedEntityType" IS NULL AND "relatedEntityId" IS NULL) OR
  ("relatedEntityType" IS NOT NULL AND "relatedEntityType" IN ('maintenance_request','contract','application','property','viewing')
    AND "relatedEntityId" IS NOT NULL AND length("relatedEntityId") BETWEEN 1 AND 128));
ALTER TABLE public."Notification" ADD CONSTRAINT "Notification_related_entity_check" CHECK (
  ("relatedEntityType" IS NULL AND "relatedEntityId" IS NULL) OR
  ("relatedEntityType" IS NOT NULL AND "relatedEntityType" IN ('maintenance_request','contract','application','property','viewing')
    AND "relatedEntityId" IS NOT NULL AND length("relatedEntityId") BETWEEN 1 AND 128));
CREATE INDEX "Message_recipient_context_idx" ON public."Message" ("organizationId", "recipientPersonId", "relatedEntityType", "relatedEntityId", "createdAt" DESC);
CREATE INDEX "Notification_person_context_idx" ON public."Notification" ("organizationId", "personId", "relatedEntityType", "relatedEntityId", "createdAt" DESC);

-- The recipient's existing write path is a read receipt, not message editing.
REVOKE UPDATE ON public."Message", public."Notification" FROM authenticated;
GRANT UPDATE ("readAt") ON public."Message", public."Notification" TO authenticated;

ALTER TABLE public."Person" ADD COLUMN "optionalNotificationsEnabled" boolean NOT NULL DEFAULT true;

CREATE FUNCTION public.set_my_optional_notifications(p_enabled boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
  v_person_id text := public.current_app_person_id();
  v_org_id text := public.current_app_organization_id();
  v_user_id text := public.current_app_user_id();
  v_previous boolean;
BEGIN
  IF v_person_id IS NULL OR v_org_id IS NULL OR v_user_id IS NULL OR p_enabled IS NULL THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT "optionalNotificationsEnabled" INTO v_previous FROM public."Person"
    WHERE id = v_person_id AND "organizationId" = v_org_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'person_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_previous IS DISTINCT FROM p_enabled THEN
    UPDATE public."Person" SET "optionalNotificationsEnabled" = p_enabled WHERE id = v_person_id;
    INSERT INTO public."AuditEvent" ("organizationId", "userId", "actorType", "actorId", action, "entityType", "entityId", "before", "after")
      VALUES (v_org_id, v_user_id, 'person', v_person_id, 'optional_notifications_updated', 'person', v_person_id,
        jsonb_build_object('optionalNotificationsEnabled', v_previous), jsonb_build_object('optionalNotificationsEnabled', p_enabled));
  END IF;
  RETURN p_enabled;
END;
$function$;
REVOKE ALL ON FUNCTION public.set_my_optional_notifications(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_my_optional_notifications(boolean) TO authenticated;

CREATE FUNCTION public.update_my_saved_search(
  p_id text, p_next_id text, p_name text, p_criteria jsonb, p_expected_updated_at timestamp
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
  v_person_id text := public.current_app_person_id();
  v_org_id text := public.current_app_organization_id();
  v_user_id text := public.current_app_user_id();
  v_search public."SavedSearch"%ROWTYPE;
  v_updated_at timestamp;
BEGIN
  IF v_person_id IS NULL OR v_org_id IS NULL OR v_user_id IS NULL THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL OR length(p_id) NOT BETWEEN 1 AND 128 OR p_next_id IS NULL OR p_next_id !~ '^[a-f0-9]{64}$'
    OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120
    OR jsonb_typeof(p_criteria) IS DISTINCT FROM 'object' OR p_expected_updated_at IS NULL
    OR p_criteria->>'basePath' IS NULL OR p_criteria->>'basePath' NOT IN ('/lediga-bostader','/lokaler','/till-salu','/parkering','/lediga-objekt')
    OR EXISTS (SELECT 1 FROM jsonb_each(p_criteria) e WHERE jsonb_typeof(e.value) <> 'string' OR length(e.value #>> '{}') > 200
      OR e.key NOT IN ('basePath','q','city','area','rentMin','rentMax','priceMin','priceMax','areaMin','rooms','floorMin','moveIn','elevator','accessible','parking','storage','shortTerm','balcony','patio','furnished','pets','student','senior','sort'))
  THEN RAISE EXCEPTION 'invalid_saved_search' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_search FROM public."SavedSearch" WHERE id = p_id
    AND "personId" = v_person_id AND "organizationId" = v_org_id FOR UPDATE;
  IF NOT FOUND THEN
    -- A lost successful response can be retried using the same intent.
    SELECT "updatedAt" INTO v_updated_at FROM public."SavedSearch" WHERE id = p_next_id
      AND "personId" = v_person_id AND "organizationId" = v_org_id
      AND name = btrim(p_name) AND criteria = p_criteria;
    IF FOUND THEN RETURN jsonb_build_object('id', p_next_id, 'updatedAt', v_updated_at); END IF;
    RAISE EXCEPTION 'saved_search_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_search.name = btrim(p_name) AND v_search.criteria = p_criteria AND v_search.id = p_next_id THEN
    RETURN jsonb_build_object('id', v_search.id, 'updatedAt', v_search."updatedAt");
  END IF;
  IF v_search."updatedAt" IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'saved_search_changed' USING ERRCODE = 'PT409';
  END IF;
  IF p_next_id <> p_id AND EXISTS (SELECT 1 FROM public."SavedSearch" WHERE id = p_next_id) THEN
    RAISE EXCEPTION 'saved_search_already_exists' USING ERRCODE = 'PT409';
  END IF;
  UPDATE public."SavedSearch" SET id = p_next_id, name = btrim(p_name), criteria = p_criteria
    WHERE id = p_id RETURNING "updatedAt" INTO v_updated_at;
  INSERT INTO public."AuditEvent" ("organizationId", "userId", "actorType", "actorId", action, "entityType", "entityId", "before", "after")
    VALUES (v_org_id, v_user_id, 'person', v_person_id, 'saved_search_updated', 'saved_search', p_next_id,
      jsonb_build_object('name', v_search.name, 'criteria', v_search.criteria), jsonb_build_object('name', btrim(p_name), 'criteria', p_criteria));
  RETURN jsonb_build_object('id', p_next_id, 'updatedAt', v_updated_at);
END;
$function$;
REVOKE ALL ON FUNCTION public.update_my_saved_search(text,text,text,jsonb,timestamp) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_saved_search(text,text,text,jsonb,timestamp) TO authenticated;

CREATE FUNCTION public.current_person_application_catalog_page(
  p_statuses public."ApplicationStatus"[] DEFAULT NULL, p_offset integer DEFAULT 0, p_limit integer DEFAULT 50
)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
  WITH authorized AS (
    SELECT a.*, mine.role AS my_role
    FROM public."Application" a
    JOIN public."ApplicationMember" mine ON mine."applicationId" = a.id AND mine."personId" = public.current_app_person_id()
    WHERE a."organizationId" = public.current_app_organization_id()
      AND (p_statuses IS NULL OR a.status = ANY(p_statuses))
  ), selected AS (
    SELECT * FROM authorized ORDER BY "createdAt" DESC, id
    OFFSET greatest(coalesce(p_offset, 0), 0) LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
  ), items AS (
    SELECT a.id, a."createdAt", jsonb_build_object(
      'id', a.id, 'status', a.status, 'submittedAt', a."submittedAt", 'createdAt', a."createdAt", 'isInternalTransfer', a."isInternalTransfer",
      'listing', jsonb_build_object('id', l.id, 'slug', l.slug, 'title', l.title, 'unit', jsonb_build_object('address', u.address, 'city', u.city)),
      'members', jsonb_build_array(jsonb_build_object('personId', public.current_app_person_id(), 'role', a.my_role)),
      'offers', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', o.id, 'personId', o."personId", 'status', o.status, 'expiresAt', o."expiresAt", 'respondedAt', o."respondedAt",
        'offeredRent', o."offeredRent", 'offeredStartDate', o."offeredStartDate", 'offeredDeposit', o."offeredDeposit", 'offeredNoticePeriodMonths', o."offeredNoticePeriodMonths"
      ) ORDER BY o."createdAt" DESC, o.id) FROM public."Offer" o
        WHERE o."applicationId" = a.id AND o."organizationId" = a."organizationId" AND o."personId" = public.current_app_person_id()), '[]'::jsonb)
    ) AS payload
    FROM selected a
    JOIN public."Listing" l ON l.id = a."listingId" AND l."organizationId" = a."organizationId"
    JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = a."organizationId"
  )
  SELECT jsonb_build_object('items', coalesce((SELECT jsonb_agg(payload ORDER BY "createdAt" DESC, id) FROM items), '[]'::jsonb),
    'total', (SELECT count(*) FROM authorized));
$function$;
REVOKE ALL ON FUNCTION public.current_person_application_catalog_page(public."ApplicationStatus"[],integer,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_application_catalog_page(public."ApplicationStatus"[],integer,integer) TO authenticated;

CREATE FUNCTION public.current_person_viewing_booking_details(p_booking_id text DEFAULT NULL, p_offset integer DEFAULT 0)
RETURNS TABLE (id text, "viewingId" text, "listingTitle" text, "startsAt" timestamp, "endsAt" timestamp,
  location text, address text, city text, status public."ViewingAttendeeStatus")
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
  SELECT a.id, v.id, l.title, v."startsAt", v."endsAt", v.location, u.address, u.city, a.status
  FROM public."ViewingAttendee" a
  JOIN public."Viewing" v ON v.id = a."viewingId"
  JOIN public."Listing" l ON l.id = v."listingId" AND l."organizationId" = v."organizationId"
  JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = v."organizationId"
  WHERE a."personId" = public.current_app_person_id() AND v."organizationId" = public.current_app_organization_id()
    AND v."startsAt" > CURRENT_TIMESTAMP AND a.status IN ('BOOKED','WAITLISTED')
    AND (p_booking_id IS NULL OR a.id = p_booking_id)
  ORDER BY v."startsAt", a.id OFFSET greatest(coalesce(p_offset, 0), 0) LIMIT 51;
$function$;
REVOKE ALL ON FUNCTION public.current_person_viewing_booking_details(text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_viewing_booking_details(text,integer) TO authenticated;

-- Exact recipient scope precedes text filtering, counting and paging. Literal
-- text uses strpos so punctuation, wildcard characters and commas stay text.
CREATE FUNCTION public.current_person_inbox_page(
  p_kind text DEFAULT 'message', p_offset integer DEFAULT 0, p_limit integer DEFAULT 50,
  p_unread boolean DEFAULT false, p_search text DEFAULT NULL,
  p_entity_type text DEFAULT NULL, p_entity_id text DEFAULT NULL, p_important_only boolean DEFAULT false
) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
  WITH owned AS (
    SELECT m.id, m.subject AS title, m.body, m."readAt", m."createdAt", m."senderPersonId",
      m."relatedEntityType", m."relatedEntityId", m."isImportant"
    FROM public."Message" m WHERE p_kind = 'message'
      AND m."organizationId" = public.current_app_organization_id() AND m."recipientPersonId" = public.current_app_person_id()
    UNION ALL
    SELECT n.id, n.title, n.body, n."readAt", n."createdAt", NULL::text,
      n."relatedEntityType", n."relatedEntityId", n."isImportant"
    FROM public."Notification" n WHERE p_kind = 'notification'
      AND n."organizationId" = public.current_app_organization_id() AND n."personId" = public.current_app_person_id()
  ), filtered AS (
    SELECT * FROM owned WHERE (NOT coalesce(p_unread, false) OR "readAt" IS NULL)
      AND (NOT coalesce(p_important_only, false) OR "isImportant")
      AND (NULLIF(btrim(p_search), '') IS NULL OR strpos(lower(title || E'\n' || body), lower(left(btrim(p_search), 120))) > 0)
      AND (NULLIF(p_entity_type, '') IS NULL OR "relatedEntityType" = p_entity_type)
      AND (NULLIF(p_entity_id, '') IS NULL OR "relatedEntityId" = p_entity_id)
  ), page AS (
    SELECT * FROM filtered ORDER BY "createdAt" DESC, id DESC
    OFFSET greatest(coalesce(p_offset, 0), 0) LIMIT least(greatest(coalesce(p_limit, 50), 1), 50)
  ) SELECT jsonb_build_object('items', coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY "createdAt" DESC, id DESC) FROM page), '[]'::jsonb),
    'total', (SELECT count(*) FROM filtered));
$function$;
REVOKE ALL ON FUNCTION public.current_person_inbox_page(text,integer,integer,boolean,text,text,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_inbox_page(text,integer,integer,boolean,text,text,text,boolean) TO authenticated;

-- A stored reference is never enough to grant a link. Resolve only an entity
-- the current person can actually open; historical unlinked items remain so.
CREATE FUNCTION public.current_person_inbox_context(p_entity_type text, p_entity_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp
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
        AND c."startDate" <= CURRENT_DATE AND (c."endDate" IS NULL OR c."endDate" >= CURRENT_DATE)
        AND (c."terminationEffectiveDate" IS NULL OR c."terminationEffectiveDate" >= CURRENT_DATE)
        AND EXISTS (SELECT 1 FROM public."ContractParty" cp WHERE cp."contractId" = c.id AND cp."personId" = v_person AND cp.role IN ('TENANT','CO_TENANT'))
      ORDER BY c."createdAt" DESC, c.id LIMIT 1;
  END IF;
  RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.current_person_inbox_context(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_inbox_context(text,text) TO authenticated;

-- Preserve the canonical command and its service-only/idempotent outer flow.
CREATE OR REPLACE FUNCTION public.add_shared_maintenance_reply(
  p_organization_id text, p_request_id text, p_actor_user_id text, p_person_id text,
  p_author_name text, p_body text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_request public."MaintenanceRequest"%ROWTYPE;
BEGIN
  PERFORM public.assert_service_role();
  IF NULLIF(trim(p_body), '') IS NULL OR length(p_body) > 4000 THEN
    RAISE EXCEPTION 'maintenance_reply_invalid' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."User" u WHERE u.id = p_actor_user_id
    AND u."organizationId" = p_organization_id AND u."isActive"
    AND (p_person_id IS NULL OR u."personId" = p_person_id)) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_request FROM public."MaintenanceRequest"
  WHERE "organizationId" = p_organization_id AND id = p_request_id
    AND (p_person_id IS NULL OR "personId" = p_person_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'maintenance_request_not_found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public."MaintenanceComment" ("requestId", "authorUserId", "authorPersonId", "authorName", body, "isInternal")
    VALUES (p_request_id, p_actor_user_id, p_person_id, p_author_name, trim(p_body), false);
  IF p_person_id IS NULL AND v_request."personId" IS NOT NULL THEN
    INSERT INTO public."Notification" ("organizationId", "personId", "eventType", title, body, "relatedEntityType", "relatedEntityId")
      VALUES (p_organization_id, v_request."personId", 'maintenance_reply',
        'Nytt meddelande i felanmälan #' || v_request."requestNumber",
        'Öppna felanmälan på Mina sidor för att läsa meddelandet.', 'maintenance_request', p_request_id);
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.add_shared_maintenance_reply(text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_shared_maintenance_reply(text,text,text,text,text,text) TO service_role;

-- Keep one canonical document access predicate, adding safe grouping metadata
-- and descending version order inside each contract/title/type series.
CREATE OR REPLACE FUNCTION public.current_person_document_catalog_page(
  p_document_id text DEFAULT NULL,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 50,
  p_type text DEFAULT NULL,
  p_search text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  WITH actor AS (
    SELECT public.current_app_person_id() AS person_id,
           public.current_app_organization_id() AS organization_id
  ), visible AS (
    SELECT d."id", d."createdAt", d."title", d."type", d."version", coalesce(c.id, '') AS group_id, jsonb_build_object(
      'id', d."id", 'title', d."title", 'type', d."type",
      'version', d."version", 'signStatus', d."signStatus", 'createdAt', d."createdAt",
      'contract', CASE WHEN c."id" IS NOT NULL THEN jsonb_build_object('id', c.id, 'contractNumber', c."contractNumber", 'address', u.address, 'city', u.city) END,
      'hasFile', d."storageBucket" IS NOT NULL
    ) || CASE WHEN p_document_id IS NOT NULL THEN jsonb_build_object(
      'organizationId', d."organizationId", 'personId', d."personId", 'contractId', d."contractId",
      'applicationId', d."applicationId", 'maintenanceRequestId', d."maintenanceRequestId",
      'storageBucket', d."storageBucket", 'storageKey', d."storageKey", 'mimeType', d."mimeType"
    ) ELSE '{}'::jsonb END AS payload
    FROM public."Document" d
    CROSS JOIN actor
    LEFT JOIN public."Contract" c ON c."id" = d."contractId" AND c."organizationId" = d."organizationId"
      AND EXISTS (SELECT 1 FROM public."ContractParty" cp WHERE cp."contractId" = c.id AND cp."personId" = actor.person_id)
    LEFT JOIN public."Unit" u ON u.id = c."unitId" AND u."organizationId" = actor.organization_id
    WHERE d."organizationId" = actor.organization_id
      AND d."archivedAt" IS NULL
      AND (p_document_id IS NULL OR d."id" = p_document_id)
      AND (NULLIF(p_type, '') IS NULL OR d."type"::text = p_type)
      AND (NULLIF(btrim(p_search), '') IS NULL
        OR strpos(lower(d."title"), lower(left(btrim(p_search), 120))) > 0
        OR strpos(lower(coalesce(c."contractNumber", '')), lower(left(btrim(p_search), 120))) > 0)
      AND (
        d."personId" = actor.person_id
        OR EXISTS (
          SELECT 1 FROM public."ApplicationMember" am
          JOIN public."Application" a ON a."id" = am."applicationId"
          WHERE a."id" = d."applicationId" AND a."organizationId" = actor.organization_id
            AND am."personId" = actor.person_id
        )
        OR EXISTS (
          SELECT 1 FROM public."ContractParty" cp
          WHERE cp."contractId" = c."id" AND cp."personId" = actor.person_id
        )
        OR EXISTS (
          SELECT 1 FROM public."MaintenanceRequest" mr
          WHERE mr."id" = d."maintenanceRequestId" AND mr."organizationId" = actor.organization_id
            AND mr."personId" = actor.person_id
        )
      )
  ), grouped AS (
    SELECT *, max("createdAt") OVER (PARTITION BY group_id) AS group_updated FROM visible
  ), page AS (
    SELECT * FROM grouped
    ORDER BY group_updated DESC, group_id, title, type, version DESC, "createdAt" DESC, id
    OFFSET greatest(coalesce(p_offset, 0), 0)
    LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
  )
  SELECT jsonb_build_object(
    'items', coalesce((SELECT jsonb_agg(payload ORDER BY group_updated DESC, group_id, title, type, version DESC, "createdAt" DESC, id) FROM page), '[]'::jsonb),
    'total', (SELECT count(*) FROM visible)
  );
$function$;


CREATE FUNCTION public.current_contractor_work_order_calendar(
  p_month date, p_day date DEFAULT NULL, p_offset integer DEFAULT 0, p_limit integer DEFAULT 50
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_org text := public.current_app_organization_id(); v_user text := public.current_app_user_id(); v_supplier text; v_result jsonb;
BEGIN
  SELECT u."supplierId" INTO v_supplier FROM public."User" u
    JOIN public."Supplier" s ON s.id = u."supplierId" AND s."organizationId" = v_org AND s."isActive"
    WHERE u.id = v_user AND u."organizationId" = v_org AND u."isActive"
      AND EXISTS (SELECT 1 FROM public."UserRole" ur JOIN public."Role" r ON r.id = ur."roleId"
        WHERE ur."userId" = u.id AND r.slug = 'contractor' AND (r."organizationId" IS NULL OR r."organizationId" = v_org));
  IF v_supplier IS NULL THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501'; END IF;
  IF p_month IS NULL OR NOT isfinite(p_month) OR p_month < DATE '1900-01-01' OR p_month > DATE '9998-12-01'
    OR extract(day FROM p_month) <> 1 OR p_offset IS NULL OR p_offset < 0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
    OR (p_day IS NOT NULL AND (p_day < p_month OR p_day >= p_month + INTERVAL '1 month')) THEN
    RAISE EXCEPTION 'invalid_calendar_period' USING ERRCODE = '22023';
  END IF;
  WITH scheduled AS (
    SELECT w.id, w."orderNumber", w.title, w.status, w."scheduledAt",
      ((w."scheduledAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Stockholm')::date AS day
    FROM public."WorkOrder" w WHERE w."organizationId" = v_org AND w."supplierId" = v_supplier
      AND w.status NOT IN ('REJECTED','CANCELLED')
      AND w."scheduledAt" >= ((p_month::timestamp AT TIME ZONE 'Europe/Stockholm') AT TIME ZONE 'UTC')
      AND w."scheduledAt" < (((p_month + INTERVAL '1 month') AT TIME ZONE 'Europe/Stockholm') AT TIME ZONE 'UTC')
  ), selected AS (
    SELECT * FROM scheduled WHERE p_day IS NULL OR day = p_day
  ), page AS (
    SELECT * FROM selected ORDER BY "scheduledAt", id OFFSET p_offset LIMIT p_limit
  ), counts AS (SELECT day, count(*) AS count FROM scheduled GROUP BY day)
  SELECT jsonb_build_object('items', coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY "scheduledAt", id) FROM page), '[]'::jsonb),
    'total', (SELECT count(*) FROM selected), 'days', coalesce((SELECT jsonb_object_agg(day::text, count) FROM counts), '{}'::jsonb)) INTO v_result;
  RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.current_contractor_work_order_calendar(date,date,integer,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_contractor_work_order_calendar(date,date,integer,integer) TO authenticated;

COMMIT;
