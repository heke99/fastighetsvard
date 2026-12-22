BEGIN;
-- This read model has no permission to initiate email or portal delivery. The
-- caller also checks trial switches. A test address does not imply consent.
CREATE OR REPLACE FUNCTION public.read_mail_trial_audience(p_org text,p_actor text,p_person text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET enable_nestloop=off SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_service_role();
  IF NOT EXISTS (
    SELECT FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId"=u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id=ur."roleId" AND r.slug='superadmin' AND r."isSystem"
      AND (r."organizationId" IS NULL OR r."organizationId"=p_org)
    JOIN public."RolePermission" rp ON rp."roleId"=r.id AND rp.permission='*'
    WHERE u."organizationId"=p_org AND u.id=p_actor AND u."isActive"
      AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL AND u."emailVerifiedAt" IS NOT NULL
  ) THEN RAISE EXCEPTION 'trial_not_allowed' USING ERRCODE='42501'; END IF;

  -- Group once instead of performing one correlated scan for each candidate,
  -- including when the import and this read happen before ANALYZE runs.
  WITH mailbox_counts AS MATERIALIZED (
    SELECT lower(btrim(email)) mailbox, count(*) > 1 AS shared
    FROM public."Person"
    WHERE "organizationId"=p_org AND lower(btrim(email)) ~ '^[a-z0-9._+-]+@example[.]invalid$'
    GROUP BY lower(btrim(email))
  ), accounts AS MATERIALIZED (
    SELECT DISTINCT "personId" pid FROM public."User"
    WHERE "organizationId"=p_org AND "isActive" AND "emailVerifiedAt" IS NOT NULL
      AND "personId" IS NOT NULL
  ), imported AS MATERIALIZED (
    SELECT item->>'personId' pid,jsonb_agg(DISTINCT j.id ORDER BY j.id) jobs
    FROM public."ImportJob" j CROSS JOIN LATERAL
      jsonb_array_elements(CASE WHEN jsonb_typeof(j."rowResults")='array' THEN j."rowResults" ELSE '[]'::jsonb END) item
    WHERE j."organizationId"=p_org AND j."importType"='contacts' AND j.status='COMPLETED'
      AND (p_person IS NULL OR item->>'personId'=p_person)
    GROUP BY item->>'personId'
  ), tenancies AS MATERIALIZED (
    SELECT cp."personId" pid,jsonb_agg(jsonb_build_object('property',u."propertyId",'building',u."buildingId",
      'address',pr.address,'label',b.name,'unit',u.id,'contract',c.id) ORDER BY c.id) homes
    FROM public."ContractParty" cp
    JOIN public."Contract" c ON c.id=cp."contractId" AND c."organizationId"=p_org
    JOIN public."Unit" u ON u.id=c."unitId" AND u."organizationId"=p_org
    JOIN public."Property" pr ON pr.id=u."propertyId" AND pr."organizationId"=p_org
    LEFT JOIN public."Building" b ON b.id=u."buildingId" AND b."propertyId"=pr.id AND b."organizationId"=p_org
    WHERE cp.role IN ('TENANT','CO_TENANT') AND public.current_tenancy(c)
      AND (p_person IS NULL OR cp."personId"=p_person)
    GROUP BY cp."personId"
  ), sample AS (
    SELECT p.id, concat_ws(' ',p."firstName",p."lastName") name,lower(btrim(p.email)) email,
      p."optionalNotificationsEnabled" AS optional, coalesce(i.jobs,'[]') AS imports, coalesce(t.homes,'[]') AS homes,
      a.pid IS NOT NULL AS portal, m.shared
    FROM public."Person" p JOIN mailbox_counts m ON m.mailbox=lower(btrim(p.email))
    LEFT JOIN accounts a ON a.pid=p.id
    LEFT JOIN imported i ON i.pid=p.id LEFT JOIN tenancies t ON t.pid=p.id
    WHERE p."organizationId"=p_org AND (p_person IS NULL OR p.id=p_person)
      AND NOT p."protectedIdentity" AND p."gdprAnonymizedAt" IS NULL
      AND (i.pid IS NOT NULL OR t.pid IS NOT NULL)
    ORDER BY p.id LIMIT 2001
  ) SELECT coalesce(jsonb_agg(sample ORDER BY id),'[]') INTO result FROM sample;
  IF jsonb_array_length(result)>2000 THEN RAISE EXCEPTION 'trial_limit' USING ERRCODE='22023'; END IF;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.read_mail_trial_audience(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_mail_trial_audience(text,text,text) TO service_role;
COMMIT;
