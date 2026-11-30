BEGIN;

-- Preserve the canonical inclusive Swedish calendar-day rule while allowing
-- every projection in one report to use the same explicit reference instant.
CREATE FUNCTION public.rental_period_is_current(
  p_start timestamp, p_end timestamp, p_confirmed_end timestamp, p_reference_day date
) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog
AS $function$
  SELECT p_reference_day >= p_start::date
    AND (p_end IS NULL OR p_reference_day <= p_end::date)
    AND (p_confirmed_end IS NULL OR p_reference_day <= p_confirmed_end::date)
$function$;

CREATE OR REPLACE FUNCTION public.rental_period_is_current(
  p_start timestamp, p_end timestamp, p_confirmed_end timestamp
) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog
AS $function$
  SELECT public.rental_period_is_current(p_start, p_end, p_confirmed_end,
    (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date)
$function$;

-- One row per eligible Unit. Contract parties and multiple contract periods
-- cannot multiply the numerator. Operational status remains a separate fact.
CREATE FUNCTION public.rental_occupancy_units(
  p_organization_id text, p_now timestamptz DEFAULT now(),
  p_property_id text DEFAULT NULL, p_unit_type text DEFAULT NULL
) RETURNS TABLE(unit_id text, occupancy_status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_day date := (p_now AT TIME ZONE 'Europe/Stockholm')::date;
BEGIN
  PERFORM public.assert_service_role();
  IF p_now IS NULL OR (p_unit_type IS NOT NULL AND p_unit_type <> ALL(enum_range(NULL::public."UnitType")::text[])) THEN
    RAISE EXCEPTION 'invalid_occupancy_filters' USING ERRCODE='22023';
  END IF;
  IF p_property_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public."Property" WHERE id=p_property_id AND "organizationId"=p_organization_id) THEN
    RAISE EXCEPTION 'property_not_available' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  WITH eligible AS MATERIALIZED (
    SELECT u.id, u.status, EXISTS (
      SELECT 1 FROM public."Contract" c
      LEFT JOIN LATERAL (
        SELECT min(t."effectiveEndDate") AS end_at
        FROM public."Termination" t
        WHERE t."contractId"=c.id AND t."organizationId"=p_organization_id
          AND t.status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED')
      ) confirmed_end ON true
      WHERE c."unitId"=u.id AND c."organizationId"=p_organization_id AND c.status='ACTIVE'
        AND public.rental_period_is_current(c."startDate",c."endDate",confirmed_end.end_at,v_day)
    ) AS occupied
    FROM public."Unit" u
    JOIN public."Property" p ON p.id=u."propertyId" AND p."organizationId"=p_organization_id
    WHERE u."organizationId"=p_organization_id
      AND u.type NOT IN ('APARTMENT_SALE','PROPERTY_SALE')
      AND u.status NOT IN ('FOR_SALE','BIDDING','SOLD','ARCHIVED','NOT_RENTABLE')
      AND (p_property_id IS NULL OR u."propertyId"=p_property_id)
      AND (p_unit_type IS NULL OR u.type::text=p_unit_type)
  )
  SELECT e.id, CASE WHEN e.occupied THEN 'OCCUPIED' WHEN e.status IN ('PUBLISHED','APPLICATION_OPEN') THEN 'AVAILABLE' ELSE 'VACANT' END
  FROM eligible e;
END;
$function$;

-- The dashboard uses the same population as report groups, drill-through and
-- exports, with report authorization checked again at the database boundary.
CREATE FUNCTION public.rental_occupancy_summary(
  p_organization_id text, p_actor_user_id text,
  p_property_id text DEFAULT NULL, p_unit_type text DEFAULT NULL,
  p_now timestamptz DEFAULT now()
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  IF NOT EXISTS (
    SELECT 1 FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId"=u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id=ur."roleId" AND r.slug NOT IN ('tenant','contractor')
      AND ((r."organizationId" IS NULL AND r."isSystem") OR r."organizationId"=p_organization_id)
    JOIN public."RolePermission" rp ON rp."roleId"=r.id
    WHERE u.id=p_actor_user_id AND u."organizationId"=p_organization_id AND u."isActive" AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL
      AND rp.permission IN ('*','reports:*','reports:read')
  ) THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
  RETURN (
    SELECT jsonb_build_object(
      'referenceDay',(p_now AT TIME ZONE 'Europe/Stockholm')::date,
      'eligible',count(*),'occupied',count(*) FILTER(WHERE occupancy_status='OCCUPIED'),
      'available',count(*) FILTER(WHERE occupancy_status='AVAILABLE'),'vacant',count(*) FILTER(WHERE occupancy_status='VACANT'),
      'property',(SELECT jsonb_build_object('id',p.id,'name',p.name) FROM public."Property" p WHERE p.id=p_property_id AND p."organizationId"=p_organization_id),
      'unitType',p_unit_type)
    FROM public.rental_occupancy_units(p_organization_id,p_now,p_property_id,p_unit_type)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rental_period_is_current(timestamp,timestamp,timestamp,date) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.rental_period_is_current(timestamp,timestamp,timestamp) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.rental_occupancy_units(text,timestamptz,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.rental_occupancy_summary(text,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rental_period_is_current(timestamp,timestamp,timestamp,date) TO service_role;
GRANT EXECUTE ON FUNCTION public.rental_period_is_current(timestamp,timestamp,timestamp) TO service_role;
GRANT EXECUTE ON FUNCTION public.rental_occupancy_units(text,timestamptz,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rental_occupancy_summary(text,text,text,text,timestamptz) TO service_role;

-- One filtered relation supplies summary, comparison, drill-through and export.
-- Only stock is a current snapshot; dated cohorts never imply past occupancy.
CREATE OR REPLACE FUNCTION public.report_workspace(
  p_organization_id text, p_actor_user_id text, p_from date, p_to date,
  p_property_id text DEFAULT NULL, p_unit_type text DEFAULT NULL,
  p_metric text DEFAULT NULL, p_status text DEFAULT NULL, p_currency text DEFAULT NULL,
  p_period text DEFAULT 'current', p_offset integer DEFAULT 0, p_limit integer DEFAULT 50,
  p_now timestamptz DEFAULT now()
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
  v_read boolean;
  v_export boolean;
  v_days integer;
  v_today date := (p_now AT TIME ZONE 'Europe/Stockholm')::date;
  v_result jsonb;
BEGIN
  PERFORM public.assert_service_role();
  SELECT bool_or(rp.permission IN ('*','reports:*','reports:read')),
         bool_or(rp.permission IN ('*','reports:*','reports:export')) INTO v_read,v_export
    FROM public."User" u JOIN public."UserRole" ur ON ur."userId"=u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id=ur."roleId" AND r.slug NOT IN ('tenant','contractor')
      AND ((r."organizationId" IS NULL AND r."isSystem") OR r."organizationId"=p_organization_id)
    JOIN public."RolePermission" rp ON rp."roleId"=r.id
    WHERE u.id=p_actor_user_id AND u."organizationId"=p_organization_id AND u."isActive" AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL;
  IF NOT coalesce(v_read,false) OR (p_limit=0 AND NOT coalesce(v_export,false)) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to-p_from > 3660
    OR p_from < '1970-01-01'::date OR p_to > '2200-12-31'::date OR p_now IS NULL
    OR p_offset IS NULL OR p_offset < 0 OR p_limit IS NULL OR p_limit NOT BETWEEN 0 AND 500
    OR (p_limit=0 AND p_offset<>0) OR p_period IS NULL OR p_period NOT IN ('current','previous','snapshot')
    OR (p_metric IS NOT NULL AND p_metric NOT IN ('units','occupancy','applications','maintenance','work_orders','move_ins','terminations','listings','invoices'))
    OR (p_unit_type IS NOT NULL AND p_unit_type <> ALL(enum_range(NULL::public."UnitType")::text[]))
    OR (p_status IS NOT NULL AND p_status !~ '^([A-Z_]{1,40}|ordinary|overdue)$')
    OR (p_currency IS NOT NULL AND p_currency !~ '^[A-Z]{3}$') THEN
    RAISE EXCEPTION 'invalid_report_filters' USING ERRCODE='22023';
  END IF;
  IF p_property_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public."Property" WHERE id=p_property_id AND "organizationId"=p_organization_id) THEN
    RAISE EXCEPTION 'property_not_available' USING ERRCODE='42501';
  END IF;
  v_days := p_to-p_from+1;
  WITH unit_scope AS MATERIALIZED (
    SELECT u.id,u."propertyId",u."unitNumber",u.type::text AS unit_type,u.status::text AS unit_status,u.rent,
      coalesce(p.name,'Fastighet saknas') AS property_name
    FROM public."Unit" u LEFT JOIN public."Property" p ON p.id=u."propertyId" AND p."organizationId"=p_organization_id
    WHERE u."organizationId"=p_organization_id
  ), raw_rows AS (
    SELECT 'units'::text AS kind,u.id,u."unitNumber" AS number,u.unit_status AS status,NULL::date AS day,
      u.id AS unit_id,u."propertyId" AS property_id,u.property_name,u."unitNumber" AS unit_number,u.unit_type,
      u.rent AS amount,0::numeric AS paid,'SEK'::text AS currency,false AS credit,false AS overdue,0::numeric AS overdue_balance,NULL::text AS contract_id
    FROM unit_scope u
    UNION ALL
    SELECT 'occupancy',u.id,u."unitNumber",o.occupancy_status,v_today,
      u.id,u."propertyId",u.property_name,u."unitNumber",u.unit_type,
      u.rent,0,'SEK',false,false,0,NULL
    FROM public.rental_occupancy_units(p_organization_id,p_now,p_property_id,p_unit_type) o
    JOIN unit_scope u ON u.id=o.unit_id
    UNION ALL
    SELECT 'applications',a.id,left(a.id,8),a.status::text,((a."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Stockholm')::date,
      u.id,u."propertyId",u.property_name,u."unitNumber",u.unit_type,0,0,NULL,false,false,0,NULL
    FROM public."Application" a JOIN public."Listing" l ON l.id=a."listingId" AND l."organizationId"=p_organization_id
    LEFT JOIN unit_scope u ON u.id=l."unitId" WHERE a."organizationId"=p_organization_id
    UNION ALL
    SELECT 'maintenance',m.id,m."requestNumber"::text,m.status::text,((m."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Stockholm')::date,
      u.id,coalesce(u."propertyId",m."propertyId"),coalesce(u.property_name,p.name,'Plats ej angiven'),u."unitNumber",u.unit_type,0,0,NULL,false,false,0,NULL
    FROM public."MaintenanceRequest" m LEFT JOIN unit_scope u ON u.id=m."unitId"
    LEFT JOIN public."Property" p ON p.id=m."propertyId" AND p."organizationId"=p_organization_id WHERE m."organizationId"=p_organization_id
    UNION ALL
    SELECT 'work_orders',w.id,w."orderNumber"::text,w.status::text,((w."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Stockholm')::date,
      u.id,coalesce(u."propertyId",m."propertyId"),coalesce(u.property_name,p.name,'Plats ej angiven'),u."unitNumber",u.unit_type,coalesce(w.cost,0),0,'SEK',false,false,0,NULL
    FROM public."WorkOrder" w LEFT JOIN public."MaintenanceRequest" m ON m.id=w."requestId" AND m."organizationId"=p_organization_id
    LEFT JOIN unit_scope u ON u.id=m."unitId" LEFT JOIN public."Property" p ON p.id=m."propertyId" AND p."organizationId"=p_organization_id WHERE w."organizationId"=p_organization_id
    UNION ALL
    SELECT 'move_ins',m.id,c."contractNumber",m.status,((m."completedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Stockholm')::date,
      u.id,u."propertyId",u.property_name,u."unitNumber",u.unit_type,0,0,NULL,false,false,0,c.id
    FROM public."MoveInCase" m JOIN public."Contract" c ON c.id=m."contractId" AND c."organizationId"=p_organization_id
    LEFT JOIN unit_scope u ON u.id=m."unitId" WHERE m."organizationId"=p_organization_id AND m.status='COMPLETED'
    UNION ALL
    SELECT 'terminations',t.id,c."contractNumber",t.status::text,((t."requestedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Stockholm')::date,
      u.id,u."propertyId",u.property_name,u."unitNumber",u.unit_type,0,0,NULL,false,false,0,c.id
    FROM public."Termination" t JOIN public."Contract" c ON c.id=t."contractId" AND c."organizationId"=p_organization_id
    LEFT JOIN unit_scope u ON u.id=c."unitId" WHERE t."organizationId"=p_organization_id AND t.status<>'CANCELLED'
    UNION ALL
    SELECT 'listings',l.id,left(l.id,8),l.status::text,((l."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Stockholm')::date,
      u.id,u."propertyId",u.property_name,u."unitNumber",u.unit_type,0,0,NULL,false,false,0,NULL
    FROM public."Listing" l LEFT JOIN unit_scope u ON u.id=l."unitId" WHERE l."organizationId"=p_organization_id
    UNION ALL
    SELECT 'invoices',i.id,i."invoiceNumber",i.status::text,i."invoiceDate"::date,
      u.id,u."propertyId",coalesce(u.property_name,'Objekt ej angivet'),u."unitNumber",u.unit_type,
      CASE WHEN i."isCreditNote" THEN -abs(i."totalAmount") ELSE i."totalAmount" END,
      CASE WHEN i."isCreditNote" THEN -abs(i."paidAmount") ELSE i."paidAmount" END,upper(trim(i.currency)),i."isCreditNote",
      NOT i."isCreditNote" AND i."totalAmount">i."paidAmount" AND i.status IN ('SENT','PARTIALLY_PAID','OVERDUE','REMINDED','COLLECTION') AND i."dueDate"::date<v_today,
      CASE WHEN NOT i."isCreditNote" AND i."totalAmount">i."paidAmount" AND i.status IN ('SENT','PARTIALLY_PAID','OVERDUE','REMINDED','COLLECTION') AND i."dueDate"::date<v_today THEN i."totalAmount"-i."paidAmount" ELSE 0 END,c.id
    FROM public."Invoice" i LEFT JOIN public."Contract" c ON c.id=i."contractId" AND c."organizationId"=p_organization_id
    LEFT JOIN unit_scope u ON u.id=coalesce(i."unitId",c."unitId") WHERE i."organizationId"=p_organization_id AND i.status NOT IN ('DRAFT','CANCELLED')
  ), scoped AS MATERIALIZED (
    SELECT r.*,CASE WHEN kind IN ('units','occupancy') THEN 'snapshot' WHEN day BETWEEN p_from AND p_to THEN 'current' ELSE 'previous' END AS period
    FROM raw_rows r WHERE (p_property_id IS NULL OR property_id=p_property_id) AND (p_unit_type IS NULL OR unit_type=p_unit_type)
      AND (kind IN ('units','occupancy') OR day BETWEEN p_from-v_days AND p_to)
  ), grouped AS (
    SELECT period,kind,status,currency,count(*) AS count,coalesce(sum(amount),0) AS amount,coalesce(sum(paid),0) AS paid,
      count(*) FILTER(WHERE NOT credit) AS ordinary_count,count(*) FILTER(WHERE overdue) AS overdue_count,coalesce(sum(overdue_balance),0) AS overdue_balance
    FROM scoped GROUP BY period,kind,status,currency
  ), detail AS MATERIALIZED (
    SELECT * FROM scoped WHERE kind=p_metric AND period=CASE WHEN p_metric IN ('units','occupancy') THEN 'snapshot' ELSE p_period END
      AND (p_status IS NULL OR (p_status='ordinary' AND NOT credit) OR (p_status='overdue' AND overdue) OR status=p_status)
      AND (p_currency IS NULL OR currency=p_currency)
  ), page AS (
    SELECT * FROM detail ORDER BY day DESC NULLS LAST,id LIMIT NULLIF(p_limit,0) OFFSET p_offset
  )
  SELECT jsonb_build_object(
    'from',p_from,'to',p_to,'previousFrom',p_from-v_days,'previousTo',p_from-1,'days',v_days,'asOf',p_now,'occupancyReferenceDay',v_today,
    'property',(SELECT jsonb_build_object('id',id,'name',name) FROM public."Property" WHERE id=p_property_id AND "organizationId"=p_organization_id),
    'groups',coalesce((SELECT jsonb_agg(to_jsonb(g) ORDER BY period,kind,status,currency) FROM grouped g),'[]'::jsonb),
    'total',(SELECT count(*) FROM detail),
    'rows',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY day DESC NULLS LAST,id) FROM page p),'[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.report_workspace(text,text,date,date,text,text,text,text,text,text,integer,integer,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.report_workspace(text,text,date,date,text,text,text,text,text,text,integer,integer,timestamptz) TO service_role;

COMMIT;
