BEGIN;

-- Stage B: preserve legacy RPC signature during rolling release; new edit forms require expectedUpdatedAt.
CREATE OR REPLACE FUNCTION public.edit_listing_record(
  p_organization_id text, p_user_id text, p_record_type text, p_record_id text, p_values jsonb
) RETURNS boolean LANGUAGE plpgsql SET search_path = public, pg_temp
AS $function$
DECLARE
  v_before jsonb;
  v_updated_at timestamp without time zone;
  v_unit_id text;
BEGIN
  CASE p_record_type
    WHEN 'property' THEN
      SELECT jsonb_build_object('name', "name", 'address', "address", 'city', "city",
          'publiclyListed', "publiclyListed", 'photoUrl', "photoUrl", 'designation', "designation", 'yearBuilt', "yearBuilt")
      ,"updatedAt" INTO v_before, v_updated_at FROM public."Property"
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      IF p_values ? 'expectedUpdatedAt' AND v_updated_at IS DISTINCT FROM (p_values->>'expectedUpdatedAt')::timestamp THEN
        RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='40001';
      END IF;
      UPDATE public."Property" SET
        "name" = p_values->>'name', "address" = p_values->>'address', "city" = p_values->>'city',
        "publiclyListed" = (p_values->>'publiclyListed')::boolean, "photoUrl" = p_values->>'photoUrl',
        "designation" = CASE WHEN p_values ? 'designation' THEN p_values->>'designation' ELSE "designation" END,
        "yearBuilt" = CASE WHEN p_values ? 'yearBuilt' THEN (p_values->>'yearBuilt')::integer ELSE "yearBuilt" END
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id;
    WHEN 'unit' THEN
      SELECT jsonb_build_object('address', "address", 'city', "city", 'rent', "rent", 'price', "price")
      ,"updatedAt" INTO v_before, v_updated_at FROM public."Unit"
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      IF p_values ? 'expectedUpdatedAt' AND v_updated_at IS DISTINCT FROM (p_values->>'expectedUpdatedAt')::timestamp THEN
        RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='40001';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public."Listing"
        WHERE "organizationId" = p_organization_id AND "unitId" = p_record_id AND "status" = 'PUBLISHED'
          AND CASE WHEN "category" = 'SALE'
            THEN COALESCE("price", (p_values->>'price')::numeric, 0) <= 0
            ELSE COALESCE("rent", (p_values->>'rent')::numeric, 0) <= 0 END
      ) THEN
        RAISE EXCEPTION 'published_listing_amount_required' USING ERRCODE = '23514';
      END IF;
      UPDATE public."Unit" SET "address" = p_values->>'address', "city" = p_values->>'city',
        "rent" = (p_values->>'rent')::numeric, "price" = (p_values->>'price')::numeric
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id;
    WHEN 'listing' THEN
      SELECT "unitId" INTO v_unit_id FROM public."Listing" WHERE id=p_record_id AND "organizationId"=p_organization_id;
      IF NOT FOUND THEN RETURN false; END IF;
      PERFORM 1 FROM public."Unit" WHERE id=v_unit_id AND "organizationId"=p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      SELECT jsonb_build_object('title',"title",'description',"description",'rent',"rent",'price',"price",'applicationDeadline',"applicationDeadline",'moveInDate',"moveInDate",'contactName',"contactName",'contactEmail',"contactEmail",'contactPhone',"contactPhone")
      ,"updatedAt" INTO v_before, v_updated_at FROM public."Listing"
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      IF p_values ? 'expectedUpdatedAt' AND v_updated_at IS DISTINCT FROM (p_values->>'expectedUpdatedAt')::timestamp THEN
        RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='40001';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public."Listing" l JOIN public."Unit" u ON u.id=l."unitId" AND u."organizationId"=l."organizationId"
        WHERE l.id=p_record_id AND l."organizationId"=p_organization_id AND l.status='PUBLISHED'
          AND CASE WHEN l.category='SALE' THEN COALESCE(CASE WHEN p_values ? 'price' THEN (p_values->>'price')::numeric ELSE l.price END,u.price,0)<=0
          ELSE COALESCE(CASE WHEN p_values ? 'rent' THEN (p_values->>'rent')::numeric ELSE l.rent END,u.rent,0)<=0 END
      ) THEN RAISE EXCEPTION 'published_listing_amount_required' USING ERRCODE='23514'; END IF;
      UPDATE public."Listing" SET "title" = p_values->>'title', "description" = p_values->>'description',
        "seoTitle" = p_values->>'title', "seoDescription" = left(p_values->>'description', 160),
        "rent"=CASE WHEN p_values ? 'rent' THEN (p_values->>'rent')::numeric ELSE "rent" END,
        "price"=CASE WHEN p_values ? 'price' THEN (p_values->>'price')::numeric ELSE "price" END,
        "applicationDeadline"=CASE WHEN p_values ? 'applicationDeadline' THEN (p_values->>'applicationDeadline')::timestamp ELSE "applicationDeadline" END,
        "moveInDate"=CASE WHEN p_values ? 'moveInDate' THEN (p_values->>'moveInDate')::timestamp ELSE "moveInDate" END,
        "contactName"=CASE WHEN p_values ? 'contactName' THEN p_values->>'contactName' ELSE "contactName" END,
        "contactEmail"=CASE WHEN p_values ? 'contactEmail' THEN p_values->>'contactEmail' ELSE "contactEmail" END,
        "contactPhone"=CASE WHEN p_values ? 'contactPhone' THEN p_values->>'contactPhone' ELSE "contactPhone" END
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id;
    ELSE
      RAISE EXCEPTION 'invalid_record_type' USING ERRCODE = '22023';
  END CASE;

  INSERT INTO public."AuditEvent" (
    "organizationId", "userId", "actorType", "actorId", "action", "entityType", "entityId", "before", "after"
  ) VALUES (
    p_organization_id, p_user_id, 'user', p_user_id, 'update', p_record_type, p_record_id, v_before, p_values
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.current_person_application_detail(p_application_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'id', a."id",
    'status', a."status",
    'title', COALESCE(s."snapshot" #>> '{listing,title}', l."title"),
    'submittedAt', a."submittedAt",
    'address', u."address",
    'city', u."city",
    'isMainApplicant', mine."role" = 'MAIN_APPLICANT',
    'coApplicantCount', (SELECT count(*) FROM public."ApplicationMember" m WHERE m."applicationId"=a.id AND m.role='CO_APPLICANT'),
    'canWithdraw', mine."role" = 'MAIN_APPLICANT' AND a."status" NOT IN ('CLOSED','WITHDRAWN','ACCEPTED','CONTRACT_SENT','CONTRACT_SIGNED')
      AND NOT EXISTS (
        SELECT 1 FROM public."Offer" o
        WHERE o."applicationId" = a."id" AND o."status" = 'SENT'
      ),
    'supplementRequest', CASE WHEN mine."role" = 'MAIN_APPLICANT' THEN (
      SELECT e."comment" FROM public."ApplicationStatusEvent" e
      WHERE e."applicationId" = a."id" AND e."toStatus" = 'NEEDS_SUPPLEMENT'
      ORDER BY e."createdAt" DESC, e."id" DESC LIMIT 1
    ) END,
    'answers', CASE WHEN mine."role" = 'MAIN_APPLICANT'
      THEN s."snapshot" -> 'submittedPayload'
      ELSE NULL END
  )
  FROM public."Application" a
  JOIN public."ApplicationMember" mine
    ON mine."applicationId" = a."id" AND mine."personId" = public.current_app_person_id()
  JOIN public."Listing" l ON l."id" = a."listingId"
  JOIN public."Unit" u ON u."id" = l."unitId"
  LEFT JOIN public."ApplicationSnapshot" s ON s."applicationId" = a."id"
  WHERE a."id" = p_application_id AND a."organizationId" = public.current_app_organization_id()
  ORDER BY CASE WHEN mine."role" = 'MAIN_APPLICANT' THEN 0 ELSE 1 END
  LIMIT 1
$function$;

CREATE OR REPLACE FUNCTION public.change_contract_status(p_contract_id text, p_expected_status "ContractStatus", p_to_status "ContractStatus", p_comment text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_contract public."Contract"%ROWTYPE;
  v_allowed boolean := false;
  v_user_id text := public.current_app_user_id();
BEGIN
  SELECT * INTO v_contract
  FROM public."Contract"
  WHERE "id" = p_contract_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'contract_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF auth.role() <> 'service_role'
     AND public.current_app_organization_id() IS DISTINCT FROM v_contract."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.app_has_permission('contracts:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF v_contract."status" IS DISTINCT FROM p_expected_status THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = '40001';
  END IF;

  -- Signing, activation, termination and move-out are protected by their
  -- specialized evidence/idempotency commands.
  IF p_to_status IN ('SENT_FOR_SIGNING', 'PARTIALLY_SIGNED', 'SIGNED', 'ACTIVE', 'TERMINATED', 'ENDED') THEN
    RAISE EXCEPTION 'dedicated_contract_command_required' USING ERRCODE = '55000';
  END IF;

  v_allowed := CASE v_contract."status"
    WHEN 'DRAFT' THEN p_to_status IN ('INTERNAL_REVIEW', 'APPROVED', 'ARCHIVED')
    WHEN 'INTERNAL_REVIEW' THEN p_to_status IN ('APPROVED', 'DRAFT')
    WHEN 'APPROVED' THEN p_to_status = 'DRAFT'
    WHEN 'SENT_FOR_SIGNING' THEN false
    WHEN 'PARTIALLY_SIGNED' THEN false
    WHEN 'ACTIVE' THEN false
    WHEN 'ENDED' THEN p_to_status = 'ARCHIVED'
    WHEN 'RESCINDED' THEN p_to_status = 'ARCHIVED'
    ELSE false
  END;
  IF NOT v_allowed THEN
    RAISE EXCEPTION 'invalid_contract_transition' USING ERRCODE = '22023';
  END IF;

  UPDATE public."Contract"
  SET
    "status" = p_to_status,
    "version" = "version" + 1
  WHERE "id" = p_contract_id;

  INSERT INTO public."ContractStatusEvent" (
    "contractId", "fromStatus", "toStatus", "comment", "changedByUserId"
  ) VALUES (
    p_contract_id, v_contract."status", p_to_status, p_comment, v_user_id
  );

  PERFORM public.write_audit_event(
    v_contract."organizationId",
    'contract_status_changed',
    'contract',
    p_contract_id,
    jsonb_build_object('status', v_contract."status", 'version', v_contract."version"),
    jsonb_build_object('status', p_to_status, 'version', v_contract."version" + 1)
  );

  RETURN jsonb_build_object(
    'contractId', p_contract_id,
    'contractNumber', v_contract."contractNumber",
    'unitId', v_contract."unitId",
    'fromStatus', v_contract."status",
    'status', p_to_status,
    'version', v_contract."version" + 1
  );
END
$function$;


-- Capability delegation, retention overview and viewing lifecycle.
CREATE OR REPLACE FUNCTION public.create_custom_role(p_organization_id text, p_actor_user_id text, p_name text, p_slug text, p_description text, p_permissions text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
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
    WHERE "isSystem" AND "organizationId" IS NULL AND "slug" = lower(trim(p_slug))
  ) THEN
    RAISE EXCEPTION 'reserved_role_slug';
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
      AND r."slug" = 'superadmin' AND r."organizationId" IS NULL AND r."isSystem"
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

  IF EXISTS (SELECT 1 FROM unnest(p_permissions) AS requested(permission) WHERE NOT EXISTS (SELECT 1 FROM public."UserRole" ur JOIN public."Role" r ON r.id=ur."roleId" JOIN public."RolePermission" rp ON rp."roleId"=r.id WHERE ur."userId"=p_actor_user_id AND ur."propertyId" IS NULL AND (r."organizationId" IS NULL OR r."organizationId"=p_organization_id) AND (rp.permission='*' OR rp.permission=trim(requested.permission) OR (trim(requested.permission)<>'*' AND rp.permission=split_part(trim(requested.permission),':',1)||':*')))) THEN
    RAISE EXCEPTION 'permission_delegation_denied';
  END IF;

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

CREATE OR REPLACE FUNCTION public.provision_staff_user(p_auth_user_id uuid, p_organization_id text, p_email text, p_first_name text, p_last_name text, p_role_id text, p_actor_user_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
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
    COALESCE(bool_or(r."slug" = 'superadmin' AND r."organizationId" IS NULL AND r."isSystem"), false),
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

  IF NOT v_actor_is_superadmin AND EXISTS (SELECT 1 FROM public."RolePermission" requested WHERE requested."roleId"=v_role.id AND (requested.permission='*' OR NOT EXISTS (SELECT 1 FROM public."UserRole" ur JOIN public."Role" r ON r.id=ur."roleId" JOIN public."RolePermission" rp ON rp."roleId"=r.id WHERE ur."userId"=p_actor_user_id AND ur."propertyId" IS NULL AND (r."organizationId" IS NULL OR r."organizationId"=p_organization_id) AND (rp.permission='*' OR rp.permission=requested.permission OR (requested.permission<>'*' AND rp.permission=split_part(requested.permission,':',1)||':*'))))) THEN
    RAISE EXCEPTION 'permission_delegation_denied';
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

CREATE OR REPLACE FUNCTION public.list_document_retention_review(p_organization_id text, p_actor_user_id text, p_offset integer, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  IF NOT EXISTS (
    SELECT 1 FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId" = u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id = ur."roleId" AND r.slug = 'superadmin'
      AND r."isSystem" AND r."organizationId" IS NULL
    WHERE u.id = p_actor_user_id AND u."isActive" AND u."staffDeactivatedAt" IS NULL AND u."organizationId" = p_organization_id
  ) THEN RAISE EXCEPTION 'permission_denied'; END IF;

  RETURN jsonb_build_object(
    'total', (
      SELECT count(*) FROM public."Document"
      WHERE "organizationId" = p_organization_id AND ("retentionUntil" <= timezone('UTC', now()) OR ("retentionUntil" IS NULL AND "storageBucket"='maintenance-files' AND "maintenanceRequestId" IS NOT NULL))
    ),
    'items', coalesce((
      SELECT jsonb_agg(to_jsonb(d) ORDER BY d."retentionUntil", d.id)
      FROM (
        SELECT id, type, "retentionUntil", "createdAt", "sizeBytes", "mimeType", ("archivedAt" IS NOT NULL) AS archived,
          (SELECT m.status::text FROM public."MaintenanceRequest" m WHERE m.id="Document"."maintenanceRequestId" AND m."organizationId"=p_organization_id) AS "requestStatus",
          ("purgeRequestedAt" IS NOT NULL) AS "purgePending",
          ("retentionUntil" IS NOT NULL AND type = 'OTHER' AND "storageBucket" = 'maintenance-files' AND "maintenanceRequestId" IS NOT NULL
            AND "contractId" IS NULL AND "signStatus" IS NULL
            AND ("purgeRequestedAt" IS NOT NULL OR EXISTS (
              SELECT 1 FROM public."MaintenanceRequest" m WHERE m.id = "Document"."maintenanceRequestId"
                AND m."organizationId" = p_organization_id AND m.status IN ('CLOSED','REJECTED')
            ))) AS "canPurge"
        FROM public."Document"
        WHERE "organizationId" = p_organization_id AND ("retentionUntil" <= timezone('UTC', now()) OR ("retentionUntil" IS NULL AND "storageBucket"='maintenance-files' AND "maintenanceRequestId" IS NOT NULL))
        ORDER BY "retentionUntil", id
        LIMIT least(greatest(coalesce(p_limit, 25), 1), 100)
        OFFSET greatest(coalesce(p_offset, 0), 0)
      ) d
    ), '[]'::jsonb)
  );
END
$function$;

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

CREATE OR REPLACE FUNCTION public.cancel_viewing_booking(p_booking_id text, p_person_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_booking public."ViewingAttendee"%ROWTYPE;
  v_viewing public."Viewing"%ROWTYPE;
  v_promoted_id text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
    AND public.current_app_person_id() IS DISTINCT FROM p_person_id
  THEN RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501'; END IF;
  SELECT v.* INTO v_viewing FROM public."Viewing" v JOIN public."ViewingAttendee" a ON a."viewingId" = v.id
  WHERE a.id = p_booking_id AND a."personId" = p_person_id
  FOR UPDATE OF v;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public."Person" WHERE id = p_person_id AND "organizationId" = v_viewing."organizationId"
  ) THEN RAISE EXCEPTION 'booking_not_found'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('viewing:' || v_viewing."listingId", 0));
  SELECT * INTO STRICT v_booking FROM public."ViewingAttendee"
  WHERE id = p_booking_id AND "personId" = p_person_id FOR UPDATE;
  IF v_booking.status = 'CANCELLED' THEN
    RETURN jsonb_build_object('bookingId', p_booking_id, 'status', 'CANCELLED');
  END IF;
  IF v_booking.status NOT IN ('BOOKED','WAITLISTED') OR v_viewing."startsAt" <= CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION 'viewing_closed';
  END IF;
  UPDATE public."ViewingAttendee" SET status = 'CANCELLED' WHERE id = p_booking_id;
  IF v_booking.status = 'BOOKED' AND EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id=v_viewing."listingId") THEN
    SELECT id INTO v_promoted_id FROM public."ViewingAttendee"
    WHERE "viewingId" = v_viewing.id AND status = 'WAITLISTED'
    ORDER BY "createdAt", id FOR UPDATE LIMIT 1;
    IF v_promoted_id IS NOT NULL THEN
      UPDATE public."ViewingAttendee" SET status = 'BOOKED' WHERE id = v_promoted_id;
      INSERT INTO public."Notification" ("organizationId","personId","eventType",title,body)
      SELECT v_viewing."organizationId", "personId", 'viewing_waitlist_promoted',
        'Du har fått en plats på visningen', 'Öppna Mina visningar för att se bokningen.'
      FROM public."ViewingAttendee" WHERE id = v_promoted_id;
    END IF;
  END IF;
  PERFORM public.write_audit_event(v_viewing."organizationId", 'viewing_booking_cancelled', 'viewing_attendee', p_booking_id,
    jsonb_build_object('status', v_booking.status), jsonb_build_object('status', 'CANCELLED'), 'person', p_person_id);
  RETURN jsonb_build_object('bookingId', p_booking_id, 'status', 'CANCELLED');
END
$function$;


-- First claim marks the conservative start of the provider retry window.
CREATE OR REPLACE FUNCTION public.claim_maintenance_mail(p_worker_id text, p_limit integer DEFAULT 10)
 RETURNS SETOF "OutboxEvent"
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  RETURN QUERY
  WITH picked AS (
    SELECT "id" FROM public."OutboxEvent"
    WHERE "eventType" IN ('maintenance.mail.internal', 'maintenance.mail.receipt')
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
      "attemptCount" = o."attemptCount" + 1,
      payload = CASE WHEN o."attemptCount"=0 THEN coalesce(o.payload,'{}'::jsonb)||jsonb_build_object('firstAttemptAt',CURRENT_TIMESTAMP) ELSE o.payload END
  FROM picked WHERE o."id" = picked."id"
  RETURNING o.*;
END
$function$;

-- Only an explicit, current pending request can be cancelled via the staff workflow.
CREATE OR REPLACE FUNCTION public.cancel_requested_contract_termination(p_termination_id text,p_expected_version integer,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE t public."Termination"%ROWTYPE;
BEGIN
  IF NOT public.app_has_permission('contracts:update') THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
  SELECT * INTO t FROM public."Termination" WHERE id=p_termination_id AND "organizationId"=public.current_app_organization_id() FOR UPDATE;
  IF NOT FOUND OR t.status<>'REQUESTED' OR t.version IS DISTINCT FROM p_expected_version OR nullif(btrim(p_reason),'') IS NULL OR length(p_reason)>500 THEN
    RAISE EXCEPTION 'termination_cannot_cancel';
  END IF;
  RETURN public.cancel_contract_termination(p_termination_id,btrim(p_reason));
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_requested_contract_termination(text,integer,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cancel_requested_contract_termination(text,integer,text) TO authenticated;


-- Fail closed for non-transactional API receipts; retain transactional domain claims.
ALTER TABLE public."OperationIdempotency" DROP CONSTRAINT IF EXISTS "OperationIdempotency_status_check";
ALTER TABLE public."OperationIdempotency" ADD CONSTRAINT "OperationIdempotency_status_check"
  CHECK ("status" IN ('PROCESSING','COMPLETED','FAILED','EXPIRED','UNCERTAIN'));

CREATE OR REPLACE FUNCTION public.claim_idempotent_operation(
  p_organization_id text,
  p_actor_type text,
  p_actor_id text,
  p_operation text,
  p_idempotency_key text,
  p_request_hash text,
  p_lease_seconds integer DEFAULT 60
)
RETURNS TABLE (
  "recordId" text,
  "isReplay" boolean,
  "responseStatus" integer,
  "responseBody" jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, extensions, pg_temp
AS $function$
DECLARE
  v_row public."OperationIdempotency"%ROWTYPE;
  v_inserted_id text;
  v_expected_actor_id text;
BEGIN
  IF NULLIF(trim(p_idempotency_key), '') IS NULL THEN
    RAISE EXCEPTION 'idempotency_key_required' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    IF p_actor_type = 'person' THEN
      v_expected_actor_id := public.current_app_person_id();
    ELSIF p_actor_type = 'user' THEN
      v_expected_actor_id := public.current_app_user_id();
    ELSE
      RAISE EXCEPTION 'actor_mismatch' USING ERRCODE = '42501';
    END IF;

    IF p_actor_id IS NULL
       OR v_expected_actor_id IS NULL
       OR p_actor_id IS DISTINCT FROM v_expected_actor_id THEN
      RAISE EXCEPTION 'actor_mismatch' USING ERRCODE = '42501';
    END IF;

    IF p_organization_id IS NULL
       OR public.current_app_organization_id() IS NULL
       OR p_organization_id IS DISTINCT FROM public.current_app_organization_id() THEN
      RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
    END IF;
  END IF;

  INSERT INTO public."OperationIdempotency" (
    "organizationId", "actorType", "actorId", "operation", "idempotencyKey",
    "requestHash", "leaseExpiresAt"
  ) VALUES (
    p_organization_id, p_actor_type, p_actor_id, p_operation, p_idempotency_key,
    p_request_hash, CURRENT_TIMESTAMP + make_interval(secs => GREATEST(p_lease_seconds, 1))
  )
  ON CONFLICT DO NOTHING
  RETURNING "id" INTO v_inserted_id;

  SELECT * INTO v_row
  FROM public."OperationIdempotency"
  WHERE "organizationId" = p_organization_id
    AND "actorType" = p_actor_type
    AND "actorId" = p_actor_id
    AND "operation" = p_operation
    AND "idempotencyKey" = p_idempotency_key
  FOR UPDATE;

  IF v_row."requestHash" <> p_request_hash THEN
    RAISE EXCEPTION 'idempotency_key_reused_with_different_request' USING ERRCODE = '23505';
  END IF;

  IF v_inserted_id IS NULL AND v_row."status" = 'COMPLETED' THEN
    RETURN QUERY SELECT v_row."id", true, v_row."responseStatus", v_row."responseBody";
    RETURN;
  END IF;

  -- A lost HTTP response or expired API lease cannot prove that the write did
  -- not happen. Keep other transactional domain claims unchanged.
  IF v_inserted_id IS NULL AND (v_row."status" = 'UNCERTAIN' OR (
      p_actor_type = 'api_key' AND (v_row."status" = 'EXPIRED' OR
        (v_row."status" = 'PROCESSING' AND (v_row."leaseExpiresAt" IS NULL OR v_row."leaseExpiresAt" <= CURRENT_TIMESTAMP))))) THEN
    RAISE EXCEPTION 'operation_outcome_uncertain' USING ERRCODE = '55000';
  END IF;

  IF v_inserted_id IS NULL
     AND v_row."status" = 'PROCESSING'
     AND v_row."leaseExpiresAt" > CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION 'operation_already_processing' USING ERRCODE = '55P03';
  END IF;

  UPDATE public."OperationIdempotency"
  SET "status" = 'PROCESSING',
      "leaseExpiresAt" = CURRENT_TIMESTAMP + make_interval(secs => GREATEST(p_lease_seconds, 1)),
      "error" = NULL
  WHERE "id" = v_row."id";

  RETURN QUERY SELECT v_row."id", false, NULL::integer, NULL::jsonb;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_idempotent_operation_uncertain(
  p_record_id text, p_response_status integer, p_response_body jsonb, p_error text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth, extensions, pg_temp
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  UPDATE public."OperationIdempotency"
  SET "status"='UNCERTAIN', "responseStatus"=p_response_status,
      "responseBody"=p_response_body, "error"=left(coalesce(p_error,'uncertain_api_outcome'),2000),
      "leaseExpiresAt"=NULL
  WHERE id=p_record_id AND "actorType"='api_key' AND "status"='PROCESSING';
  IF FOUND THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public."OperationIdempotency" WHERE id=p_record_id AND "actorType"='api_key' AND "status" IN ('COMPLETED','UNCERTAIN')) THEN RETURN; END IF;
  RAISE EXCEPTION 'idempotency_record_not_processing' USING ERRCODE='55000';
END;
$function$;
REVOKE ALL ON FUNCTION public.mark_idempotent_operation_uncertain(text,integer,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mark_idempotent_operation_uncertain(text,integer,jsonb,text) TO service_role;

COMMIT;
