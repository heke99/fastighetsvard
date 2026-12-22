BEGIN;
SET LOCAL lock_timeout = '4s';

-- K100. Use the existing organization-wide maintenance boundary. A custom role
-- with the same name or a property-only assignment cannot own this queue.
CREATE FUNCTION public.maintenance_follow_up_managers(p_org text)
RETURNS SETOF text LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $owners$
  SELECT u.id FROM public."User" u
  JOIN public."UserRole" ur ON ur."userId"=u.id AND ur."propertyId" IS NULL
  JOIN public."Role" role ON role.id=ur."roleId" AND role."organizationId" IS NULL
    AND role."isSystem" AND role.slug='property-manager'
  WHERE u."organizationId"=p_org AND u."isActive"
    AND EXISTS (SELECT 1 FROM public."RolePermission" rp WHERE rp."roleId"=role.id
      AND rp.permission IN ('*','maintenance:*','maintenance:read'))
    AND EXISTS (SELECT 1 FROM public."RolePermission" rp WHERE rp."roleId"=role.id
      AND rp.permission IN ('*','maintenance:*','maintenance:update'));
$owners$;
REVOKE ALL ON FUNCTION public.maintenance_follow_up_managers(text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.add_shared_maintenance_reply_once(
  p_organization_id text, p_request_id text, p_actor_user_id text, p_person_id text,
  p_author_name text, p_body text, p_operation_id text, p_request_follow_up boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_claim record;
  v_status public."MaintenanceStatus";
  v_response jsonb := '{"saved":true,"followUp":true}'::jsonb;
BEGIN
  PERFORM public.assert_service_role();
  IF p_request_follow_up IS NOT TRUE OR p_person_id IS NULL OR p_operation_id IS NULL
    OR p_operation_id !~ '^[0-9a-fA-F-]{36}$' OR nullif(btrim(p_body),'') IS NULL OR length(p_body)>4000
    THEN RAISE EXCEPTION 'maintenance_reply_invalid' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public."User" u WHERE u.id=p_actor_user_id AND u."organizationId"=p_organization_id
      AND u."isActive" AND u."personId"=p_person_id)
    THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_claim FROM public.claim_idempotent_operation(
    p_organization_id, 'user', p_actor_user_id, 'maintenance_shared_reply', p_operation_id,
    encode(digest(convert_to(jsonb_build_array(p_request_id,p_person_id,btrim(p_body),true)::text,'UTF8'),'sha256'),'hex'),120);
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;
  SELECT status INTO v_status FROM public."MaintenanceRequest" WHERE id=p_request_id
    AND "organizationId"=p_organization_id AND "personId"=p_person_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'maintenance_request_not_found' USING ERRCODE='P0002'; END IF;
  IF v_status NOT IN ('CLOSED','REJECTED') THEN RAISE EXCEPTION 'maintenance_request_open' USING ERRCODE='PT409'; END IF;
  IF NOT EXISTS (SELECT FROM public.maintenance_follow_up_managers(p_organization_id)) THEN
    RAISE EXCEPTION 'maintenance_follow_up_unstaffed' USING ERRCODE='PT409';
  END IF;
  PERFORM public.add_shared_maintenance_reply(p_organization_id,p_request_id,p_actor_user_id,p_person_id,p_author_name,p_body);
  UPDATE public."MaintenanceRequest" SET "followUpRequestedAt"=CURRENT_TIMESTAMP
    WHERE id=p_request_id AND "followUpRequestedAt" IS NULL;
  INSERT INTO public."AuditEvent" ("organizationId","userId","actorType","actorId",action,"entityType","entityId")
    VALUES (p_organization_id,p_actor_user_id,'user',p_actor_user_id,'maintenance_follow_up_requested','maintenance_request',p_request_id);
  PERFORM public.complete_idempotent_operation(v_claim."recordId",200,v_response);
  RETURN v_response;
END;
$function$;
REVOKE ALL ON FUNCTION public.add_shared_maintenance_reply_once(text,text,text,text,text,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.add_shared_maintenance_reply_once(text,text,text,text,text,text,text,boolean) TO service_role;

-- Preserve the scoped queue and personal unread semantics, including access audits.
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
  IF p_filters->>'status'='follow_up' AND NOT EXISTS (
    SELECT FROM public.maintenance_follow_up_managers(v_org) manager WHERE manager=v_user
  ) THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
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
        OR (p_filters->>'status' = 'follow_up' AND r."followUpRequestedAt" IS NOT NULL)
        OR (p_filters->>'status' = 'closed' AND r.status IN ('CLOSED', 'REJECTED'))
        OR (COALESCE(p_filters->>'status', 'open') = 'open' AND r.status NOT IN ('CLOSED', 'REJECTED')))
      AND (NULLIF(btrim(p_filters->>'search'), '') IS NULL OR
        r."requestNumber"::text = regexp_replace(btrim(p_filters->>'search'), '^#', '')
        OR strpos(lower(r.title), lower(left(btrim(p_filters->>'search'), 120))) > 0
        OR EXISTS (SELECT 1 FROM public."PublicIntake" g WHERE g."maintenanceRequestId"=r.id AND g."organizationId"=v_org AND strpos(lower(concat_ws(' ',g.name,g.address,g.city,g."apartmentNumber")),lower(left(btrim(p_filters->>'search'),120)))>0)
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
      CASE WHEN (r."personId" IS NOT NULL OR EXISTS (SELECT 1 FROM public."PublicIntake" g WHERE g."maintenanceRequestId"=r.id AND g."organizationId"=v_org)) AND NOT EXISTS (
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
      'room', r.room, 'discoveredAt', r."discoveredAt"::date,
      'contactPhone', CASE WHEN r."personId" IS NULL OR EXISTS (SELECT 1 FROM public."Person" person
        WHERE person.id = r."personId" AND person."organizationId" = v_org AND NOT person."protectedIdentity") THEN r."contactPhone" END,
      'preferredTime', r."preferredTime", 'masterKeyAllowed', r."masterKeyAllowed", 'petsInHome', r."petsInHome", 'isEmergency', r."isEmergency",
      'createdAt', r."createdAt", 'updatedAt', r."updatedAt", 'serviceDueDate', r."serviceDueDate", 'serviceDueVersion', r."serviceDueVersion",
      'serviceDueState', CASE WHEN r."serviceDueDate" IS NULL THEN 'none' WHEN r.status IN ('CLOSED', 'REJECTED') THEN 'closed'
        WHEN r."serviceDueDate" < v_today THEN 'overdue' WHEN r."serviceDueDate" = v_today THEN 'today' ELSE 'upcoming' END,
      'guest', (SELECT jsonb_build_object('name',g.name,'email',g.email,'phone',g.phone,'address',g.address,'city',g.city,'apartmentNumber',g."apartmentNumber",'commonArea',g."commonArea",'requestedMasterKey',g."requestedMasterKey",'needsLinking',g."needsLinking") FROM public."PublicIntake" g WHERE g."maintenanceRequestId"=r.id AND g."organizationId"=v_org),
      'followUpRequestedAt', r."followUpRequestedAt", 'unreadCount', r."unreadCount", 'initialSnapshot', r."initialSnapshot"
    ) ORDER BY CASE WHEN v_sort IN ('legacy_oldest','legacy_newest') THEN CASE WHEN r."isEmergency" THEN 0 ELSE 1 END END,
      CASE WHEN v_sort='urgent' THEN CASE WHEN r."isEmergency" OR r.priority='URGENT' THEN 0 WHEN r.priority='HIGH' THEN 1 WHEN r.priority='NORMAL' THEN 2 ELSE 3 END END,
      CASE WHEN v_sort IN ('oldest','legacy_oldest') THEN r."createdAt" END ASC,
      CASE WHEN v_sort NOT IN ('oldest','legacy_oldest') THEN r."createdAt" END DESC, r.id)
    FROM page r
  ), '[]'::jsonb)) INTO v_result;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.change_maintenance_status(
  p_organization_id text,
  p_request_id text,
  p_expected_status public."MaintenanceStatus",
  p_to_status public."MaintenanceStatus",
  p_comment text,
  p_actor_user_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_request public."MaintenanceRequest"%ROWTYPE;
  v_allowed boolean := false;
BEGIN
  SELECT * INTO v_request
  FROM public."MaintenanceRequest"
  WHERE "id" = p_request_id AND "organizationId" = p_organization_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'maintenance_request_not_found'; END IF;
  IF p_expected_status IS NOT NULL AND v_request."status" <> p_expected_status THEN
    RAISE EXCEPTION 'optimistic_lock_conflict';
  END IF;

  -- Check after taking the request lock so a newly requested follow-up cannot
  -- be cleared by a stale tab. Other transitions retain their existing rights.
  IF v_request."followUpRequestedAt" IS NOT NULL AND p_to_status='REOPENED'
     AND NOT EXISTS (SELECT FROM public.maintenance_follow_up_managers(p_organization_id) manager WHERE manager=p_actor_user_id)
  THEN RAISE EXCEPTION 'maintenance_follow_up_manager_required' USING ERRCODE='42501'; END IF;

  v_allowed := CASE v_request."status"
    WHEN 'RECEIVED' THEN p_to_status = ANY(ARRAY['CONFIRMED','REJECTED']::public."MaintenanceStatus"[])
    WHEN 'CONFIRMED' THEN p_to_status = ANY(ARRAY['ASSESSING','ASSIGNED','REJECTED']::public."MaintenanceStatus"[])
    WHEN 'ASSESSING' THEN p_to_status = ANY(ARRAY['NEEDS_INFO','ASSIGNED','REJECTED']::public."MaintenanceStatus"[])
    WHEN 'NEEDS_INFO' THEN p_to_status = ANY(ARRAY['ASSESSING','ASSIGNED','REJECTED']::public."MaintenanceStatus"[])
    WHEN 'ASSIGNED' THEN p_to_status = ANY(ARRAY['BOOKED','IN_PROGRESS','ASSESSING']::public."MaintenanceStatus"[])
    WHEN 'BOOKED' THEN p_to_status = ANY(ARRAY['IN_PROGRESS','ASSIGNED']::public."MaintenanceStatus"[])
    WHEN 'IN_PROGRESS' THEN p_to_status = ANY(ARRAY['WAITING_TENANT','WAITING_CONTRACTOR','WAITING_MATERIAL','DONE']::public."MaintenanceStatus"[])
    WHEN 'WAITING_TENANT' THEN p_to_status = ANY(ARRAY['IN_PROGRESS','DONE']::public."MaintenanceStatus"[])
    WHEN 'WAITING_CONTRACTOR' THEN p_to_status = ANY(ARRAY['IN_PROGRESS','DONE']::public."MaintenanceStatus"[])
    WHEN 'WAITING_MATERIAL' THEN p_to_status = ANY(ARRAY['IN_PROGRESS','DONE']::public."MaintenanceStatus"[])
    WHEN 'DONE' THEN p_to_status = ANY(ARRAY['QUALITY_CHECK','CLOSED','REOPENED']::public."MaintenanceStatus"[])
    WHEN 'QUALITY_CHECK' THEN p_to_status = ANY(ARRAY['CLOSED','REOPENED']::public."MaintenanceStatus"[])
    WHEN 'CLOSED' THEN p_to_status = 'REOPENED'
    WHEN 'REJECTED' THEN p_to_status = 'REOPENED'
    WHEN 'REOPENED' THEN p_to_status = ANY(ARRAY['ASSESSING','ASSIGNED','IN_PROGRESS']::public."MaintenanceStatus"[])
    ELSE false
  END;
  IF NOT v_allowed THEN RAISE EXCEPTION 'invalid_maintenance_transition'; END IF;

  UPDATE public."MaintenanceRequest"
  SET "status" = p_to_status,
      "closedAt" = CASE WHEN p_to_status = 'CLOSED' THEN CURRENT_TIMESTAMP WHEN p_to_status = 'REOPENED' THEN NULL ELSE "closedAt" END
  WHERE "id" = p_request_id;

  INSERT INTO public."MaintenanceStatusEvent" (
    "requestId", "fromStatus", "toStatus", "comment", "changedByUserId"
  ) VALUES (
    p_request_id, v_request."status", p_to_status, p_comment, p_actor_user_id
  );

  IF v_request."personId" IS NOT NULL AND p_to_status IN ('DONE', 'CLOSED') THEN
    INSERT INTO public."Notification" (
      "organizationId", "personId", "eventType", "title", "body"
    ) VALUES (
      p_organization_id, v_request."personId", 'maintenance_done',
      'Felanmälan #' || v_request."requestNumber" ||
        CASE WHEN p_to_status = 'DONE' THEN ' åtgärdad' ELSE ' stängd' END,
      'Ärendet "' || v_request."title" || '" har uppdaterats.'
    );
  END IF;

  PERFORM public.write_audit_event(
    p_organization_id, 'status_change', 'maintenance_request', p_request_id,
    jsonb_build_object('status', v_request."status"),
    jsonb_build_object('status', p_to_status),
    'user', p_actor_user_id
  );
  RETURN jsonb_build_object('id', p_request_id, 'status', p_to_status);
END
$function$;
NOTIFY pgrst, 'reload schema';
COMMIT;
