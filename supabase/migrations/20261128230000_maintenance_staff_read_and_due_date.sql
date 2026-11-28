BEGIN;

-- A manually chosen calendar target, independent of priority and work bookings.
-- Existing requests keep NULL; there is no inferred SLA or deadline backfill.
ALTER TABLE public."MaintenanceRequest"
  ADD COLUMN "serviceDueDate" date,
  ADD COLUMN "serviceDueVersion" integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT maintenance_service_due_version_nonnegative CHECK ("serviceDueVersion" >= 0);
CREATE INDEX maintenance_service_due_date ON public."MaintenanceRequest" ("organizationId", "serviceDueDate")
  WHERE "serviceDueDate" IS NOT NULL;

-- Only the canonical resident command supplies this provenance. Historical
-- comments with unknown provenance remain visible but are not guessed to be
-- resident replies from a display name or a user's later role/person links.
ALTER TABLE public."MaintenanceComment"
  ADD COLUMN "authorPersonId" text REFERENCES public."Person"(id) ON DELETE SET NULL;
CREATE INDEX maintenance_comment_author_person ON public."MaintenanceComment" ("authorPersonId")
  WHERE "authorPersonId" IS NOT NULL;
CREATE INDEX maintenance_resident_comments ON public."MaintenanceComment" ("requestId", id)
  WHERE NOT "isInternal" AND "authorPersonId" IS NOT NULL;

