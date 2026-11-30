BEGIN;

-- Separate guest contact details from authenticated people, contracts and work orders.
CREATE TABLE public."PublicIntake" (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "organizationId" text NOT NULL REFERENCES public."Organization"(id),
  "brandId" text NOT NULL REFERENCES public."Brand"(id),
  "operationId" uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('maintenance','interest')),
  "requestHash" text NOT NULL,
  "maintenanceRequestId" text UNIQUE REFERENCES public."MaintenanceRequest"(id) ON DELETE CASCADE,
  "listingId" text REFERENCES public."Listing"(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 150),
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  phone text NOT NULL CHECK (char_length(phone) BETWEEN 5 AND 40),
  address text,
  city text NOT NULL CHECK (char_length(city) BETWEEN 1 AND 100),
  "apartmentNumber" text,
  "commonArea" boolean NOT NULL DEFAULT false,
  "requestedMasterKey" boolean,
  "masterKeyVerified" boolean NOT NULL DEFAULT false,
  "needsLinking" boolean NOT NULL DEFAULT false,
  rooms text,
  "maxRent" integer CHECK ("maxRent" BETWEEN 0 AND 1000000),
  "moveIn" text,
  "householdSize" integer CHECK ("householdSize" BETWEEN 1 AND 30),
  wishes text,
  status text NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','CONTACTED','VIEWING','ARCHIVED')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 4000),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("brandId","operationId"),
  CHECK ((kind='maintenance' AND "maintenanceRequestId" IS NOT NULL AND "requestedMasterKey" IS NOT NULL AND address IS NOT NULL) OR (kind='interest' AND "maintenanceRequestId" IS NULL AND "requestedMasterKey" IS NULL))
);
ALTER TABLE public."PublicIntake" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."PublicIntake" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public."PublicIntake" TO service_role;
GRANT SELECT ON public."PublicIntake" TO authenticated;
GRANT UPDATE(status,note,"updatedAt") ON public."PublicIntake" TO authenticated;
CREATE POLICY public_intake_staff_read ON public."PublicIntake" FOR SELECT TO authenticated USING (
  "organizationId"=public.current_app_organization_id() AND
  ((kind='maintenance' AND public.app_has_permission('maintenance:read')) OR
   (kind='interest' AND public.app_has_permission('applications:read')))
);
CREATE POLICY public_intake_interest_update ON public."PublicIntake" FOR UPDATE TO authenticated
  USING ("organizationId"=public.current_app_organization_id() AND kind='interest' AND public.app_has_permission('applications:update'))
  WITH CHECK ("organizationId"=public.current_app_organization_id() AND kind='interest' AND public.app_has_permission('applications:update'));
CREATE INDEX public_intake_staff_queue ON public."PublicIntake" ("organizationId",kind,status,"createdAt" DESC,id);
CREATE INDEX public_intake_staff_all ON public."PublicIntake" ("organizationId",kind,"createdAt" DESC,id);

