BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  foreign_org text := gen_random_uuid()::text;
  actor text := gen_random_uuid()::text;
  auth_id uuid := gen_random_uuid();
  role_id text := gen_random_uuid()::text;
  property_id text := gen_random_uuid()::text;
  foreign_property text := gen_random_uuid()::text;
  unit_id text;
  listing_id text := gen_random_uuid()::text;
  person_id text := gen_random_uuid()::text;
  contract_id text := gen_random_uuid()::text;
  result jsonb;
  detail_revision text;
  amount numeric;
  paid numeric;
  count_value integer;
BEGIN
  IF has_function_privilege('authenticated','public.report_workspace(text,text,date,date,text,text,text,text,text,text,integer,integer,timestamptz)','EXECUTE')
    OR has_function_privilege('anon','public.report_workspace(text,text,date,date,text,text,text,text,text,text,integer,integer,timestamptz)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.report_workspace(text,text,date,date,text,text,text,text,text,text,integer,integer,timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'report_grants_invalid'; END IF;
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(org,'Report fixture','Report fixture AB'),(foreign_org,'Foreign report','Foreign report AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(org,'Report fixture',org,'Report fixture AB',true),(foreign_org,'Foreign report',foreign_org,'Foreign report AB',true);
  INSERT INTO auth.users(id,email) VALUES(auth_id,actor||'@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId",email) VALUES(actor,auth_id,org,actor||'@example.invalid');
  INSERT INTO public."Role"(id,"organizationId",name,slug) VALUES(role_id,org,'Report test','report-test');
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(role_id,'reports:read'),(role_id,'reports:export');
  INSERT INTO public."UserRole"("userId","roleId") VALUES(actor,role_id);
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES(property_id,org,'Report property','Synthetic','Teststad'),(foreign_property,foreign_org,'Foreign property','Synthetic','Teststad');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
    SELECT org||'-unit-'||n,org,property_id,n::text,'APARTMENT','RENTED','Synthetic','Teststad',7500 FROM generate_series(1,1201) n;
  unit_id := org||'-unit-1';
  INSERT INTO public."Listing"(id,"organizationId","unitId",title,slug,description,category,"createdAt") VALUES(listing_id,org,unit_id,'Report listing',listing_id,'Synthetic','RENTAL','2026-03-28 23:00:00');
  INSERT INTO public."Application"("organizationId","listingId",status,"createdAt") VALUES
    (org,listing_id,'SUBMITTED','2026-03-28 23:00:00'),(org,listing_id,'SUBMITTED','2026-03-29 21:59:59'),
    (org,listing_id,'SUBMITTED','2026-03-28 22:59:59'),(org,listing_id,'SUBMITTED','2026-03-29 22:00:00');
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName","protectedIdentity") VALUES(person_id,org,'PRIVATE-REPORT-IDENTITY','Synthetic',true);
  INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",status,"startDate",rent) VALUES(contract_id,org,unit_id,contract_id,'ACTIVE','2026-01-01',7500);
  INSERT INTO public."ContractParty"("contractId","personId",role) VALUES(contract_id,person_id,'TENANT');
  -- FAD-071: cancelled notices do not count as registered terminations.
  INSERT INTO public."Termination"("organizationId","contractId","requestedByPersonId","requestedAt","desiredMoveOutDate","earliestEndDate",status)
  VALUES(org,contract_id,person_id,'2026-03-29 12:00:00','2026-07-01','2026-07-01','CANCELLED'),
        (org,contract_id,person_id,'2026-03-29 13:00:00','2026-07-01','2026-07-01','REQUESTED');
  INSERT INTO public."Invoice"("organizationId","personId","unitId","contractId","invoiceNumber",status,"invoiceDate","dueDate","totalAmount","paidAmount",currency,"isCreditNote") VALUES
    (org,person_id,unit_id,contract_id,'report-sek','SENT','2026-03-29','2026-03-01',1000,200,'SEK',false),
    (org,person_id,NULL,contract_id,'report-credit','CREDITED','2026-03-29','2026-03-01',200,50,'SEK',true),
    (org,person_id,unit_id,contract_id,'report-eur','SENT','2026-03-29','2026-03-01',500,100,'EUR',false),
    (org,person_id,unit_id,contract_id,'report-prior','SENT','2026-03-28','2026-03-01',400,20,'SEK',false),
    (org,person_id,unit_id,contract_id,'report-draft','DRAFT','2026-03-29','2026-03-01',9000,0,'SEK',false);
  EXECUTE 'SET LOCAL ROLE service_role';
  result := public.report_workspace(org,actor,'2026-03-29','2026-03-29',property_id,'APARTMENT','applications',NULL,NULL,'current',0,50,'2026-03-30T12:00:00Z');
  EXECUTE 'RESET ROLE';
  IF result->>'previousFrom'<>'2026-03-28' OR result->>'previousTo'<>'2026-03-28' OR (result->>'days')::integer<>1
    OR (result->>'total')::integer<>2 OR jsonb_array_length(result->'rows')<>2 THEN RAISE EXCEPTION 'report_stockholm_day_boundary_failed'; END IF;
  SELECT sum((g->>'count')::int) INTO count_value FROM jsonb_array_elements(result->'groups') g WHERE g->>'kind'='applications' AND g->>'period'='previous';
  IF count_value<>1 THEN RAISE EXCEPTION 'report_equal_previous_period_failed'; END IF;
  SELECT sum((g->>'amount')::numeric),sum((g->>'paid')::numeric),sum((g->>'ordinary_count')::integer) INTO amount,paid,count_value
    FROM jsonb_array_elements(result->'groups') g WHERE g->>'kind'='invoices' AND g->>'period'='current' AND g->>'currency'='SEK';
  IF amount<>800 OR paid<>150 OR count_value<>1 OR position('PRIVATE-REPORT-IDENTITY' IN result::text)>0 THEN RAISE EXCEPTION 'report_credit_or_privacy_failed'; END IF;
  SELECT sum((g->>'amount')::numeric) INTO amount FROM jsonb_array_elements(result->'groups') g WHERE g->>'kind'='invoices' AND g->>'period'='current' AND g->>'currency'='EUR';
  IF amount<>500 THEN RAISE EXCEPTION 'report_currency_mixed'; END IF;
  result := public.report_workspace(org,actor,'2026-03-29','2026-03-29',property_id,'APARTMENT','invoices',NULL,'SEK','current',0,50,'2026-03-30T12:00:00Z');
  SELECT sum((r->>'amount')::numeric) INTO amount FROM jsonb_array_elements(result->'rows') r;
  IF (result->>'total')::integer<>2 OR amount<>800 THEN RAISE EXCEPTION 'report_drillthrough_differs_from_metric'; END IF;
  result := public.report_workspace(org,actor,'2026-03-29','2026-03-29',property_id,'APARTMENT','invoices','overdue','SEK','current',0,50,'2026-03-30T12:00:00Z');
  IF (result->>'total')::integer<>1 OR (result->'rows'->0->>'overdue_balance')::numeric<>800 THEN RAISE EXCEPTION 'report_overdue_slice_wrong'; END IF;
  result := public.report_workspace(org,actor,'2026-03-29','2026-03-29',property_id,'PARKING','units',NULL,NULL,'snapshot');
  IF (result->>'total')::integer<>0 THEN RAISE EXCEPTION 'report_unit_type_filter_ignored'; END IF;
  result := public.report_workspace(org,actor,'2026-03-29','2026-03-29',property_id,'APARTMENT','units',NULL,NULL,'snapshot',1200,50);
  IF (result->>'total')::integer<>1201 OR jsonb_array_length(result->'rows')<>1 THEN RAISE EXCEPTION 'report_silent_page_cap'; END IF;
  detail_revision := result->>'detailRevision';
  IF detail_revision IS NULL THEN RAISE EXCEPTION 'report_missing_revision'; END IF;
  result := public.report_workspace(org,actor,'2026-03-29','2026-03-29',property_id,'APARTMENT','units',NULL,NULL,'snapshot',0,0);
  IF detail_revision IS DISTINCT FROM result->>'detailRevision' THEN RAISE EXCEPTION 'report_page_revision_mismatch'; END IF;
  UPDATE public."Unit" SET "unitNumber"='replacement' WHERE id=unit_id;
  result := public.report_workspace(org,actor,'2026-03-29','2026-03-29',property_id,'APARTMENT','units',NULL,NULL,'snapshot',0,0);
  IF detail_revision IS NOT DISTINCT FROM result->>'detailRevision' THEN RAISE EXCEPTION 'report_changed_detail_missed'; END IF;
  IF (result->>'total')::integer<>1201 OR jsonb_array_length(result->'rows')<>1201 THEN RAISE EXCEPTION 'report_export_incomplete'; END IF;
  result := public.report_workspace(org,actor,'2026-03-29','2026-03-29',property_id,'APARTMENT','terminations',NULL,NULL,'current',0,50,'2026-03-30T12:00:00Z');
  IF (result->>'total')::integer<>1 OR result->'rows'->0->>'status'<>'REQUESTED' THEN RAISE EXCEPTION 'cancelled_termination_counted'; END IF;
  result := public.report_workspace(org,actor,'2026-03-29','2026-03-29',property_id,'APARTMENT','move_ins',NULL,NULL,'current',0,50,'2026-03-30T12:00:00Z');
  IF (result->>'total')::integer<>0 THEN RAISE EXCEPTION 'contract_start_counted_as_completed_move_in'; END IF;
  DELETE FROM public."RolePermission" WHERE "roleId"=role_id AND permission='reports:export';
  BEGIN
    PERFORM public.report_workspace(org,actor,'2026-03-29','2026-03-29',NULL,NULL,'units',NULL,NULL,'snapshot',0,0);
    RAISE EXCEPTION 'read_only_report_export_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.report_workspace(org,actor,'2026-03-29','2026-03-29',foreign_property);
    RAISE EXCEPTION 'foreign_report_property_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.report_workspace(foreign_org,actor,'2026-03-29','2026-03-29');
    RAISE EXCEPTION 'foreign_report_org_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public."UserRole" SET "propertyId"=property_id WHERE "userId"=actor;
  BEGIN
    PERFORM public.report_workspace(org,actor,'2026-03-29','2026-03-29');
    RAISE EXCEPTION 'property_role_exposed_org_report';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public."UserRole" SET "propertyId"=NULL WHERE "userId"=actor;
  UPDATE public."User" SET "isActive"=false WHERE id=actor;
  BEGIN
    PERFORM public.report_workspace(org,actor,'2026-03-29','2026-03-29');
    RAISE EXCEPTION 'inactive_report_actor_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END;
$test$;
ROLLBACK;
