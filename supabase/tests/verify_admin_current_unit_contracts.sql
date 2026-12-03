BEGIN;

DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_today date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date;
  v_contracts text[];
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (v_org, 'Test', 'Test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (v_org, 'Test', v_org, 'Test AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
  VALUES (v_org || '-property', v_org, 'Test', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (v_org || '-tenant', v_org, 'Test', 'Hyresgäst');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, address, city, status)
  SELECT v_org || '-' || name, v_org, v_org || '-property', name, 'APARTMENT', 'Testgatan 1', 'Teststad', 'RENTED'
  FROM (VALUES ('sequence'), ('ended'), ('final-day'), ('requested'), ('signed')) AS units(name);
  INSERT INTO public."Contract" (id, "organizationId", "unitId", "contractNumber", status, "startDate", "endDate", rent)
  SELECT v_org || '-' || contract, v_org, v_org || '-' || unit, contract,
    status::public."ContractStatus", v_today + start_day, v_today + end_day, 5000
  FROM (VALUES
    ('previous', 'sequence', 'ACTIVE', -120, -61), ('current', 'sequence', 'ACTIVE', -60, 0),
    ('next', 'sequence', 'ACTIVE', 1, NULL), ('ended', 'ended', 'ACTIVE', -60, 15),
    ('final-day', 'final-day', 'ACTIVE', -60, 15), ('requested', 'requested', 'ACTIVE', -60, 15),
    ('signed', 'signed', 'SIGNED', -60, NULL)
  ) AS contracts(contract, unit, status, start_day, end_day);
  INSERT INTO public."Termination" ("organizationId", "contractId", "requestedByPersonId", status,
    "desiredMoveOutDate", "earliestEndDate", "effectiveEndDate")
  SELECT v_org, v_org || '-' || contract, v_org || '-tenant', status::public."TerminationStatus",
    v_today + end_day, v_today + end_day, v_today + end_day
  FROM (VALUES ('ended', 'CONFIRMED', -1), ('final-day', 'INSPECTION_BOOKED', 0), ('requested', 'REQUESTED', -1))
    AS notices(contract, status, end_day);

  SET LOCAL ROLE service_role;
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  SELECT array_agg("contractNumber" ORDER BY "contractNumber") INTO v_contracts
  FROM public.admin_current_unit_contracts WHERE "organizationId" = v_org;
  IF v_contracts IS DISTINCT FROM ARRAY['current', 'final-day', 'requested'] THEN
    RAISE EXCEPTION 'expected the same current periods as occupancy, found %', v_contracts;
  END IF;
  IF (SELECT "contractNumber" FROM public.admin_unit_report_export WHERE id = v_org || '-sequence') IS DISTINCT FROM 'current'
    OR EXISTS (SELECT 1 FROM public.admin_unit_report_export WHERE id = v_org || '-ended' AND "contractNumber" IS NOT NULL) THEN
    RAISE EXCEPTION 'the unit export and current contracts disagree';
  END IF;
  RESET ROLE;
  IF has_table_privilege('authenticated', 'public.admin_current_unit_contracts', 'SELECT')
    OR has_table_privilege('anon', 'public.admin_current_unit_contracts', 'SELECT') THEN
    RAISE EXCEPTION 'the new unit contract projection is accessible outside the service role';
  END IF;
END
$test$;

ROLLBACK;
