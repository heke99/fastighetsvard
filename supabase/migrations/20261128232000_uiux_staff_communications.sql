BEGIN;

CREATE TABLE public."StaffMessageBatch" (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "organizationId" text NOT NULL REFERENCES public."Organization"(id),
  "propertyId" text NOT NULL REFERENCES public."Property"(id),
  "createdByUserId" text REFERENCES public."User"(id) ON DELETE SET NULL,
  subject text NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 8000),
  "isImportant" boolean NOT NULL DEFAULT false,
  "recipientCount" integer NOT NULL CHECK ("recipientCount" > 0),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("organizationId", id)
);
ALTER TABLE public."StaffMessageBatch" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."StaffMessageBatch" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public."StaffMessageBatch" TO authenticated, service_role;
CREATE POLICY "staff_message_batch_read" ON public."StaffMessageBatch" FOR SELECT TO authenticated
  USING ("organizationId" = public.current_app_organization_id() AND public.app_has_permission('messages:read'));
CREATE INDEX "StaffMessageBatch_org_created_idx" ON public."StaffMessageBatch" ("organizationId", "createdAt" DESC, id);

ALTER TABLE public."Message" ADD COLUMN "staffMessageBatchId" text;
ALTER TABLE public."Message" ADD CONSTRAINT "Message_staff_message_batch_fkey"
  FOREIGN KEY ("organizationId", "staffMessageBatchId") REFERENCES public."StaffMessageBatch"("organizationId", id);
CREATE UNIQUE INDEX "Message_staff_batch_recipient_idx" ON public."Message" ("staffMessageBatchId", "recipientPersonId")
  WHERE "staffMessageBatchId" IS NOT NULL;