-- Personal receipts, not a team-wide acknowledgement. NULL commentId denotes
-- the original request text, whose exact displayed content hash is retained.
CREATE TABLE public."MaintenanceCommunicationRead" (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "organizationId" text NOT NULL REFERENCES public."Organization"(id) ON DELETE CASCADE,
  "requestId" text NOT NULL REFERENCES public."MaintenanceRequest"(id) ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES public."User"(id) ON DELETE CASCADE,
  "commentId" text REFERENCES public."MaintenanceComment"(id) ON DELETE CASCADE,
  "snapshotHash" text,
  "readAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT maintenance_communication_read_once UNIQUE NULLS NOT DISTINCT ("requestId", "userId", "commentId"),
  CONSTRAINT maintenance_communication_read_snapshot CHECK (
    ("commentId" IS NULL AND "snapshotHash" IS NOT NULL AND "snapshotHash" ~ '^[a-f0-9]{32}$')
    OR ("commentId" IS NOT NULL AND "snapshotHash" IS NULL)
  )
);
CREATE INDEX maintenance_communication_read_user ON public."MaintenanceCommunicationRead" ("userId");
CREATE INDEX maintenance_communication_read_comment ON public."MaintenanceCommunicationRead" ("commentId") WHERE "commentId" IS NOT NULL;
CREATE INDEX maintenance_communication_read_organization ON public."MaintenanceCommunicationRead" ("organizationId");
ALTER TABLE public."MaintenanceCommunicationRead" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."MaintenanceCommunicationRead" FROM PUBLIC, anon, authenticated, service_role;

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
    INSERT INTO public."Notification" ("organizationId", "personId", "eventType", title, body)
      VALUES (p_organization_id, v_request."personId", 'maintenance_reply',
        'Nytt meddelande i felanmälan #' || v_request."requestNumber",
        'Öppna felanmälan på Mina sidor för att läsa meddelandet.');
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.add_shared_maintenance_reply(text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_shared_maintenance_reply(text,text,text,text,text,text) TO service_role;

-- Filters, exact count and paging are inside one canonical read. No unbounded
-- list of request IDs is returned to the server or filtered after pagination.
CREATE FUNCTION public.current_staff_maintenance_queue(
  p_filters jsonb DEFAULT '{}'::jsonb, p_offset integer DEFAULT 0, p_limit integer DEFAULT 50
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_user text := public.current_app_user_id();
  v_today date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date;
  v_result jsonb;
  v_protected boolean;
BEGIN
  IF v_org IS NULL OR v_user IS NULL OR NOT public.app_has_permission('maintenance:read') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_filters) IS DISTINCT FROM 'object' OR p_offset IS NULL OR p_offset < 0
    OR p_limit IS NULL OR p_limit < 1 OR p_limit > 50 THEN
    RAISE EXCEPTION 'invalid_maintenance_page' USING ERRCODE = '22023';
  END IF;
  -- Direct RPC callers retain the person-card boundary and its required audit.
  -- This is an access audit only; queue reads never acknowledge communication.
  IF NULLIF(p_filters->>'personId', '') IS NOT NULL THEN
    IF NOT public.app_has_permission('persons:read') THEN
      RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
    END IF;
    SELECT person."protectedIdentity" INTO v_protected FROM public."Person" person
      WHERE person.id = p_filters->>'personId' AND person."organizationId" = v_org;
    IF NOT FOUND OR (v_protected AND NOT EXISTS (
      SELECT 1 FROM public."UserRole" ur JOIN public."Role" role ON role.id = ur."roleId"
      WHERE ur."userId" = v_user AND ur."propertyId" IS NULL AND role.slug = 'superadmin'
        AND role."organizationId" IS NULL AND role."isSystem"
    )) THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501'; END IF;
    IF v_protected THEN
      INSERT INTO public."AuditEvent" ("organizationId", "userId", "actorType", "actorId", action, "entityType", "entityId")
        VALUES (v_org, v_user, 'user', v_user, 'protected_person_view', 'person', p_filters->>'personId');
    END IF;
  END IF;
  WITH filtered AS (
    SELECT r.*, md5(jsonb_build_array(r."createdAt", r.title, r.description, r.category)::text) AS "initialSnapshot"
    FROM public."MaintenanceRequest" r
    WHERE r."organizationId" = v_org
      AND (NULLIF(p_filters->>'requestId', '') IS NULL OR r.id = p_filters->>'requestId')
      AND (NULLIF(p_filters->>'propertyId', '') IS NULL OR r."propertyId" = p_filters->>'propertyId')
      AND (NULLIF(p_filters->>'unitId', '') IS NULL OR r."unitId" = p_filters->>'unitId')
      AND (NULLIF(p_filters->>'personId', '') IS NULL OR r."personId" = p_filters->>'personId')
      AND (NULLIF(p_filters->>'exactStatus', '') IS NULL OR r.status::text = p_filters->>'exactStatus')
      AND (NULLIF(p_filters->>'priority', '') IS NULL OR r.priority::text = p_filters->>'priority')
      AND (NULLIF(p_filters->>'category', '') IS NULL OR r.category = p_filters->>'category')
      AND (COALESCE(p_filters->>'status', 'open') = 'all'
        OR (p_filters->>'status' = 'closed' AND r.status IN ('CLOSED', 'REJECTED'))
        OR (COALESCE(p_filters->>'status', 'open') = 'open' AND r.status NOT IN ('CLOSED', 'REJECTED')))
      AND (NULLIF(btrim(p_filters->>'search'), '') IS NULL OR
        CASE WHEN regexp_replace(btrim(p_filters->>'search'), '^#', '') ~ '^[0-9]{1,9}$'
          THEN r."requestNumber" = regexp_replace(btrim(p_filters->>'search'), '^#', '')::integer
          ELSE strpos(lower(r.title), lower(left(btrim(p_filters->>'search'), 120))) > 0 END)
      AND (COALESCE(p_filters->>'due', 'all') = 'all'
        OR (p_filters->>'due' = 'none' AND r."serviceDueDate" IS NULL)
        OR (p_filters->>'due' = 'set' AND r."serviceDueDate" IS NOT NULL)
        OR (p_filters->>'due' = 'upcoming' AND r."serviceDueDate" >= v_today AND r.status NOT IN ('CLOSED', 'REJECTED'))
        OR (p_filters->>'due' = 'overdue' AND r."serviceDueDate" < v_today AND r.status NOT IN ('CLOSED', 'REJECTED')))
  ), signals AS (
    SELECT r.*, (
      CASE WHEN r."personId" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public."MaintenanceCommunicationRead" receipt
        WHERE receipt."requestId" = r.id AND receipt."userId" = v_user AND receipt."commentId" IS NULL
          AND receipt."snapshotHash" = r."initialSnapshot"
      ) THEN 1 ELSE 0 END + (
        SELECT count(*) FROM public."MaintenanceComment" c
        WHERE c."requestId" = r.id AND NOT c."isInternal" AND c."authorPersonId" = r."personId"
          AND NOT EXISTS (SELECT 1 FROM public."MaintenanceCommunicationRead" receipt
            WHERE receipt."commentId" = c.id AND receipt."userId" = v_user AND receipt."requestId" = r.id)
      )
    ) AS "unreadCount"
    FROM filtered r
  ), visible AS (
    SELECT * FROM signals WHERE COALESCE(p_filters->>'unreadOnly', 'false') <> 'true' OR "unreadCount" > 0
  ), page AS (
    SELECT * FROM visible ORDER BY "isEmergency" DESC,
      CASE WHEN p_filters->>'oldest' = 'true' THEN "createdAt" END ASC,
      CASE WHEN COALESCE(p_filters->>'oldest', 'false') <> 'true' THEN "createdAt" END DESC, id
    OFFSET p_offset LIMIT p_limit
  )
  SELECT jsonb_build_object('total', (SELECT count(*) FROM visible), 'items', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', r.id, 'organizationId', r."organizationId", 'unitId', r."unitId", 'propertyId', r."propertyId", 'personId', r."personId",
      'requestNumber', r."requestNumber", 'status', r.status, 'priority', r.priority, 'category', r.category,
      'title', r.title, 'description', r.description,
      'contactPhone', CASE WHEN r."personId" IS NULL OR EXISTS (SELECT 1 FROM public."Person" person
        WHERE person.id = r."personId" AND person."organizationId" = v_org AND NOT person."protectedIdentity") THEN r."contactPhone" END,
      'preferredTime', r."preferredTime", 'masterKeyAllowed', r."masterKeyAllowed", 'petsInHome', r."petsInHome", 'isEmergency', r."isEmergency",
      'createdAt', r."createdAt", 'updatedAt', r."updatedAt", 'serviceDueDate', r."serviceDueDate", 'serviceDueVersion', r."serviceDueVersion",
      'serviceDueState', CASE WHEN r."serviceDueDate" IS NULL THEN 'none' WHEN r.status IN ('CLOSED', 'REJECTED') THEN 'closed'
        WHEN r."serviceDueDate" < v_today THEN 'overdue' WHEN r."serviceDueDate" = v_today THEN 'today' ELSE 'upcoming' END,
      'unreadCount', r."unreadCount", 'initialSnapshot', r."initialSnapshot"
    ) ORDER BY r."isEmergency" DESC,
      CASE WHEN p_filters->>'oldest' = 'true' THEN r."createdAt" END ASC,
      CASE WHEN COALESCE(p_filters->>'oldest', 'false') <> 'true' THEN r."createdAt" END DESC, r.id)
    FROM page r
  ), '[]'::jsonb)) INTO v_result;
  RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.current_staff_maintenance_queue(jsonb,integer,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_staff_maintenance_queue(jsonb,integer,integer) TO authenticated;

CREATE FUNCTION public.acknowledge_current_staff_maintenance(
  p_request_id text, p_comment_ids text[], p_initial_snapshot text DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_user text := public.current_app_user_id();
  v_request public."MaintenanceRequest"%ROWTYPE;
  v_count integer := 0;
  v_comments integer;
BEGIN
  IF v_org IS NULL OR v_user IS NULL OR NOT public.app_has_permission('maintenance:read') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF p_comment_ids IS NULL OR cardinality(p_comment_ids) > 50
    OR cardinality(p_comment_ids) <> (SELECT count(DISTINCT id) FROM unnest(p_comment_ids) AS ids(id)) THEN
    RAISE EXCEPTION 'invalid_maintenance_snapshot' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_request FROM public."MaintenanceRequest" WHERE id = p_request_id AND "organizationId" = v_org FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'maintenance_request_not_found' USING ERRCODE = 'P0002'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_comment_ids) AS ids(id) WHERE NOT EXISTS (
    SELECT 1 FROM public."MaintenanceComment" c WHERE c.id = ids.id AND c."requestId" = p_request_id AND NOT c."isInternal"
  )) THEN RAISE EXCEPTION 'invalid_maintenance_snapshot' USING ERRCODE = '42501'; END IF;
  IF p_initial_snapshot IS NOT NULL AND v_request."personId" IS NOT NULL THEN
    IF p_initial_snapshot IS DISTINCT FROM md5(jsonb_build_array(v_request."createdAt", v_request.title, v_request.description, v_request.category)::text) THEN
      RAISE EXCEPTION 'maintenance_snapshot_changed' USING ERRCODE = 'PT409';
    END IF;
    INSERT INTO public."MaintenanceCommunicationRead" ("organizationId", "requestId", "userId", "snapshotHash")
      VALUES (v_org, p_request_id, v_user, p_initial_snapshot)
      ON CONFLICT ON CONSTRAINT maintenance_communication_read_once DO UPDATE
        SET "snapshotHash" = EXCLUDED."snapshotHash", "readAt" = clock_timestamp()
        WHERE "MaintenanceCommunicationRead"."snapshotHash" IS DISTINCT FROM EXCLUDED."snapshotHash";
    GET DIAGNOSTICS v_count = ROW_COUNT;
  END IF;
  INSERT INTO public."MaintenanceCommunicationRead" ("organizationId", "requestId", "userId", "commentId")
    SELECT v_org, p_request_id, v_user, c.id FROM public."MaintenanceComment" c
    WHERE c.id = ANY(p_comment_ids) AND c."requestId" = p_request_id AND NOT c."isInternal"
      AND c."authorPersonId" = v_request."personId"
    ON CONFLICT ON CONSTRAINT maintenance_communication_read_once DO NOTHING;
  GET DIAGNOSTICS v_comments = ROW_COUNT;
  RETURN v_count + v_comments;
