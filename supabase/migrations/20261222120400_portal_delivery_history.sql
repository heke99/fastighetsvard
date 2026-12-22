BEGIN;
CREATE FUNCTION public.portal_delivery_history(p_org text,p_actor text,p_offset integer,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_service_role();
  IF p_offset IS NULL OR p_offset<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'invalid_page' USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS (
    SELECT FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId"=u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id=ur."roleId" AND r.slug='superadmin' AND r."isSystem"
      AND (r."organizationId" IS NULL OR r."organizationId"=p_org)
    JOIN public."RolePermission" rp ON rp."roleId"=r.id AND rp.permission='*'
    WHERE u."organizationId"=p_org AND u.id=p_actor AND u."isActive"
      AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL AND u."emailVerifiedAt" IS NOT NULL
  ) THEN RAISE EXCEPTION 'history_not_allowed' USING ERRCODE='42501'; END IF;
  -- Never return the raw payload, delivery address, source text or provider errors.
  WITH jobs AS NOT MATERIALIZED (
    SELECT * FROM public."OutboxEvent" WHERE "organizationId"=p_org
      AND "eventType" IN ('portal.mail.notification','portal.mail.message','portal.mail.viewing')
  ), page AS (
    SELECT * FROM jobs ORDER BY "createdAt" DESC,id DESC LIMIT p_limit OFFSET p_offset
  )
  SELECT jsonb_build_object('total',(SELECT count(*) FROM jobs),'items',
    coalesce(jsonb_agg(jsonb_build_object(
      'id',j.id,'created',j."createdAt",'completed',j."completedAt",'attempts',j."attemptCount",
      'recipient',CASE WHEN j.payload->>'personId' IS NOT NULL THEN
        left(encode(sha256(convert_to(jsonb_build_array(p_org,j.payload->>'personId')::text,'UTF8')),'hex'),16) END,
      'provider',j.payload->>'providerId','portalRead',coalesce(m."readAt",n."readAt"),
      'status',CASE WHEN j.status='COMPLETED' THEN
        coalesce(j.payload->>'providerStatus',j.payload->>'deliveryOutcome','completed') ELSE j.status END,
      'reason',CASE WHEN j."lastError" IN ('retry_window_expired','recipient_or_source_no_longer_eligible',
        'email_delivery_unknown','email_delivery_permanent','email_delivery_temporary','email_delivery_failed')
        THEN j."lastError" END,
      'events',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',key,'time',value->>'time')
          ORDER BY (value->>'time')::timestamptz,key)
        FROM jsonb_each(j.payload->'providerEvents') WHERE key IN
         ('sent','delivery_delayed','delivered','failed','suppressed','bounced','complained')),'[]'::jsonb)
    ) ORDER BY j."createdAt" DESC,j.id DESC),'[]'::jsonb)) INTO result
  FROM page j LEFT JOIN public."Message" m ON j."eventType"='portal.mail.message'
    AND m.id=j."aggregateId" AND m."organizationId"=p_org AND m."recipientPersonId"=j.payload->>'personId'
  LEFT JOIN public."Notification" n ON j."eventType"='portal.mail.notification'
    AND n.id=j."aggregateId" AND n."organizationId"=p_org AND n."personId"=j.payload->>'personId';
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.portal_delivery_history(text,text,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.portal_delivery_history(text,text,integer,integer) TO service_role;
COMMIT;
