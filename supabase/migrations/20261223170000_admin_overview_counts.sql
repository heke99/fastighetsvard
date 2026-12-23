BEGIN;

-- The authenticated admin_units_open_for_application count deliberately stays
-- outside this service-only aggregate, so its invoker RLS still uses the session.
CREATE FUNCTION public.admin_overview_counts(
  p_organization_id text, p_actor_user_id text, p_now timestamptz
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  permissions text[];
  move_day date := (p_now AT TIME ZONE 'Europe/Stockholm')::date;
  termination_day date := (p_now AT TIME ZONE 'UTC')::date;
  result jsonb := '{}'::jsonb;
BEGIN
  PERFORM public.assert_service_role();
  -- Match the global permission set in current_user_context. A property role
  -- must never confer access to an organization-wide count.
  SELECT ARRAY(
    SELECT DISTINCT rp.permission
    FROM public."UserRole" ur
    JOIN public."Role" r ON r.id = ur."roleId"
    JOIN public."RolePermission" rp ON rp."roleId" = r.id
    WHERE ur."userId" = u.id AND ur."propertyId" IS NULL
      AND (r."organizationId" IS NULL OR r."organizationId" = u."organizationId")
  ) INTO permissions
  FROM public."User" u
  WHERE u.id = p_actor_user_id AND u."organizationId" = p_organization_id AND u."isActive";
  IF NOT FOUND THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501'; END IF;

  IF permissions && ARRAY['*','units:*','units:read'] THEN
    SELECT jsonb_build_object(
      'totalUnits', count(*),
      'rentedUnits', count(*) FILTER (WHERE status = 'RENTED'),
      'upcomingUnits', count(*) FILTER (WHERE status = 'UPCOMING'),
      'forSaleUnits', count(*) FILTER (WHERE status IN ('FOR_SALE','BIDDING'))
    ) INTO result FROM public."Unit" WHERE "organizationId" = p_organization_id;
  END IF;
  IF permissions && ARRAY['*','listings:*','listings:read'] THEN
    result := result || jsonb_build_object('publishedListings', (
      SELECT count(*) FROM public."Listing" WHERE "organizationId" = p_organization_id AND status = 'PUBLISHED'
    ));
  END IF;
  IF permissions && ARRAY['*','applications:*','applications:read'] THEN
    result := result || jsonb_build_object('activeApplications', (
      SELECT count(*) FROM public."Application" WHERE "organizationId" = p_organization_id
        AND status IN ('DRAFT','SUBMITTED','RECEIVED','UNDER_REVIEW','NEEDS_SUPPLEMENT','QUALIFIED',
                       'VIEWING_OFFERED','VIEWING_BOOKED','OFFER_SENT','ACCEPTED','CONTRACT_SENT')
    ));
  END IF;
  IF permissions && ARRAY['*','contracts:*','contracts:read'] THEN
    result := result || jsonb_build_object('contractsAwaitingSignature', (
      SELECT count(*) FROM public."Contract" WHERE "organizationId" = p_organization_id
        AND status IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED')
    ));
    -- MoveInCase.contractId is unique. Use one scan for the overlapping worklists.
    SELECT result || jsonb_build_object(
      'upcomingMoveIns', count(*) FILTER (WHERE c."startDate" >= move_day AND c."startDate" < move_day + 31),
      'startedMoveIns', count(*) FILTER (WHERE c."startDate" < move_day),
      'missedMoveIns', count(*) FILTER (WHERE m."scheduledAt" < p_now),
      'unbookedMoveIns', count(*) FILTER (WHERE m."scheduledAt" IS NULL)
    ) INTO result
    FROM public."Contract" c JOIN public."MoveInCase" m ON m."contractId" = c.id
    WHERE c."organizationId" = p_organization_id AND m."organizationId" = p_organization_id
      AND c.status = 'ACTIVE' AND m.status IN ('PENDING','IN_PROGRESS');
  END IF;
  IF permissions && ARRAY['*','invoices:*','invoices:read'] THEN
    result := result || jsonb_build_object('overdueInvoices', (
      SELECT count(*) FROM public.admin_overdue_invoices WHERE "organizationId" = p_organization_id
    ));
  END IF;
  IF permissions && ARRAY['*','maintenance:*','maintenance:read'] THEN
    result := result || jsonb_build_object('activeMaintenanceRequests', (
      SELECT count(*) FROM public."MaintenanceRequest" WHERE "organizationId" = p_organization_id
        AND status NOT IN ('CLOSED','REJECTED')
    ));
  END IF;
  IF permissions && ARRAY['*','workorders:*','workorders:read'] THEN
    result := result || jsonb_build_object('urgentWorkOrders', (
      SELECT count(*) FROM public."WorkOrder" WHERE "organizationId" = p_organization_id
        AND priority = 'URGENT' AND status NOT IN ('DONE','APPROVED','INVOICED','CANCELLED')
    ));
  END IF;
  IF permissions && ARRAY['*','terminations:*','terminations:read'] THEN
    result := result || jsonb_build_object('upcomingMoveOuts', (
      SELECT count(*) FROM public."Termination" WHERE "organizationId" = p_organization_id
        AND "effectiveEndDate" BETWEEN termination_day AND termination_day + 30 AND status <> 'CANCELLED'
    ));
  END IF;
  IF permissions && ARRAY['*','webhooks:*','webhooks:read'] THEN
    result := result || jsonb_build_object('failedWebhooks', (
      SELECT count(*) FROM public."WebhookDelivery" WHERE "organizationId" = p_organization_id
        AND status IN ('FAILED','DEAD_LETTER')
    ));
  END IF;
  IF permissions && ARRAY['*','integrations:*','integrations:read'] THEN
    result := result || jsonb_build_object(
      'pendingReviewItems', (SELECT count(*) FROM public."SyncReviewItem"
        WHERE "organizationId" = p_organization_id AND status = 'PENDING'),
      'failedSyncJobs', (SELECT count(*) FROM public."IntegrationSyncJob"
        WHERE "organizationId" = p_organization_id AND status = 'FAILED')
    );
  END IF;
  RETURN result;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_overview_counts(text,text,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_overview_counts(text,text,timestamptz) TO service_role;

COMMIT;
