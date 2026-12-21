BEGIN;

-- Earlier overloads remain audience-only previews and cannot authorize new sends.
CREATE FUNCTION public.preview_current_staff_message(p_property_id text, p_important boolean, p_page integer, p_building_id text, p_subject text, p_body text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_property text;
  v_building text;
  v_ids text[];
  v_recipients jsonb;
  v_total integer;
  v_page integer;
BEGIN
  IF v_org IS NULL OR public.current_app_user_id() IS NULL OR NOT public.app_has_permission('messages:read')
    OR NOT public.app_has_permission('messages:create') THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
  IF p_subject IS NULL OR p_body IS NULL OR length(btrim(p_subject)) NOT BETWEEN 1 AND 200
    OR length(btrim(p_body)) NOT BETWEEN 1 AND 8000 OR p_subject ~ '[{][{]|[}][}]' OR p_body ~ '[{][{]|[}][}]' THEN
    RAISE EXCEPTION 'invalid_staff_message_template' USING ERRCODE='22023';
  END IF;
  IF p_important IS NULL OR p_page IS NULL OR p_page NOT BETWEEN 1 AND 42949672 THEN RAISE EXCEPTION 'invalid_staff_message' USING ERRCODE='22023'; END IF;
  SELECT name INTO v_property FROM public."Property" WHERE id = p_property_id AND "organizationId" = v_org;
  IF NOT FOUND THEN RAISE EXCEPTION 'property_not_available' USING ERRCODE='P0002'; END IF;
  IF p_building_id IS NOT NULL THEN
    SELECT name INTO v_building FROM public."Building"
    WHERE id = p_building_id AND "organizationId" = v_org AND "propertyId" = p_property_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'building_not_available' USING ERRCODE='P0002'; END IF;
  END IF;
  WITH audience AS MATERIALIZED (
    SELECT * FROM public.staff_message_recipients(p_property_id, p_important, p_building_id)
  ), totals AS (
    SELECT coalesce(array_agg("personId" ORDER BY "personId"), ARRAY[]::text[]) AS ids,
      LEAST(p_page, GREATEST(1, (count(*) + 49) / 50))::integer AS page FROM audience
  ) SELECT totals.ids, totals.page,
    coalesce((SELECT jsonb_agg(jsonb_build_object('name', page_row.name, 'activeAccount', page_row."activeAccount")
      ORDER BY page_row.name, page_row."personId") FROM (
        SELECT * FROM audience ORDER BY name, "personId" OFFSET (totals.page - 1) * 50 LIMIT 50
      ) page_row), '[]'::jsonb)
    INTO v_ids, v_page, v_recipients FROM totals;
  SELECT count(*) INTO v_total FROM public.staff_message_recipients(p_property_id, true, p_building_id);
  RETURN jsonb_build_object('propertyName', v_property, 'buildingName', v_building, 'recipientCount', cardinality(v_ids),
    'excludedByPreference', v_total - cardinality(v_ids), 'recipients', v_recipients, 'recipientPage', v_page,
    'snapshot', encode(digest(convert_to(jsonb_build_array(v_org,public.current_app_user_id(),p_property_id,p_building_id,
      btrim(p_subject),btrim(p_body),p_important,v_ids)::text, 'UTF8'), 'sha256'), 'hex'));
END;
$function$;
REVOKE ALL ON FUNCTION public.preview_current_staff_message(text,boolean,integer,text,text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.preview_current_staff_message(text,boolean,integer,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.send_current_staff_message(
  p_property_id text, p_subject text, p_body text, p_important boolean, p_snapshot text, p_operation_id text, p_building_id text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_actor text := public.current_app_user_id();
  v_claim record;
  v_ids text[];
  v_building text;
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
    encode(digest(convert_to((CASE WHEN p_building_id IS NULL THEN jsonb_build_array(p_property_id,btrim(p_subject),btrim(p_body),p_important,p_snapshot)
      ELSE jsonb_build_array(p_property_id,p_building_id,btrim(p_subject),btrim(p_body),p_important,p_snapshot) END)::text,'UTF8'),'sha256'),'hex'),120);
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;
  IF p_subject IS NULL OR p_body IS NULL OR length(btrim(p_subject)) NOT BETWEEN 1 AND 200
    OR length(btrim(p_body)) NOT BETWEEN 1 AND 8000 OR p_subject ~ '[{][{]|[}][}]' OR p_body ~ '[{][{]|[}][}]' THEN
    RAISE EXCEPTION 'invalid_staff_message_template' USING ERRCODE='22023';
  END IF;


  IF p_building_id IS NOT NULL THEN
    SELECT name INTO v_building FROM public."Building"
    WHERE id = p_building_id AND "organizationId" = v_org AND "propertyId" = p_property_id FOR KEY SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'building_not_available' USING ERRCODE='P0002'; END IF;
  END IF;

  -- Recipient resolution and all Message inserts are one transaction. A stale
  -- preview must be reviewed again; callers cannot supply their own recipients.
  SELECT coalesce(array_agg("personId" ORDER BY "personId"), ARRAY[]::text[])
    INTO v_ids FROM public.staff_message_recipients(p_property_id, p_important, p_building_id);
  v_snapshot := encode(digest(convert_to(jsonb_build_array(v_org,public.current_app_user_id(),p_property_id,p_building_id,
      btrim(p_subject),btrim(p_body),p_important,v_ids)::text,'UTF8'),'sha256'),'hex');
  IF v_snapshot <> p_snapshot THEN RAISE EXCEPTION 'staff_message_audience_changed' USING ERRCODE='PT409'; END IF;
  IF cardinality(v_ids) = 0 THEN RAISE EXCEPTION 'staff_message_no_recipients' USING ERRCODE='22023'; END IF;

  INSERT INTO public."StaffMessageBatch" (id,"organizationId","propertyId","buildingId","buildingName","createdByUserId",subject,body,"isImportant","recipientCount")
    VALUES (v_batch_id,v_org,p_property_id,p_building_id,v_building,v_actor,btrim(p_subject),btrim(p_body),p_important,cardinality(v_ids));
  INSERT INTO public."Message" ("organizationId","recipientPersonId",subject,body,"isImportant","relatedEntityType","relatedEntityId","staffMessageBatchId")
    SELECT v_org, recipient, btrim(p_subject), btrim(p_body), p_important, 'property', p_property_id, v_batch_id
    FROM unnest(v_ids) AS recipient;

  -- In-app delivery is complete once the canonical Message records commit.
  -- The event records that real result; it is not an email delivery promise.
  v_event_id := public.enqueue_outbox_event(v_org,'staff_message.in_app_delivered','staff_message',v_batch_id,NULL,
    jsonb_build_object('batchId',v_batch_id,'propertyId',p_property_id,'recipientCount',cardinality(v_ids),'channel','IN_APP')
      || CASE WHEN p_building_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('buildingId',p_building_id) END,
    'staff_message:'||v_batch_id);
  UPDATE public."OutboxEvent" SET status='COMPLETED',"completedAt"=CURRENT_TIMESTAMP,"webhookEligible"=false WHERE id=v_event_id;
  INSERT INTO public."AuditEvent" ("organizationId","userId","actorType","actorId",action,"entityType","entityId","after")
    VALUES(v_org,v_actor,'user',v_actor,'staff_message_sent','staff_message',v_batch_id,
      jsonb_build_object('propertyId',p_property_id,'recipientCount',cardinality(v_ids),'isImportant',p_important,'channel','IN_APP')
        || CASE WHEN p_building_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('buildingId',p_building_id) END);
  v_receipt := jsonb_build_object('batchId',v_batch_id,'recipientCount',cardinality(v_ids),'channel','IN_APP','createdAt',CURRENT_TIMESTAMP);
  PERFORM public.complete_idempotent_operation(v_claim."recordId",201,v_receipt);
  RETURN v_receipt;
END;
$function$;
REVOKE ALL ON FUNCTION public.send_current_staff_message(text,text,text,boolean,text,text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.send_current_staff_message(text,text,text,boolean,text,text,text) TO authenticated;

COMMIT;
