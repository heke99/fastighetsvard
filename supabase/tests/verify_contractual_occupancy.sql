BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  foreign_org text := gen_random_uuid()::text;
  actor text := gen_random_uuid()::text;
  auth_id uuid := gen_random_uuid();
  role_id text := gen_random_uuid()::text;
  property_id text := gen_random_uuid()::text;
  other_property text := gen_random_uuid()::text;
  foreign_property text := gen_random_uuid()::text;
  person_id text := gen_random_uuid()::text;
  co_person_id text := gen_random_uuid()::text;
  notice_id text := gen_random_uuid()::text;
  result jsonb;
  report jsonb;
  export_result jsonb;
  row_status text;
  notice_status public."TerminationStatus";
  row_count integer;
  occupied_count integer;
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization"(id,name,"legalName") VALUES
    (org,'Occupancy fixture','Occupancy fixture AB'),(foreign_org,'Foreign occupancy','Foreign occupancy AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES
    (org,'Occupancy fixture',org,'Occupancy fixture AB',true),(foreign_org,'Foreign occupancy',foreign_org,'Foreign occupancy AB',true);
  INSERT INTO auth.users(id,email) VALUES(auth_id,actor||'@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId",email) VALUES(actor,auth_id,org,actor||'@example.invalid');
  INSERT INTO public."Role"(id,"organizationId",name,slug) VALUES(role_id,org,'Occupancy test','occupancy-test');
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(role_id,'reports:read'),(role_id,'reports:export');
  INSERT INTO public."UserRole"("userId","roleId") VALUES(actor,role_id);
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES
    (property_id,org,'Occupancy property','Synthetic','Teststad'),(other_property,org,'Other property','Synthetic','Teststad'),
    (foreign_property,foreign_org,'Foreign property','Synthetic','Teststad');
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName") VALUES
    (person_id,org,'PRIVATE-OCCUPANCY-TENANT','Synthetic'),(co_person_id,org,'PRIVATE-OCCUPANCY-COTENANT','Synthetic');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
    SELECT org||'-'||name,org,property_id,name,type::public."UnitType",status::public."UnitStatus",'Synthetic','Teststad',7500
    FROM (VALUES
      ('ongoing','APARTMENT','UPCOMING'),('renovating','APARTMENT','RENOVATING'),('sequence','APARTMENT','RENTED'),
      ('available','APARTMENT','PUBLISHED'),('future','APARTMENT','RENTED'),('expired','APARTMENT','RENTED'),
      ('signed','APARTMENT','RENTED'),('blocked','APARTMENT','BLOCKED'),('archived','APARTMENT','ARCHIVED'),
      ('unrentable','APARTMENT','NOT_RENTABLE'),('saletype','APARTMENT_SALE','RENTED'),('sold','APARTMENT','SOLD'),
      ('forsale','APARTMENT','FOR_SALE'),('bidding','APARTMENT','BIDDING')
    ) AS fixture(name,type,status);
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,status,address,city,rent) VALUES
    (org||'-parking',org,other_property,'Parking','PARKING','RENTED','Synthetic','Teststad',500),
    (foreign_org||'-unit',foreign_org,foreign_property,'Foreign','APARTMENT','RENTED','Synthetic','Teststad',7500);
  INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",status,"startDate","endDate",rent)
    SELECT org||'-contract-'||name,org,org||'-'||unit_name,org||'-contract-'||name,status::public."ContractStatus",start_day::timestamp,end_day::timestamp,7500
    FROM (VALUES
      ('ongoing','ongoing','ACTIVE','2026-01-01',NULL),('renovating','renovating','ACTIVE','2026-01-01',NULL),
      ('sequence-old','sequence','ACTIVE','2025-01-01','2025-12-31'),('sequence-first','sequence','ACTIVE','2026-01-01','2026-06-30'),
      ('sequence-next','sequence','ACTIVE','2026-06-30','2026-12-31'),('future','future','ACTIVE','2026-07-01',NULL),
      ('expired','expired','ACTIVE','2026-01-01','2026-06-29'),('signed','signed','SIGNED','2026-01-01',NULL),
      ('archived','archived','ACTIVE','2026-01-01',NULL),('parking','parking','ACTIVE','2026-01-01',NULL)
    ) AS fixture(name,unit_name,status,start_day,end_day);
  INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",status,"startDate",rent)
    VALUES(foreign_org||'-contract',foreign_org,foreign_org||'-unit',foreign_org||'-contract','ACTIVE','2026-01-01',7500);
  INSERT INTO public."ContractParty"("contractId","personId",role) VALUES
    (org||'-contract-ongoing',person_id,'TENANT'),(org||'-contract-ongoing',co_person_id,'CO_TENANT');

  -- The current contractual population is deliberately different from RENTED.
  EXECUTE 'SET LOCAL ROLE service_role';
  result := public.rental_occupancy_summary(org,actor,property_id,'APARTMENT','2026-06-30T21:59:59Z');
  EXECUTE 'RESET ROLE';
  IF result->>'referenceDay'<>'2026-06-30' OR (result->>'eligible')::integer<>8
    OR (result->>'occupied')::integer<>3 OR (result->>'available')::integer<>1 OR (result->>'vacant')::integer<>4 THEN
    RAISE EXCEPTION 'occupancy_scope_dedup_or_denominator_failed: %',result;
  END IF;
  IF result->'property'->>'id'<>property_id OR result->>'unitType'<>'APARTMENT' OR position('PRIVATE-OCCUPANCY' IN result::text)>0 THEN
    RAISE EXCEPTION 'occupancy_scope_metadata_or_privacy_failed';
  END IF;
  SELECT count(*) INTO row_count FROM public.rental_occupancy_units(org,'2026-06-30T21:59:59Z',property_id,'APARTMENT') WHERE unit_id=org||'-sequence';
  IF row_count<>1 THEN RAISE EXCEPTION 'multiple_contract_periods_multiplied_unit'; END IF;
  SELECT occupancy_status INTO row_status FROM public.rental_occupancy_units(org,'2026-06-30T21:59:59Z') WHERE unit_id=org||'-renovating';
  IF row_status IS DISTINCT FROM 'OCCUPIED' THEN RAISE EXCEPTION 'renovating_active_tenancy_lost'; END IF;
  result := public.rental_occupancy_summary(org,actor,NULL,NULL,'2026-06-30T21:59:59Z');
  IF (result->>'eligible')::integer<>9 OR (result->>'occupied')::integer<>4 THEN RAISE EXCEPTION 'occupancy_org_scope_failed'; END IF;
  result := public.rental_occupancy_summary(org,actor,other_property,'PARKING','2026-06-30T21:59:59Z');
  IF (result->>'eligible')::integer<>1 OR (result->>'occupied')::integer<>1 THEN RAISE EXCEPTION 'occupancy_property_category_scope_failed'; END IF;
  result := public.rental_occupancy_summary(org,actor,property_id,'LAND','2026-06-30T21:59:59Z');
  IF (result->>'eligible')::integer<>0 OR (result->>'occupied')::integer<>0 THEN RAISE EXCEPTION 'occupancy_empty_scope_failed'; END IF;

  -- Report summary, paged drill-through and complete export use the same IDs.
  report := public.report_workspace(org,actor,'2020-01-01','2020-01-02',property_id,'APARTMENT','occupancy','OCCUPIED',NULL,'snapshot',0,1,'2026-06-30T21:59:59Z');
  export_result := public.report_workspace(org,actor,'2020-01-01','2020-01-02',property_id,'APARTMENT','occupancy','OCCUPIED',NULL,'snapshot',0,0,'2026-06-30T21:59:59Z');
  SELECT sum((g->>'count')::integer),sum((g->>'count')::integer) FILTER(WHERE g->>'status'='OCCUPIED') INTO row_count,occupied_count
    FROM jsonb_array_elements(report->'groups') g WHERE g->>'kind'='occupancy' AND g->>'period'='snapshot';
  IF row_count<>8 OR occupied_count<>3 OR (report->>'total')::integer<>3 OR jsonb_array_length(report->'rows')<>1
    OR jsonb_array_length(export_result->'rows')<>3 OR report->>'occupancyReferenceDay'<>'2026-06-30' THEN RAISE EXCEPTION 'occupancy_report_dashboard_export_disagree'; END IF;
  SELECT count(DISTINCT r->>'id') INTO row_count FROM jsonb_array_elements(export_result->'rows') r;
  IF row_count<>3 OR EXISTS(SELECT 1 FROM jsonb_array_elements(export_result->'rows') r WHERE r->>'day'<>'2026-06-30' OR r->>'period'<>'snapshot') THEN
    RAISE EXCEPTION 'occupancy_export_duplicates_or_wrong_reference_day';
  END IF;
  SELECT sum((g->>'count')::integer) INTO row_count FROM jsonb_array_elements(report->'groups') g WHERE g->>'kind'='units' AND g->>'period'='snapshot';
  IF row_count<>13 THEN RAISE EXCEPTION 'raw_operational_status_distribution_changed'; END IF;
  export_result := public.report_workspace(org,actor,'2020-01-01','2020-01-02',property_id,'APARTMENT','occupancy','AVAILABLE',NULL,'snapshot',0,0,'2026-06-30T21:59:59Z');
  IF (export_result->>'total')::integer<>1 OR export_result->'rows'->0->>'id'<>org||'-available' THEN RAISE EXCEPTION 'occupancy_available_supply_wrong'; END IF;

  -- A requested or cancelled notice never ends a current rental period.
  INSERT INTO public."Termination"(id,"organizationId","contractId","requestedByPersonId","desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
    VALUES(notice_id,org,org||'-contract-ongoing',person_id,'2026-06-29','2026-06-29','2026-06-29','REQUESTED');
  SELECT occupancy_status INTO row_status FROM public.rental_occupancy_units(org,'2026-06-30T21:59:59Z') WHERE unit_id=org||'-ongoing';
  IF row_status IS DISTINCT FROM 'OCCUPIED' THEN RAISE EXCEPTION 'requested_notice_ended_occupancy'; END IF;
  UPDATE public."Termination" SET status='CANCELLED' WHERE id=notice_id;
  SELECT occupancy_status INTO row_status FROM public.rental_occupancy_units(org,'2026-07-01T12:00:00Z') WHERE unit_id=org||'-ongoing';
  IF row_status IS DISTINCT FROM 'OCCUPIED' THEN RAISE EXCEPTION 'cancelled_notice_ended_occupancy'; END IF;
  FOREACH notice_status IN ARRAY ARRAY['CONFIRMED','INSPECTION_BOOKED','COMPLETED']::public."TerminationStatus"[] LOOP
    UPDATE public."Termination" SET status=notice_status,"effectiveEndDate"='2026-06-30' WHERE id=notice_id;
    SELECT occupancy_status INTO row_status FROM public.rental_occupancy_units(org,'2026-06-30T21:59:59Z') WHERE unit_id=org||'-ongoing';
    IF row_status IS DISTINCT FROM 'OCCUPIED' THEN RAISE EXCEPTION 'final_swedish_day_not_inclusive: %',notice_status; END IF;
    SELECT occupancy_status INTO row_status FROM public.rental_occupancy_units(org,'2026-06-30T22:00:00Z') WHERE unit_id=org||'-ongoing';
    IF row_status IS DISTINCT FROM 'VACANT' THEN RAISE EXCEPTION 'occupancy_persisted_after_confirmed_end: %',notice_status; END IF;
  END LOOP;
  SELECT occupancy_status INTO row_status FROM public.rental_occupancy_units(org,'2026-06-30T22:00:00Z') WHERE unit_id=org||'-future';
  IF row_status IS DISTINCT FROM 'OCCUPIED' THEN RAISE EXCEPTION 'swedish_contract_start_day_missed'; END IF;
  IF public.rental_period_is_current('2026-01-01','2026-06-29','2026-07-31','2026-06-30')
    OR NOT public.rental_period_is_current('2026-06-30','2026-06-30',NULL,'2026-06-30') THEN RAISE EXCEPTION 'canonical_period_bounds_changed'; END IF;

  -- Authorization and scope errors fail closed, including property-only roles.
  BEGIN
    PERFORM public.rental_occupancy_summary(foreign_org,actor,NULL,NULL,'2026-06-30T12:00:00Z');
    RAISE EXCEPTION 'foreign_occupancy_org_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.rental_occupancy_summary(org,actor,foreign_property,NULL,'2026-06-30T12:00:00Z');
    RAISE EXCEPTION 'foreign_occupancy_property_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.rental_occupancy_summary(org,actor,NULL,'UNKNOWN','2026-06-30T12:00:00Z');
    RAISE EXCEPTION 'invalid_occupancy_category_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.rental_occupancy_summary(org,actor,NULL,NULL,NULL);
    RAISE EXCEPTION 'null_occupancy_reference_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  UPDATE public."UserRole" SET "propertyId"=property_id WHERE "userId"=actor;
  BEGIN
    PERFORM public.rental_occupancy_summary(org,actor,property_id,NULL,'2026-06-30T12:00:00Z');
    RAISE EXCEPTION 'property_role_exposed_occupancy_report';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public."UserRole" SET "propertyId"=NULL WHERE "userId"=actor;
  UPDATE public."Role" SET slug='tenant' WHERE id=role_id;
  BEGIN
    PERFORM public.rental_occupancy_summary(org,actor,NULL,NULL,'2026-06-30T12:00:00Z');
    RAISE EXCEPTION 'portal_only_role_exposed_occupancy';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.report_workspace(org,actor,'2026-06-30','2026-06-30',NULL,NULL,'occupancy',NULL,NULL,'snapshot',0,50,'2026-06-30T12:00:00Z');
    RAISE EXCEPTION 'portal_only_role_exposed_occupancy_report';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public."Role" SET slug='occupancy-test' WHERE id=role_id;
  DELETE FROM public."RolePermission" WHERE "roleId"=role_id AND permission='reports:export';
  BEGIN
    PERFORM public.report_workspace(org,actor,'2026-06-30','2026-06-30',NULL,NULL,'occupancy',NULL,NULL,'snapshot',0,0,'2026-06-30T12:00:00Z');
    RAISE EXCEPTION 'read_only_occupancy_export_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public."User" SET "staffDeactivatedAt"=CURRENT_TIMESTAMP WHERE id=actor;
  BEGIN
    PERFORM public.rental_occupancy_summary(org,actor,NULL,NULL,'2026-06-30T12:00:00Z');
    RAISE EXCEPTION 'deactivated_staff_exposed_occupancy';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.report_workspace(org,actor,'2026-06-30','2026-06-30',NULL,NULL,'occupancy',NULL,NULL,'snapshot',0,50,'2026-06-30T12:00:00Z');
    RAISE EXCEPTION 'deactivated_staff_exposed_occupancy_report';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public."User" SET "staffDeactivatedAt"=NULL WHERE id=actor;
  INSERT INTO public."Supplier"(id,"organizationId",name) VALUES(org||'-supplier',org,'Occupancy synthetic supplier');
  UPDATE public."User" SET "supplierId"=org||'-supplier' WHERE id=actor;
  BEGIN
    PERFORM public.rental_occupancy_summary(org,actor,NULL,NULL,'2026-06-30T12:00:00Z');
    RAISE EXCEPTION 'supplier_exposed_occupancy';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.report_workspace(org,actor,'2026-06-30','2026-06-30',NULL,NULL,'occupancy',NULL,NULL,'snapshot',0,50,'2026-06-30T12:00:00Z');
    RAISE EXCEPTION 'supplier_exposed_occupancy_report';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public."User" SET "supplierId"=NULL,"isActive"=false WHERE id=actor;
  BEGIN
    PERFORM public.rental_occupancy_summary(org,actor,NULL,NULL,'2026-06-30T12:00:00Z');
    RAISE EXCEPTION 'inactive_occupancy_actor_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END;
$test$;
ROLLBACK;