-- Only the trusted application server can call this transactional command.
CREATE FUNCTION public.submit_public_intake(p_brand_slug text,p_operation_id uuid,p_kind text,p_payload jsonb,p_request_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  b public."Brand"%ROWTYPE;
  existing public."PublicIntake"%ROWTYPE;
  v_id text := gen_random_uuid()::text;
  v_result jsonb;
  v_request_id text;
  v_property_id text;
  v_unit_id text;
  v_listing_id text;
  v_candidates text[];
  v_name text := trim(p_payload->>'name');
  v_email text := lower(trim(p_payload->>'email'));
  v_phone text := trim(p_payload->>'phone');
  v_city text := trim(p_payload->>'city');
  v_address text := trim(p_payload->>'address');
  v_apartment text := nullif(trim(p_payload->>'apartmentNumber'),'');
  v_common boolean := coalesce(p_payload->>'commonArea','false')='true';
  v_key boolean;
  v_needs_linking boolean := false;
BEGIN
  PERFORM public.assert_service_role();
  IF p_kind NOT IN ('maintenance','interest') OR p_operation_id IS NULL OR p_request_hash IS NULL
    OR p_request_hash !~ '^[a-f0-9]{64}$' OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR coalesce(char_length(v_name),0) NOT BETWEEN 2 AND 150
    OR coalesce(char_length(v_email),0) NOT BETWEEN 3 AND 254 OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    OR coalesce(char_length(v_phone),0) NOT BETWEEN 5 AND 40 OR v_phone !~ '^[+0-9() .-]+$'
    OR coalesce(char_length(v_city),0) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid_public_intake' USING ERRCODE='22023'; END IF;
  SELECT * INTO STRICT b FROM public."Brand" WHERE slug=p_brand_slug AND status='ACTIVE';
  PERFORM pg_advisory_xact_lock(hashtextextended(b.id || ':' || p_operation_id::text,0));
  SELECT * INTO existing FROM public."PublicIntake" WHERE "brandId"=b.id AND "operationId"=p_operation_id;
  IF FOUND THEN
    IF existing."requestHash"<>p_request_hash OR existing.kind<>p_kind THEN RAISE EXCEPTION 'public_intake_conflict' USING ERRCODE='PT409'; END IF;
    IF existing.kind='maintenance' THEN
      SELECT jsonb_build_object('id',existing.id,'requestNumber',r."requestNumber") INTO v_result FROM public."MaintenanceRequest" r WHERE r.id=existing."maintenanceRequestId";
    ELSE v_result := jsonb_build_object('id',existing.id); END IF;
    RETURN v_result;
  END IF;
  IF p_kind='maintenance' THEN
    IF coalesce(char_length(v_address),0) NOT BETWEEN 2 AND 200 OR coalesce(char_length(p_payload->>'description'),0) NOT BETWEEN 10 AND 4000
      OR (NOT v_common AND coalesce(char_length(v_apartment),0) NOT BETWEEN 1 AND 40)
      OR coalesce(p_payload->>'masterKey','') NOT IN ('yes','no') THEN RAISE EXCEPTION 'invalid_maintenance_intake' USING ERRCODE='22023'; END IF;
    v_key := p_payload->>'masterKey'='yes';
    -- Match exact normalized address and city; never guess from a partial match.
    SELECT array_agg(DISTINCT p.id) INTO v_candidates FROM public."Property" p
      WHERE p."organizationId"=b."organizationId" AND p."brandId"=b.id AND p.status IN ('ACTIVE','UNDER_RENOVATION')
        AND (lower(trim(p.address))=lower(v_address) AND lower(trim(p.city))=lower(v_city)
          OR EXISTS (SELECT 1 FROM public."Unit" u WHERE u."propertyId"=p.id AND u."organizationId"=b."organizationId"
            AND u.status<>'ARCHIVED' AND lower(trim(u.address))=lower(v_address) AND lower(trim(u.city))=lower(v_city)));
    IF cardinality(v_candidates)=1 THEN v_property_id := v_candidates[1]; END IF;
    IF NOT v_common AND v_property_id IS NOT NULL THEN
      SELECT array_agg(DISTINCT u.id) INTO v_candidates FROM public."Unit" u WHERE u."organizationId"=b."organizationId" AND u."propertyId"=v_property_id
        AND u.status<>'ARCHIVED' AND lower(trim(u.address))=lower(v_address) AND lower(trim(u.city))=lower(v_city)
        AND (lower(trim(u."apartmentNumber"))=lower(v_apartment) OR lower(trim(u."unitNumber"))=lower(v_apartment))
        AND u.type IN ('APARTMENT','STUDENT','SHORT_TERM','COMMERCIAL','OFFICE','RETAIL','WAREHOUSE');
      IF cardinality(v_candidates)=1 THEN v_unit_id := v_candidates[1]; END IF;
    END IF;
    v_needs_linking := v_property_id IS NULL OR (NOT v_common AND v_unit_id IS NULL);
    -- Existing counter, status history, audit and internal mail trigger are retained.
    v_result := public.create_maintenance_request(b."organizationId",v_property_id,v_unit_id,NULL,'Övrigt',NULL,NULL,
      'Felanmälan från webbplatsen',p_payload->>'description','NORMAL',NULL,NULL,NULL,false,false,false,NULL);
    v_request_id := v_result->>'id';
    INSERT INTO public."PublicIntake"(id,"organizationId","brandId","operationId",kind,"requestHash","maintenanceRequestId",name,email,phone,address,city,"apartmentNumber","commonArea","requestedMasterKey","needsLinking")
      VALUES(v_id,b."organizationId",b.id,p_operation_id,p_kind,p_request_hash,v_request_id,v_name,v_email,v_phone,v_address,v_city,CASE WHEN v_common THEN NULL ELSE v_apartment END,v_common,v_key,v_needs_linking);
    PERFORM public.enqueue_outbox_event(b."organizationId",'maintenance.mail.receipt','maintenance_request',v_request_id,v_email,'{}'::jsonb,'maintenance/mail/receipt/'||v_request_id);
    RETURN jsonb_build_object('id',v_id,'requestNumber',v_result->>'requestNumber');
  ELSE
    IF v_city NOT IN ('Vadstena','Skänninge','Boxholm','Valfri ort') OR coalesce(p_payload->>'rooms','') NOT IN ('','1','2','3','4','5+') OR coalesce(char_length(p_payload->>'wishes'),0)>2000
      OR coalesce(char_length(p_payload->>'moveIn'),0)>40 THEN RAISE EXCEPTION 'invalid_interest_intake' USING ERRCODE='22023'; END IF;
    IF nullif(p_payload->>'listingSlug','') IS NOT NULL THEN
      SELECT id INTO v_listing_id FROM public.published_listing_catalog WHERE "brandSlug"=b.slug AND slug=p_payload->>'listingSlug' AND category='RENTAL';
      IF v_listing_id IS NULL THEN RAISE EXCEPTION 'invalid_interest_listing' USING ERRCODE='22023'; END IF;
    END IF;
    INSERT INTO public."PublicIntake"(id,"organizationId","brandId","operationId",kind,"requestHash","listingId",name,email,phone,city,rooms,"maxRent","moveIn","householdSize",wishes)
      VALUES(v_id,b."organizationId",b.id,p_operation_id,p_kind,p_request_hash,v_listing_id,v_name,v_email,v_phone,v_city,nullif(p_payload->>'rooms',''),nullif(p_payload->>'maxRent','')::integer,nullif(p_payload->>'moveIn',''),nullif(p_payload->>'householdSize','')::integer,nullif(p_payload->>'wishes',''));
    PERFORM public.enqueue_outbox_event(b."organizationId",'interest.mail.internal','public_intake',v_id,NULL,'{}'::jsonb,'interest/mail/internal/'||v_id);
    PERFORM public.enqueue_outbox_event(b."organizationId",'interest.mail.receipt','public_intake',v_id,v_email,'{}'::jsonb,'interest/mail/receipt/'||v_id);
    RETURN jsonb_build_object('id',v_id);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_public_intake(text,uuid,text,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.submit_public_intake(text,uuid,text,jsonb,text) TO service_role;

-- Existing delivery worker leases and retry behavior are reused.
CREATE OR REPLACE FUNCTION public.claim_maintenance_mail(p_worker_id text, p_limit integer DEFAULT 10)
RETURNS SETOF public."OutboxEvent"
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  RETURN QUERY
  WITH picked AS (
    SELECT "id" FROM public."OutboxEvent"
    WHERE "eventType" IN ('maintenance.mail.internal', 'maintenance.mail.receipt', 'interest.mail.internal', 'interest.mail.receipt')
      AND (("status" IN ('PENDING', 'FAILED') AND "nextAttemptAt" <= CURRENT_TIMESTAMP)
        OR ("status" = 'PROCESSING' AND "leaseExpiresAt" <= CURRENT_TIMESTAMP))
    ORDER BY "nextAttemptAt", "createdAt", "id"
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 10), 10))
  )
  UPDATE public."OutboxEvent" o
  SET "status" = 'PROCESSING',
      "claimedAt" = CURRENT_TIMESTAMP,
      "claimedBy" = p_worker_id,
      "leaseExpiresAt" = CURRENT_TIMESTAMP + interval '2 minutes',
      "attemptCount" = o."attemptCount" + 1
  FROM picked WHERE o."id" = picked."id"
  RETURNING o.*;
