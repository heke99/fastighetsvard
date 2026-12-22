BEGIN;
-- K82. Bind a paginated report to every selected detail row, including
-- off-page changes that do not affect counts or financial totals.
CREATE OR REPLACE FUNCTION public.report_workspace(p_organization_id text, p_actor_user_id text, p_from date, p_to date, p_property_id text DEFAULT NULL::text, p_unit_type text DEFAULT NULL::text, p_metric text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_currency text DEFAULT NULL::text, p_period text DEFAULT 'current'::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 50, p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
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
      overdue.balance > 0,overdue.balance,c.id
    FROM public."Invoice" i
    CROSS JOIN LATERAL (SELECT public.invoice_overdue_balance(
      i.status,i."isCreditNote",i."totalAmount",i."paidAmount",i."dueDate"::date,v_today) AS balance) overdue
    LEFT JOIN public."Contract" c ON c.id=i."contractId" AND c."organizationId"=p_organization_id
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
    'detailRevision',(SELECT encode(sha256(coalesce(string_agg(
      sha256(convert_to(to_jsonb(d)::text,'UTF8')), ''::bytea ORDER BY d.day DESC NULLS LAST,d.id
    ), ''::bytea)), 'hex') FROM detail d),
    'rows',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY day DESC NULLS LAST,id) FROM page p),'[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$function$;
COMMIT;
