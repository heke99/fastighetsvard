BEGIN;

CREATE VIEW public.admin_unit_report_export
WITH (security_invoker = true)
AS
SELECT
  u."id",
  u."organizationId",
  u."unitNumber",
  u."type",
  u."address",
  u."city",
  u."status",
  u."rent",
  p."name" AS "propertyName",
  contract."contractNumber",
  tenant."firstName",
  tenant."lastName"
FROM public."Unit" u
LEFT JOIN public."Property" p
  ON p."id" = u."propertyId" AND p."organizationId" = u."organizationId"
LEFT JOIN LATERAL (
  SELECT c."id", c."contractNumber"
  FROM public."Contract" c
  WHERE c."unitId" = u."id" AND c."organizationId" = u."organizationId" AND c."status" = 'ACTIVE'
  ORDER BY c."startDate" DESC, c."id"
  LIMIT 1
) contract ON true
LEFT JOIN LATERAL (
  SELECT person."firstName", person."lastName"
  FROM public."ContractParty" party
  JOIN public."Person" person
    ON person."id" = party."personId" AND person."organizationId" = u."organizationId"
  WHERE party."contractId" = contract."id" AND party."role" = 'TENANT'
  ORDER BY party."id"
  LIMIT 1
) tenant ON true;

REVOKE ALL ON public.admin_unit_report_export FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.admin_unit_report_export TO service_role;

CREATE OR REPLACE FUNCTION public.admin_report_metrics(
  p_organization_id text,
  p_now timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  local_today date := (p_now AT TIME ZONE 'Europe/Stockholm')::date;
  period_start_utc timestamp :=
    ((local_today - 89)::timestamp AT TIME ZONE 'Europe/Stockholm') AT TIME ZONE 'UTC';
  period_end_utc timestamp := p_now AT TIME ZONE 'UTC';
BEGIN
  PERFORM public.assert_service_role();
  RETURN jsonb_build_object(
    'unitsByStatus', coalesce((
      SELECT jsonb_agg(jsonb_build_object('status', grouped.status, '_count', grouped.total) ORDER BY grouped.status)
      FROM (
        SELECT status::text AS status, count(*) AS total
        FROM public."Unit"
        WHERE "organizationId" = p_organization_id
        GROUP BY status
      ) grouped
    ), '[]'::jsonb),
    'applicationsByStatus', coalesce((
      SELECT jsonb_agg(jsonb_build_object('status', grouped.status, '_count', grouped.total) ORDER BY grouped.status)
      FROM (
        SELECT status::text AS status, count(*) AS total
        FROM public."Application"
        WHERE "organizationId" = p_organization_id
        GROUP BY status
      ) grouped
    ), '[]'::jsonb),
    'maintenanceByStatus', coalesce((
      SELECT jsonb_agg(jsonb_build_object('status', grouped.status, '_count', grouped.total) ORDER BY grouped.status)
      FROM (
        SELECT status::text AS status, count(*) AS total
        FROM public."MaintenanceRequest"
        WHERE "organizationId" = p_organization_id
        GROUP BY status
      ) grouped
    ), '[]'::jsonb),
    'workOrderCosts', jsonb_build_object(
      '_count', (SELECT count(*) FROM public."WorkOrder" WHERE "organizationId" = p_organization_id),
      '_sum', jsonb_build_object(
        'cost', (SELECT coalesce(sum(cost), 0) FROM public."WorkOrder" WHERE "organizationId" = p_organization_id)
      )
    ),
    'moveIns', (
      SELECT count(*) FROM public."MoveInCase"
      WHERE "organizationId" = p_organization_id AND status = 'COMPLETED'
        AND "completedAt" >= period_start_utc AND "completedAt" <= period_end_utc
    ),
    'moveOuts', (
      SELECT count(*) FROM public."Termination"
      WHERE "organizationId" = p_organization_id AND status <> 'CANCELLED'
        AND "requestedAt" >= period_start_utc AND "requestedAt" <= period_end_utc
    ),
    'listingStats', jsonb_build_object('_count', (SELECT count(*) FROM public."Listing" WHERE "organizationId" = p_organization_id))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_report_metrics(text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_report_metrics(text, timestamptz) TO service_role;

COMMIT;
