BEGIN;
-- K36/K52: preserve inbox copies, exclude protected recipients from staff email.
CREATE OR REPLACE FUNCTION public.staff_message_review_rows(p_property_id text, p_important boolean, p_building_id text)
RETURNS TABLE ("personId" text, name text, "activeAccount" boolean, mailbox text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT r.*, CASE WHEN NOT p."protectedIdentity" AND r."activeAccount" AND lower(btrim(p.email)) ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    AND EXISTS (SELECT 1 FROM public."User" u WHERE u."organizationId"=p."organizationId"
      AND u."personId"=p.id AND u."isActive" AND u."emailVerifiedAt" IS NOT NULL AND u.email=lower(btrim(p.email)))
    THEN lower(btrim(p.email)) END
  FROM public.staff_message_recipients(p_property_id,p_important,p_building_id) r
  JOIN public."Person" p ON p.id=r."personId" AND p."organizationId"=public.current_app_organization_id()
$$;
REVOKE ALL ON FUNCTION public.staff_message_review_rows(text,boolean,text) FROM PUBLIC, anon, authenticated, service_role;


-- Service-only: validate the precise message, dwelling scope and approved address
-- in one query. A deleted building must not broaden the selection to its property.
CREATE OR REPLACE FUNCTION public.staff_mail_is_current(p_org text, p_job text, p_person text, p_mailbox text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,extensions,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public."OutboxEvent" job
    JOIN public."Message" m ON m.id=job."aggregateId" AND m."organizationId"=p_org
    JOIN public."Person" p ON p.id=m."recipientPersonId" AND p."organizationId"=p_org
      AND NOT p."protectedIdentity" AND p."gdprAnonymizedAt" IS NULL
      AND lower(btrim(p.email))=p_mailbox AND (m."isImportant" OR p."optionalNotificationsEnabled")
    JOIN public."StaffMessageBatch" b ON b.id=m."staffMessageBatchId" AND b."organizationId"=p_org
    JOIN public."ContractParty" party ON party."personId"=m."recipientPersonId" AND party.role IN ('TENANT','CO_TENANT')
    JOIN public."Contract" c ON c.id=party."contractId" AND c."organizationId"=p_org
    JOIN public."Unit" u ON u.id=c."unitId" AND u."organizationId"=p_org AND u."propertyId"=b."propertyId"
    WHERE job."organizationId"=p_org AND job.id=p_job AND job."eventType"='portal.mail.message'
      AND m."recipientPersonId"=p_person AND m."readAt" IS NULL
      AND job.payload->>'reviewedMailbox'=encode(digest(convert_to(job.id || ':' || p_mailbox,'UTF8'),'sha256'),'hex')
      AND ((b."buildingId" IS NULL AND b."buildingName" IS NULL) OR b."buildingId"=u."buildingId")
      AND c.status='ACTIVE' AND public.rental_period_is_current(c."startDate",c."endDate",(
        SELECT min(t."effectiveEndDate") FROM public."Termination" t
        WHERE t."organizationId"=p_org AND t."contractId"=c.id
          AND t.status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED')
      ))
  );
$$;
REVOKE ALL ON FUNCTION public.staff_mail_is_current(text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_mail_is_current(text,text,text,text) TO service_role;

COMMIT;
