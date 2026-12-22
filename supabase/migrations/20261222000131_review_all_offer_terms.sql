BEGIN;

CREATE OR REPLACE FUNCTION public.review_current_rental_offer(p_application_id text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT jsonb_build_object('applicationVersion', a.version, 'rent', terms.rent, 'startsAt', terms."startsAt",
    'deposit', u.deposit, 'noticePeriodMonths', u."noticePeriodMonths")
  FROM public."Application" a
  JOIN public."Listing" l ON l.id = a."listingId" AND l."organizationId" = a."organizationId"
  JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = a."organizationId"
  CROSS JOIN LATERAL public.rental_offer_terms(a, l, u) terms
  WHERE a.id = p_application_id
    AND a."organizationId" = public.current_app_organization_id()
    AND public.app_has_property_permission('offers:create', u."propertyId");
$function$;

CREATE OR REPLACE FUNCTION public.send_reviewed_rental_offer(
  p_application_id text,
  p_expires_at timestamp,
  p_expected_application_version integer,
  p_expected_rent numeric,
  p_expected_starts_at timestamp,
  p_expected_deposit numeric,
  p_expected_notice_period_months integer
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_unit_id text;
  v_review jsonb;
BEGIN
  SELECT u.id INTO v_unit_id
  FROM public."Application" a
  JOIN public."Listing" l ON l.id = a."listingId" AND l."organizationId" = a."organizationId"
  JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = a."organizationId"
  WHERE a.id = p_application_id
    AND a."organizationId" = public.current_app_organization_id()
    AND public.app_has_property_permission('offers:create', u."propertyId");
  IF NOT FOUND THEN RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002'; END IF;

  -- Same ordering as send_rental_offer and offer acceptance.
  PERFORM pg_advisory_xact_lock(hashtextextended('rental_offer_unit:' || v_unit_id, 0));
  PERFORM 1 FROM public."Application" WHERE id = p_application_id FOR UPDATE;
  PERFORM 1 FROM public."Listing" l JOIN public."Application" a ON a."listingId" = l.id
  WHERE a.id = p_application_id AND l."unitId" = v_unit_id FOR UPDATE OF l;
  IF NOT FOUND THEN RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409'; END IF;
  PERFORM 1 FROM public."Unit" WHERE id = v_unit_id FOR UPDATE;

  v_review := public.review_current_rental_offer(p_application_id);
  IF v_review IS NULL THEN RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002'; END IF;
  IF (v_review->>'applicationVersion')::integer IS DISTINCT FROM p_expected_application_version
     OR (v_review->>'rent')::numeric IS DISTINCT FROM p_expected_rent
     OR (v_review->>'startsAt')::timestamp IS DISTINCT FROM p_expected_starts_at
     OR (v_review->>'deposit')::numeric IS DISTINCT FROM p_expected_deposit
     OR (v_review->>'noticePeriodMonths')::integer IS DISTINCT FROM p_expected_notice_period_months THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END IF;
  RETURN public.send_rental_offer(p_application_id, p_expires_at, p_expected_application_version);
END;
$function$;

-- An old form cannot safely infer unreviewed terms. Fail closed during rollout.
REVOKE EXECUTE ON FUNCTION public.send_reviewed_rental_offer(text,timestamp,integer,numeric,timestamp),
  public.send_rental_offer(text,timestamp,integer) FROM authenticated;
REVOKE ALL ON FUNCTION public.send_reviewed_rental_offer(text,timestamp,integer,numeric,timestamp,numeric,integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.send_reviewed_rental_offer(text,timestamp,integer,numeric,timestamp,numeric,integer) TO authenticated;

COMMIT;