-- A single audience definition is shared by preview and send. It uses the
-- existing inclusive Swedish rental period, including confirmed terminations.
-- Future tenants, former tenants, guarantors and foreign organizations do not
-- become recipients. A person with several current leases receives one copy.
CREATE FUNCTION public.staff_message_recipients(p_property_id text, p_important boolean)
RETURNS TABLE ("personId" text, name text, "activeAccount" boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT person.id,
    CASE WHEN person."protectedIdentity" THEN 'Skyddad mottagare'
      WHEN NOT public.app_has_permission('persons:read') THEN 'Hyresgäst – namn kräver personbehörighet'
      ELSE concat_ws(' ', person."firstName", person."lastName") END,
    EXISTS (SELECT 1 FROM public."User" account WHERE account."personId" = person.id
      AND account."organizationId" = person."organizationId" AND account."isActive" AND account."emailVerifiedAt" IS NOT NULL)
  FROM public."Person" person
  WHERE person."organizationId" = public.current_app_organization_id() AND person."gdprAnonymizedAt" IS NULL
    AND (p_important OR person."optionalNotificationsEnabled")
    AND EXISTS (
      SELECT 1 FROM public."ContractParty" party
      JOIN public."Contract" contract ON contract.id = party."contractId" AND contract."organizationId" = person."organizationId"
      JOIN public."Unit" unit ON unit.id = contract."unitId" AND unit."organizationId" = person."organizationId"
      WHERE party."personId" = person.id AND party.role IN ('TENANT','CO_TENANT')
        AND unit."propertyId" = p_property_id AND contract.status = 'ACTIVE'
        AND public.rental_period_is_current(contract."startDate", contract."endDate", (
          SELECT min(termination."effectiveEndDate") FROM public."Termination" termination
          WHERE termination."contractId" = contract.id AND termination."organizationId" = contract."organizationId"
            AND termination.status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED')
        ))
    )
  ORDER BY person.id;
$function$;
REVOKE ALL ON FUNCTION public.staff_message_recipients(text,boolean) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.preview_current_staff_message(p_property_id text, p_important boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_property text;
  v_ids text[];
  v_recipients jsonb;
  v_total integer;
BEGIN
  IF v_org IS NULL OR public.current_app_user_id() IS NULL OR NOT public.app_has_permission('messages:read')
    OR NOT public.app_has_permission('messages:create') THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
  IF p_important IS NULL THEN RAISE EXCEPTION 'invalid_staff_message' USING ERRCODE='22023'; END IF;
  SELECT name INTO v_property FROM public."Property" WHERE id = p_property_id AND "organizationId" = v_org;
  IF NOT FOUND THEN RAISE EXCEPTION 'property_not_available' USING ERRCODE='P0002'; END IF;
  SELECT coalesce(array_agg("personId" ORDER BY "personId"), ARRAY[]::text[]),
    coalesce(jsonb_agg(jsonb_build_object('name', name, 'activeAccount', "activeAccount") ORDER BY name, "personId"), '[]'::jsonb)
    INTO v_ids, v_recipients FROM public.staff_message_recipients(p_property_id, p_important);
  SELECT count(*) INTO v_total FROM public.staff_message_recipients(p_property_id, true);
  RETURN jsonb_build_object('propertyName', v_property, 'recipientCount', cardinality(v_ids),
    'excludedByPreference', v_total - cardinality(v_ids), 'recipients', v_recipients,
    'snapshot', encode(digest(convert_to(jsonb_build_array(p_property_id, p_important, v_ids)::text, 'UTF8'), 'sha256'), 'hex'));
END;
$function$;
REVOKE ALL ON FUNCTION public.preview_current_staff_message(text,boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.preview_current_staff_message(text,boolean) TO authenticated;

CREATE FUNCTION public.send_current_staff_message(
  p_property_id text, p_subject text, p_body text, p_important boolean, p_snapshot text, p_operation_id text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_actor text := public.current_app_user_id();
  v_claim record;
  v_ids text[];
  v_snapshot text;
  v_batch_id text := gen_random_uuid()::text;
  v_event_id text;
  v_receipt jsonb;
BEGIN
  IF v_org IS NULL OR v_actor IS NULL OR NOT public.app_has_permission('messages:read')
    OR NOT public.app_has_permission('messages:create') THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
  IF p_subject IS NULL OR length(btrim(p_subject)) NOT BETWEEN 1 AND 200
    OR p_body IS NULL OR length(btrim(p_body)) NOT BETWEEN 1 AND 8000 OR p_important IS NULL
    OR p_snapshot IS NULL OR p_snapshot !~ '^[a-f0-9]{64}$'
    OR p_operation_id IS NULL OR p_operation_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  THEN RAISE EXCEPTION 'invalid_staff_message' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public."Property" WHERE id = p_property_id AND "organizationId" = v_org) THEN
    RAISE EXCEPTION 'property_not_available' USING ERRCODE='P0002'; END IF;
  SELECT * INTO v_claim FROM public.claim_idempotent_operation(v_org, 'user', v_actor, 'staff_message_send', p_operation_id,
    encode(digest(convert_to(jsonb_build_array(p_property_id,btrim(p_subject),btrim(p_body),p_important,p_snapshot)::text,'UTF8'),'sha256'),'hex'),120);
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;

  -- Recipient resolution and all Message inserts are one transaction. A stale
  -- preview must be reviewed again; callers cannot supply their own recipients.
  SELECT coalesce(array_agg("personId" ORDER BY "personId"), ARRAY[]::text[])
    INTO v_ids FROM public.staff_message_recipients(p_property_id, p_important);
  v_snapshot := encode(digest(convert_to(jsonb_build_array(p_property_id,p_important,v_ids)::text,'UTF8'),'sha256'),'hex');
  IF v_snapshot <> p_snapshot THEN RAISE EXCEPTION 'staff_message_audience_changed' USING ERRCODE='PT409'; END IF;
  IF cardinality(v_ids) = 0 THEN RAISE EXCEPTION 'staff_message_no_recipients' USING ERRCODE='22023'; END IF;

  INSERT INTO public."StaffMessageBatch" (id,"organizationId","propertyId","createdByUserId",subject,body,"isImportant","recipientCount")
    VALUES (v_batch_id,v_org,p_property_id,v_actor,btrim(p_subject),btrim(p_body),p_important,cardinality(v_ids));
  INSERT INTO public."Message" ("organizationId","recipientPersonId",subject,body,"isImportant","relatedEntityType","relatedEntityId","staffMessageBatchId")
    SELECT v_org, recipient, btrim(p_subject), btrim(p_body), p_important, 'property', p_property_id, v_batch_id
    FROM unnest(v_ids) AS recipient;

  -- In-app delivery is complete once the canonical Message records commit.
  -- The event records that real result; it is not an email delivery promise.
  v_event_id := public.enqueue_outbox_event(v_org,'staff_message.in_app_delivered','staff_message',v_batch_id,NULL,
    jsonb_build_object('batchId',v_batch_id,'propertyId',p_property_id,'recipientCount',cardinality(v_ids),'channel','IN_APP'),
    'staff_message:'||v_batch_id);
  UPDATE public."OutboxEvent" SET status='COMPLETED',"completedAt"=CURRENT_TIMESTAMP,"webhookEligible"=false WHERE id=v_event_id;
  INSERT INTO public."AuditEvent" ("organizationId","userId","actorType","actorId",action,"entityType","entityId","after")
    VALUES(v_org,v_actor,'user',v_actor,'staff_message_sent','staff_message',v_batch_id,
      jsonb_build_object('propertyId',p_property_id,'recipientCount',cardinality(v_ids),'isImportant',p_important,'channel','IN_APP'));
  v_receipt := jsonb_build_object('batchId',v_batch_id,'recipientCount',cardinality(v_ids),'channel','IN_APP','createdAt',CURRENT_TIMESTAMP);
  PERFORM public.complete_idempotent_operation(v_claim."recordId",201,v_receipt);
  RETURN v_receipt;
END;
$function$;
REVOKE ALL ON FUNCTION public.send_current_staff_message(text,text,text,boolean,text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.send_current_staff_message(text,text,text,boolean,text,text) TO authenticated;

CREATE FUNCTION public.current_staff_message_history(p_offset integer DEFAULT 0, p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE v_org text := public.current_app_organization_id(); v_result jsonb;
BEGIN
  IF v_org IS NULL OR public.current_app_user_id() IS NULL OR NOT public.app_has_permission('messages:read') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
  IF p_offset IS NULL OR p_offset < 0 OR p_limit IS NULL OR p_limit NOT IN (10,25,50,100) THEN
    RAISE EXCEPTION 'invalid_staff_message_page' USING ERRCODE='22023'; END IF;
  WITH page AS (
    SELECT batch.* FROM public."StaffMessageBatch" batch WHERE batch."organizationId"=v_org
      ORDER BY batch."createdAt" DESC,batch.id OFFSET p_offset LIMIT p_limit
  ) SELECT jsonb_build_object('total',(SELECT count(*) FROM public."StaffMessageBatch" WHERE "organizationId"=v_org),
    'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',batch.id,'subject',batch.subject,'body',batch.body,
      'isImportant',batch."isImportant",'recipientCount',batch."recipientCount",'createdAt',batch."createdAt",'propertyName',property.name,
      'storedCount',(SELECT count(*) FROM public."Message" message WHERE message."staffMessageBatchId"=batch.id AND message."organizationId"=v_org),
      'readCount',(SELECT count(*) FROM public."Message" message WHERE message."staffMessageBatchId"=batch.id AND message."organizationId"=v_org AND message."readAt" IS NOT NULL),
      'actorName',CASE WHEN actor_person.id IS NULL OR actor_person."protectedIdentity" THEN 'Skyddad eller tidigare användare'
        ELSE concat_ws(' ',actor_person."firstName",actor_person."lastName") END
    ) ORDER BY batch."createdAt" DESC,batch.id) FROM page batch
    JOIN public."Property" property ON property.id=batch."propertyId" AND property."organizationId"=v_org
    LEFT JOIN public."User" actor ON actor.id=batch."createdByUserId" AND actor."organizationId"=v_org
    LEFT JOIN public."Person" actor_person ON actor_person.id=actor."personId" AND actor_person."organizationId"=v_org),'[]'::jsonb)) INTO v_result;
  RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.current_staff_message_history(integer,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_staff_message_history(integer,integer) TO authenticated;

COMMIT;