END
$function$;
CREATE INDEX public_intake_mail_due ON public."OutboxEvent" ("nextAttemptAt","createdAt",id) WHERE "eventType" IN ('interest.mail.internal','interest.mail.receipt') AND status IN ('PENDING','FAILED','PROCESSING');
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
      'contactPhone', CASE WHEN r."personId" IS NULL OR EXISTS (SELECT 1 FROM public."Person" person
        WHERE person.id = r."personId" AND person."organizationId" = v_org AND NOT person."protectedIdentity") THEN r."contactPhone" END,
      'preferredTime', r."preferredTime", 'masterKeyAllowed', r."masterKeyAllowed", 'petsInHome', r."petsInHome", 'isEmergency', r."isEmergency",
      'createdAt', r."createdAt", 'updatedAt', r."updatedAt", 'serviceDueDate', r."serviceDueDate", 'serviceDueVersion', r."serviceDueVersion",
      'serviceDueState', CASE WHEN r."serviceDueDate" IS NULL THEN 'none' WHEN r.status IN ('CLOSED', 'REJECTED') THEN 'closed'
        WHEN r."serviceDueDate" < v_today THEN 'overdue' WHEN r."serviceDueDate" = v_today THEN 'today' ELSE 'upcoming' END,
      'guest', (SELECT jsonb_build_object('name',g.name,'email',g.email,'phone',g.phone,'address',g.address,'city',g.city,'apartmentNumber',g."apartmentNumber",'commonArea',g."commonArea",'requestedMasterKey',g."requestedMasterKey",'needsLinking',g."needsLinking") FROM public."PublicIntake" g WHERE g."maintenanceRequestId"=r.id AND g."organizationId"=v_org),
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
CREATE OR REPLACE FUNCTION public.acknowledge_current_staff_maintenance(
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
  IF p_initial_snapshot IS NOT NULL AND (v_request."personId" IS NOT NULL OR EXISTS (SELECT 1 FROM public."PublicIntake" g WHERE g."maintenanceRequestId"=v_request.id AND g."organizationId"=v_org)) THEN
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
COMMIT;
