BEGIN;

CREATE OR REPLACE FUNCTION public.current_staff_message_history(p_offset integer DEFAULT 0, p_limit integer DEFAULT 50)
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
      'storedCount', reach.stored, 'readCount', reach.already_read, 'reachableCount', reach.reachable,
      'manualFollowUpCount', CASE WHEN batch."isImportant" THEN reach.unreachable_unread + GREATEST(0, batch."recipientCount" - reach.stored) ELSE 0 END,
      'actorName',CASE WHEN actor_person.id IS NULL OR actor_person."protectedIdentity" THEN 'Skyddad eller tidigare användare'
        ELSE concat_ws(' ',actor_person."firstName",actor_person."lastName") END
    ) ORDER BY batch."createdAt" DESC,batch.id) FROM page batch
    JOIN public."Property" property ON property.id=batch."propertyId" AND property."organizationId"=v_org
    CROSS JOIN LATERAL (
      SELECT count(*) AS stored, count(*) FILTER (WHERE copies."readAt" IS NOT NULL) AS already_read,
        count(*) FILTER (WHERE copies.reachable) AS reachable,
        count(*) FILTER (WHERE NOT copies.reachable AND copies."readAt" IS NULL) AS unreachable_unread
      FROM (
        SELECT message."readAt", EXISTS (
          SELECT 1 FROM public."User" account
          WHERE account."organizationId" = v_org AND account."personId" = message."recipientPersonId"
            AND account."isActive" AND account."emailVerifiedAt" IS NOT NULL
        ) AS reachable
        FROM public."Message" message WHERE message."staffMessageBatchId" = batch.id AND message."organizationId" = v_org
      ) copies
    ) reach
    LEFT JOIN public."User" actor ON actor.id=batch."createdByUserId" AND actor."organizationId"=v_org
    LEFT JOIN public."Person" actor_person ON actor_person.id=actor."personId" AND actor_person."organizationId"=v_org),'[]'::jsonb)) INTO v_result;
  RETURN v_result;
END;
$function$;

COMMIT;
