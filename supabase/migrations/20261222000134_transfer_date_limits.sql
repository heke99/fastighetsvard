BEGIN;

CREATE OR REPLACE FUNCTION public.current_admin_internal_transfers(p_offset integer DEFAULT 0,p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_items jsonb;
  v_total bigint;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_org IS NULL OR NOT public.app_has_permission('contracts:read') OR NOT EXISTS (SELECT 1 FROM public."User" u
      JOIN public."UserRole" ur ON ur."userId" = u.id AND ur."propertyId" IS NULL
      JOIN public."Role" r ON r.id = ur."roleId" AND r.slug NOT IN ('tenant','contractor')
        AND (r."organizationId" IS NULL OR r."organizationId" = u."organizationId")
      WHERE u.id = public.current_app_user_id() AND u."authUserId" = auth.uid()
        AND u."isActive" AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL
        AND u."organizationId" = public.current_app_organization_id()) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT count(*) INTO v_total FROM public."InternalTransferCase" WHERE "organizationId" = v_org;
  SELECT coalesce(jsonb_agg(row_data ORDER BY pending DESC,created_at DESC,id),'[]'::jsonb) INTO v_items
  FROM (
    SELECT x.id,x.status = 'PENDING' AS pending,x."createdAt" AS created_at,
      jsonb_build_object('id',x.id,'status',x.status,'version',x.version,'createdAt',x."createdAt",
        'oldContractId',x."oldContractId",'approvedEndDate',x."approvedEndDate",'terminationId',x."terminationId",
        'responsibleUserId',x."responsibleUserId",'responsibleName',CASE WHEN handler_person."protectedIdentity" THEN 'Skyddad handläggare'
          ELSE nullif(concat_ws(' ',handler_person."firstName",handler_person."lastName"),'') END,
        'newContract',jsonb_build_object('id',n.id,'contractNumber',n."contractNumber",'status',n.status,
          'startDate',n."startDate",'address',nu.address),
        'oldContract',CASE WHEN old.id IS NOT NULL THEN jsonb_build_object('id',old.id,'contractNumber',old."contractNumber",
          'status',old.status,'startDate',old."startDate",'address',ou.address) END,
        'oldContractOptions',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'contractNumber',c."contractNumber",
          'address',u.address,'noticePeriodMonths',c."noticePeriodMonths",'endDate',c."endDate"::date,'earliestEndDate',
          (date_trunc('month',CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')
            + make_interval(months => c."noticePeriodMonths" + 1) - interval '1 day')::date) ORDER BY c."contractNumber",c.id)
          FROM public."Contract" c JOIN public."Unit" u ON u.id = c."unitId" AND u."organizationId" = v_org
          WHERE c."organizationId" = v_org AND c.status = 'ACTIVE' AND c.id <> n.id AND c."unitId" <> n."unitId"
            AND EXISTS (SELECT 1 FROM public."ContractParty" cp WHERE cp."contractId" = c.id AND cp."personId" = x."personId"
              AND cp.role IN ('TENANT','CO_TENANT'))
            AND public.rental_period_is_current(c."startDate",c."endDate",(
              SELECT min(t."effectiveEndDate") FROM public."Termination" t
              WHERE t."contractId" = c.id AND t."organizationId" = v_org
                AND t.status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED')))
            AND NOT EXISTS (SELECT 1 FROM public."Termination" t WHERE t."contractId" = c.id
              AND t.status IN ('REQUESTED','CONFIRMED','INSPECTION_BOOKED'))),'[]'::jsonb)) AS row_data
    FROM public."InternalTransferCase" x
    JOIN public."Contract" n ON n.id = x."newContractId" AND n."organizationId" = v_org
    JOIN public."Unit" nu ON nu.id = n."unitId" AND nu."organizationId" = v_org
    LEFT JOIN public."Contract" old ON old.id = x."oldContractId" AND old."organizationId" = v_org
    LEFT JOIN public."Unit" ou ON ou.id = old."unitId" AND ou."organizationId" = v_org
    LEFT JOIN public."User" handler ON handler.id = x."responsibleUserId" AND handler."organizationId" = v_org
    LEFT JOIN public."Person" handler_person ON handler_person.id = handler."personId" AND handler_person."organizationId" = v_org
    WHERE x."organizationId" = v_org
    ORDER BY (x.status = 'PENDING') DESC,x."createdAt" DESC,x.id
    OFFSET greatest(coalesce(p_offset,0),0) LIMIT least(greatest(coalesce(p_limit,50),1),100)
  ) case_rows;
  RETURN jsonb_build_object('items',v_items,'total',v_total);
END
$function$;

COMMIT;
