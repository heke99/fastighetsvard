BEGIN;
SET LOCAL lock_timeout='5s';

-- Portal broadcasts require organization-level grants, as before. An optional
-- message grant (even messages:*) must not override recipient preferences.
CREATE FUNCTION public.staff_dispatch_allowed(p_org text,p_actor text,p_important boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT COALESCE(bool_or(rp.permission IN ('*','messages:*','messages:read'))
    AND bool_or(rp.permission IN ('*','messages:*','messages:create'))
    AND (NOT p_important OR bool_or(rp.permission IN ('*','messages:operational'))),false)
  FROM public."User" actor
  JOIN public."UserRole" ur ON ur."userId"=actor.id AND ur."propertyId" IS NULL
  JOIN public."Role" r ON r.id=ur."roleId" AND (r."organizationId" IS NULL OR r."organizationId"=p_org)
  JOIN public."RolePermission" rp ON rp."roleId"=r.id
  WHERE actor.id=p_actor AND actor."organizationId"=p_org AND actor."isActive"
$$;
REVOKE ALL ON FUNCTION public.staff_dispatch_allowed(text,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_dispatch_allowed(text,text,boolean) TO service_role;

-- Store one-way contract/unit references on new copies only. Never infer a
-- historical reference from today's occupants during a migration.
ALTER TABLE public."Message" ADD COLUMN "staffDwellingKeys" jsonb;
CREATE FUNCTION public.review_staff_dwellings(p_property text,p_important boolean,p_building text)
RETURNS TABLE ("personId" text,name text,"activeAccount" boolean,mailbox text,dwellings jsonb)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT recipients.*, homes.dwellings
  FROM public.staff_message_review_rows(p_property,p_important,p_building) recipients
  JOIN (
    SELECT cp."personId",jsonb_agg(DISTINCT key.value ORDER BY key.value) AS dwellings
    FROM public."Unit" u
    JOIN public."Contract" c ON c."unitId"=u.id AND c."organizationId"=u."organizationId"
    JOIN public."ContractParty" cp ON cp."contractId"=c.id AND cp.role IN ('TENANT','CO_TENANT')
    CROSS JOIN LATERAL (SELECT encode(sha256(convert_to(jsonb_build_array(c.id,u.id)::text,'UTF8')),'hex') AS value) key
    WHERE u."organizationId"=public.current_app_organization_id() AND u."propertyId"=p_property
      AND (p_building IS NULL OR u."buildingId"=p_building) AND public.current_tenancy(c)
    GROUP BY cp."personId"
  ) homes ON homes."personId"=recipients."personId"
$$;
REVOKE ALL ON FUNCTION public.review_staff_dwellings(text,boolean,text) FROM PUBLIC,anon,authenticated,service_role;

-- Keep the existing preview, operation receipt and send as a single transaction.
-- Older 3/6 argument wrappers already forward to the 4/7 argument versions.
DO $upgrade$
DECLARE
  target regprocedure;
  definition text;
  auth_marker text := $s$OR NOT public.app_has_permission('messages:create') THEN$s$;
  snapshot_marker text := $s$jsonb_build_array("personId","activeAccount",mailbox)$s$;
  insert_marker text := $s$"relatedEntityId","staffMessageBatchId")
    SELECT v_org, recipient, btrim(p_subject), btrim(p_body), p_important, 'property', p_property_id, v_batch_id
    FROM unnest(v_ids) AS recipient;$s$;
  audit_marker text := $s$'isImportant',p_important,'channel','IN_APP'$s$;
  send_fn regprocedure := 'public.send_current_staff_message(text,text,text,boolean,text,text,text)'::regprocedure;
  preview_fn regprocedure := 'public.preview_current_staff_message(text,boolean,integer,text,text,text)'::regprocedure;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'public.preview_current_staff_message(text,boolean)'::regprocedure,
    'public.preview_current_staff_message(text,boolean,integer,text)'::regprocedure,
    preview_fn,send_fn
  ] LOOP
    definition := pg_get_functiondef(target);
    IF position(auth_marker IN definition)=0 THEN RAISE EXCEPTION 'unexpected_staff_grants %',target; END IF;
    definition := replace(definition,auth_marker,$s$OR NOT public.staff_dispatch_allowed(v_org,public.current_app_user_id(),p_important) THEN$s$);
    IF target IN (preview_fn,send_fn) THEN
      IF position(snapshot_marker IN definition)=0 OR position('public.staff_message_review_rows(' IN definition)=0 THEN
        RAISE EXCEPTION 'unexpected_staff_snapshot %',target;
      END IF;
      definition := replace(definition,'public.staff_message_review_rows(','public.review_staff_dwellings(');
      definition := replace(definition,snapshot_marker,$s$jsonb_build_array("personId","activeAccount",mailbox,dwellings)$s$);
    END IF;
    IF target=send_fn THEN
      IF position(insert_marker IN definition)=0 OR position(audit_marker IN definition)=0 THEN
        RAISE EXCEPTION 'unexpected_staff_insert';
      END IF;
      definition := replace(definition,insert_marker,$s$"relatedEntityId","staffMessageBatchId","staffDwellingKeys")
    SELECT v_org, entry->>0, btrim(p_subject), btrim(p_body), p_important, 'property', p_property_id, v_batch_id, entry->3
    FROM jsonb_array_elements(v_reach) entry;$s$);
      definition := replace(definition,audit_marker,audit_marker ||
        $s$,'purpose',CASE WHEN p_important THEN 'Viktig driftinformation' ELSE 'Valfri information' END$s$);
    END IF;
    EXECUTE definition;
  END LOOP;

  definition := pg_get_functiondef('public.current_person_inbox_context(text,text)'::regprocedure);
  IF position('AND m."recipientPersonId"=v_person' IN definition)=0 THEN RAISE EXCEPTION 'unexpected_inbox_context'; END IF;
  definition := replace(definition,'AND m."recipientPersonId"=v_person',$s$AND m."recipientPersonId"=v_person
        AND (m."staffDwellingKeys" IS NULL OR m."staffDwellingKeys" ? encode(sha256(convert_to(jsonb_build_array(c.id,u.id)::text,'UTF8')),'hex'))$s$);
  EXECUTE definition;

  -- Unsent legacy jobs without a reviewed dwelling are deliberately skipped.
  definition := pg_get_functiondef('public.staff_mail_is_current(text,text,text,text)'::regprocedure);
  IF position('AND m."recipientPersonId"=p_person' IN definition)=0 THEN RAISE EXCEPTION 'unexpected_staff_mail'; END IF;
  definition := replace(definition,'AND m."recipientPersonId"=p_person',$s$AND m."recipientPersonId"=p_person
      AND m."isImportant"=b."isImportant"
      AND public.staff_dispatch_allowed(p_org,b."createdByUserId",b."isImportant")
      AND m."staffDwellingKeys" ? encode(sha256(convert_to(jsonb_build_array(c.id,u.id)::text,'UTF8')),'hex')
      AND EXISTS (SELECT 1 FROM public."User" account WHERE account."organizationId"=p_org
        AND account."personId"=p_person AND account."isActive" AND account."emailVerifiedAt" IS NOT NULL AND account.email=p_mailbox)$s$);
  EXECUTE definition;
END;
$upgrade$;

COMMIT;