END;
$function$;
REVOKE ALL ON FUNCTION public.acknowledge_current_staff_maintenance(text,text[],text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.acknowledge_current_staff_maintenance(text,text[],text) TO authenticated;

CREATE FUNCTION public.set_current_staff_maintenance_due_date(
  p_request_id text, p_due_date date, p_expected_version integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_user text := public.current_app_user_id();
  v_request public."MaintenanceRequest"%ROWTYPE;
  v_version integer;
BEGIN
  IF v_org IS NULL OR v_user IS NULL OR NOT public.app_has_permission('maintenance:read')
    OR NOT public.app_has_permission('maintenance:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF p_expected_version IS NULL OR p_expected_version < 0
    OR (p_due_date IS NOT NULL AND (NOT isfinite(p_due_date) OR p_due_date < DATE '0001-01-01' OR p_due_date > DATE '9999-12-31')) THEN
    RAISE EXCEPTION 'invalid_service_due_date' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_request FROM public."MaintenanceRequest" WHERE id = p_request_id AND "organizationId" = v_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'maintenance_request_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_request."serviceDueVersion" <> p_expected_version THEN
    RAISE EXCEPTION 'maintenance_due_date_conflict' USING ERRCODE = 'PT409';
  END IF;
  IF v_request."serviceDueDate" IS NOT DISTINCT FROM p_due_date THEN
    RETURN jsonb_build_object('serviceDueDate', v_request."serviceDueDate", 'serviceDueVersion', v_request."serviceDueVersion");
  END IF;
  UPDATE public."MaintenanceRequest" SET "serviceDueDate" = p_due_date, "serviceDueVersion" = "serviceDueVersion" + 1
    WHERE id = p_request_id AND "organizationId" = v_org RETURNING "serviceDueVersion" INTO v_version;
  INSERT INTO public."AuditEvent" ("organizationId", "userId", "actorType", "actorId", action, "entityType", "entityId", "before", "after")
    VALUES (v_org, v_user, 'user', v_user, 'maintenance_service_due_date_changed', 'maintenance_request', p_request_id,
      jsonb_build_object('serviceDueDate', v_request."serviceDueDate", 'serviceDueVersion', v_request."serviceDueVersion"),
      jsonb_build_object('serviceDueDate', p_due_date, 'serviceDueVersion', v_version));
  RETURN jsonb_build_object('serviceDueDate', p_due_date, 'serviceDueVersion', v_version);
END;
$function$;
REVOKE ALL ON FUNCTION public.set_current_staff_maintenance_due_date(text,date,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_current_staff_maintenance_due_date(text,date,integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
