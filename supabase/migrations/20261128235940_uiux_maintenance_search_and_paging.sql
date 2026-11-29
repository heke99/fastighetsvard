BEGIN;

-- Extend the canonical paged staff read; authorization, per-user unread
-- receipts and service-date state are retained from the accepted O command.
CREATE OR REPLACE FUNCTION public.current_staff_maintenance_queue(
  p_filters jsonb DEFAULT '{}'::jsonb, p_offset integer DEFAULT 0, p_limit integer DEFAULT 50
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_user text := public.current_app_user_id();
  v_today date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date;
  v_result jsonb;
  v_protected boolean;
  v_sort text := CASE WHEN p_filters->>'sort' IN ('urgent','oldest','newest') THEN p_filters->>'sort'
    WHEN p_filters->>'oldest' = 'true' THEN 'legacy_oldest' ELSE 'legacy_newest' END;
BEGIN
  IF v_org IS NULL OR v_user IS NULL OR NOT public.app_has_permission('maintenance:read') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_filters) IS DISTINCT FROM 'object' OR p_offset IS NULL OR p_offset < 0
    OR p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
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
        r."requestNumber"::text = regexp_replace(btrim(p_filters->>'search'), '^#', '')
        OR strpos(lower(r.title), lower(left(btrim(p_filters->>'search'), 120))) > 0
        OR EXISTS (SELECT 1 FROM public."Unit" unit WHERE unit.id=r."unitId" AND unit."organizationId"=v_org
          AND strpos(lower(concat_ws(' ',unit.address,unit.city,unit."unitNumber")),lower(left(btrim(p_filters->>'search'),120)))>0)
        OR EXISTS (SELECT 1 FROM public."Property" property WHERE property.id=r."propertyId" AND property."organizationId"=v_org
          AND strpos(lower(concat_ws(' ',property.name,property.address,property.city)),lower(left(btrim(p_filters->>'search'),120)))>0)
        OR EXISTS (SELECT 1 FROM public."Person" person WHERE person.id=r."personId" AND person."organizationId"=v_org
          AND NOT person."protectedIdentity" AND person."gdprAnonymizedAt" IS NULL
          AND strpos(lower(concat_ws(' ',person."firstName",person."lastName")),lower(left(btrim(p_filters->>'search'),120)))>0))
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
    -- The legacy boolean has always kept emergency cases ahead of the date
    -- order. Explicit UI sort choices deliberately select a distinct mode.
    SELECT * FROM visible ORDER BY CASE WHEN v_sort IN ('legacy_oldest','legacy_newest') THEN CASE WHEN "isEmergency" THEN 0 ELSE 1 END END,
      CASE WHEN v_sort='urgent' THEN CASE WHEN "isEmergency" OR priority='URGENT' THEN 0 WHEN priority='HIGH' THEN 1 WHEN priority='NORMAL' THEN 2 ELSE 3 END END,
      CASE WHEN v_sort IN ('oldest','legacy_oldest') THEN "createdAt" END ASC,
      CASE WHEN v_sort NOT IN ('oldest','legacy_oldest') THEN "createdAt" END DESC, id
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
    ) ORDER BY CASE WHEN v_sort IN ('legacy_oldest','legacy_newest') THEN CASE WHEN r."isEmergency" THEN 0 ELSE 1 END END,
      CASE WHEN v_sort='urgent' THEN CASE WHEN r."isEmergency" OR r.priority='URGENT' THEN 0 WHEN r.priority='HIGH' THEN 1 WHEN r.priority='NORMAL' THEN 2 ELSE 3 END END,
      CASE WHEN v_sort IN ('oldest','legacy_oldest') THEN r."createdAt" END ASC,
      CASE WHEN v_sort NOT IN ('oldest','legacy_oldest') THEN r."createdAt" END DESC, r.id)
    FROM page r
  ), '[]'::jsonb)) INTO v_result;
  RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.current_staff_maintenance_queue(jsonb,integer,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_staff_maintenance_queue(jsonb,integer,integer) TO authenticated;

COMMIT;
