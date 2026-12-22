BEGIN;

CREATE OR REPLACE FUNCTION public.current_person_inbox_context(p_entity_type text, p_entity_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE v_person text := public.current_app_person_id(); v_org text := public.current_app_organization_id(); v_result jsonb;
BEGIN
  IF v_person IS NULL OR v_org IS NULL THEN RETURN NULL; END IF;
  IF p_entity_type = 'maintenance_request' THEN
    SELECT jsonb_build_object('label', 'Öppna felanmälan #' || r."requestNumber", 'href', '/mina-sidor/felanmalan/' || r.id) INTO v_result
      FROM public."MaintenanceRequest" r WHERE r.id = p_entity_id AND r."personId" = v_person AND r."organizationId" = v_org;
  ELSIF p_entity_type = 'contract' THEN
    SELECT jsonb_build_object('label', 'Öppna avtal ' || c."contractNumber", 'href', '/mina-sidor/avtal/' || c.id) INTO v_result
      FROM public."Contract" c WHERE c.id = p_entity_id AND c."organizationId" = v_org
        AND EXISTS (SELECT 1 FROM public."ContractParty" cp WHERE cp."contractId" = c.id AND cp."personId" = v_person);
  ELSIF p_entity_type = 'application' THEN
    SELECT jsonb_build_object('label', 'Öppna din ansökan', 'href', '/mina-sidor/ansokningar/' || a.id) INTO v_result
      FROM public."Application" a WHERE a.id = p_entity_id AND a."organizationId" = v_org
        AND EXISTS (SELECT 1 FROM public."ApplicationMember" am WHERE am."applicationId" = a.id AND am."personId" = v_person);
  ELSIF p_entity_type = 'viewing' THEN
    SELECT jsonb_build_object('label', 'Öppna din visning', 'href', '/mina-sidor/visningar?bokning=' || a.id || '#visning-' || a.id) INTO v_result
      FROM public."Viewing" v JOIN public."ViewingAttendee" a ON a."viewingId" = v.id
      WHERE v.id = p_entity_id AND v."organizationId" = v_org AND a."personId" = v_person
        AND a.status IN ('BOOKED','WAITLISTED') AND v."startsAt" > CURRENT_TIMESTAMP LIMIT 1;
  ELSIF p_entity_type = 'staff_message' THEN
    -- Start from the recipient's own message, never an arbitrary property ID.
    -- A deleted building does not widen a building-specific batch.
    SELECT CASE WHEN count(*)=1 THEN jsonb_agg(link)->0
      WHEN count(*)>1 THEN jsonb_build_object('choices',jsonb_agg(link ORDER BY link->>'label',link->>'href'))
      END INTO v_result
    FROM (
      SELECT DISTINCT jsonb_build_object('label', concat_ws(' · ',coalesce(building.name,'Mitt boende'),u.address,u."unitNumber"),
        'href','/mina-sidor/boende#boende-' || u.id) AS link
      FROM public."Message" m
      JOIN public."StaffMessageBatch" b ON b.id=m."staffMessageBatchId" AND b."organizationId"=v_org
      JOIN public."Unit" u ON u."propertyId"=b."propertyId" AND u."organizationId"=v_org
      LEFT JOIN public."Building" building ON building.id=u."buildingId" AND building."organizationId"=v_org
        AND building."propertyId"=b."propertyId"
      JOIN public."Contract" c ON c."unitId"=u.id AND c."organizationId"=v_org
      JOIN public."ContractParty" cp ON cp."contractId"=c.id AND cp."personId"=v_person AND cp.role IN ('TENANT','CO_TENANT')
      WHERE m.id=p_entity_id AND m."organizationId"=v_org AND m."recipientPersonId"=v_person
        AND ((b."buildingId" IS NULL AND b."buildingName" IS NULL) OR b."buildingId"=building.id)
        AND c.status='ACTIVE' AND public.rental_period_is_current(c."startDate", c."endDate", (
          SELECT min(t."effectiveEndDate") FROM public."Termination" t
          WHERE t."contractId" = c.id AND t."organizationId" = v_org
            AND t.status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED')
        ))
    ) choices;
  ELSIF p_entity_type = 'property' THEN
    SELECT jsonb_build_object('label', 'Öppna information om ditt boende', 'href', '/mina-sidor/boende#boende-' || u.id) INTO v_result
      FROM public."Contract" c JOIN public."Unit" u ON u.id = c."unitId" AND u."organizationId" = v_org
      WHERE u."propertyId" = p_entity_id AND c."organizationId" = v_org AND c.status = 'ACTIVE'
        AND public.rental_period_is_current(c."startDate", c."endDate", (
          SELECT min(t."effectiveEndDate") FROM public."Termination" t
          WHERE t."contractId" = c.id AND t."organizationId" = v_org
            AND t.status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED')
        ))
        AND EXISTS (SELECT 1 FROM public."ContractParty" cp WHERE cp."contractId" = c.id AND cp."personId" = v_person AND cp.role IN ('TENANT','CO_TENANT'))
      ORDER BY c."createdAt" DESC, c.id LIMIT 1;
  END IF;
  RETURN v_result;
END;
$function$;

COMMIT;
