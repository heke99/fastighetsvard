BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  actor text := gen_random_uuid()::text;
  person text := gen_random_uuid()::text;
  customer_item text := gen_random_uuid()::text;
  payment_item text := gen_random_uuid()::text;
  invoice_item text := gen_random_uuid()::text;
  contract_item text := gen_random_uuid()::text;
  paid_item text := gen_random_uuid()::text;
  invoice_payload jsonb := '{"externalId":"invoice","externalCustomerId":"customer","invoiceNumber":"100","invoiceDate":"2026-11-30","dueDate":"2026-12-30","totalAmount":100,"currency":"SEK","status":"sent"}';
  paid_payload jsonb := '{"externalId":"paid","externalInvoiceId":"invoice","amount":50,"currency":"SEK","paidAt":"2026-11-30T00:00:00Z"}';
  contract_payload jsonb := '{"externalContractId":"contract","contractNumber":"X1"}';
  rejected_item text := gen_random_uuid()::text;
  customer_payload jsonb := '{"phone":"0701234567","address":"Synthetic address"}';
  payment_payload jsonb := '{"externalId":"payment","externalInvoiceId":"missing","amount":50,"currency":"SEK","paidAt":"2026-11-30T00:00:00Z"}';
  receipt jsonb;
  reviewed_at timestamp;
  current_review timestamp;
BEGIN
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(org,'Queue fixture','Queue fixture AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(org,'Queue fixture',org,'Queue fixture AB',true);
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES(org,org,'Synthetic','Street','Town');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city) VALUES(org,org,org,'1','APARTMENT','Street','Town');
  INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",status,"startDate",rent) VALUES(org,org,org,'X1','ACTIVE',CURRENT_DATE-7,100);
  INSERT INTO auth.users(id,email) VALUES(actor::uuid,actor||'@example.test');
  INSERT INTO public."User"(id,"organizationId","authUserId",email,"isActive","emailVerifiedAt") VALUES(actor,org,actor::uuid,actor||'@example.test',true,now());
  INSERT INTO public."Role"(id,"organizationId",name,slug) VALUES(org,org,'Writer fixture',org);
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(org,'integrations:update');
  INSERT INTO public."UserRole"("userId","roleId") VALUES(actor,org);
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName",phone)
    VALUES(person,org,'Synthetic','Customer','0700000000');
  INSERT INTO public."SyncReviewItem"(id,"organizationId","entityType","externalSystem","externalId",payload,reason,"updatedAt") VALUES
    (customer_item,org,'customer','mock','customer',customer_payload,'Synthetic review',CURRENT_TIMESTAMP-interval '1 minute'),
    (payment_item,org,'payment','mock','payment',payment_payload,'Synthetic review',CURRENT_TIMESTAMP-interval '1 minute'),
    (rejected_item,org,'customer','mock','other','{}','Synthetic review',CURRENT_TIMESTAMP-interval '1 minute'),
    (invoice_item,org,'invoice','mock','invoice',invoice_payload,'Synthetic review',CURRENT_TIMESTAMP-interval '1 minute'),
    (paid_item,org,'payment','mock','paid',paid_payload,'Synthetic review',CURRENT_TIMESTAMP-interval '1 minute'),
    (contract_item,org,'contract','mock','contract',contract_payload,'Synthetic review',CURRENT_TIMESTAMP-interval '1 minute');
  SELECT "updatedAt" INTO reviewed_at FROM public."SyncReviewItem" WHERE id=customer_item;
  UPDATE public."SyncReviewItem" SET reason='Changed reason only' WHERE id=customer_item
    RETURNING "updatedAt" INTO current_review;
  IF reviewed_at IS NOT DISTINCT FROM current_review THEN
    RAISE EXCEPTION 'review_version_fixture_did_not_change';
  END IF;

  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  BEGIN
    PERFORM public.apply_sync_review_decision(org,customer_item,actor||'wrong',false,person,NULL,customer_payload,NULL);
    RAISE EXCEPTION 'review_authorization_missing';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.apply_sync_review_decision(org,customer_item,actor,false,person,NULL,'{}',NULL);
    RAISE EXCEPTION 'stale_review_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.apply_sync_review_decision(org,customer_item,actor,false,person,NULL,customer_payload,NULL,reviewed_at);
    RAISE EXCEPTION 'same_payload_stale_version_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'sync_review_version_changed' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.apply_sync_review_decision(org,customer_item,actor,false,person,NULL,customer_payload,NULL);
    RAISE division_by_zero;
  EXCEPTION WHEN division_by_zero THEN NULL; END;
  EXECUTE 'RESET ROLE';
  IF EXISTS (SELECT 1 FROM public."ExternalReference" WHERE "organizationId"=org)
    OR (SELECT phone FROM public."Person" WHERE id=person) <> '0700000000'
    OR (SELECT status FROM public."SyncReviewItem" WHERE id=customer_item) <> 'PENDING'
    OR EXISTS(SELECT 1 FROM public."AuditEvent" WHERE "entityId"=customer_item) THEN
    RAISE EXCEPTION 'review_rollback_left_effects';
  END IF;

  EXECUTE 'SET LOCAL ROLE service_role';
  receipt := public.apply_sync_review_decision(org,customer_item,actor,false,person,NULL,customer_payload,NULL,current_review);
  IF receipt->>'status' <>'RESOLVED' OR receipt IS DISTINCT FROM
    public.apply_sync_review_decision(org,customer_item,actor,false,person,NULL,customer_payload,NULL,reviewed_at) THEN
    RAISE EXCEPTION 'review_receipt_not_replayed';
  END IF;
  BEGIN
    PERFORM public.apply_sync_review_decision(org,customer_item,actor,true,NULL,NULL,NULL,NULL);
    RAISE EXCEPTION 'conflicting_review_overwrote_receipt';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.apply_sync_review_decision(org,payment_item,actor,false,NULL,NULL,payment_payload,NULL);
    RAISE EXCEPTION 'unresolved_payment_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'sync_review_payment_unresolved' THEN RAISE; END IF;
  END;
  IF public.apply_sync_review_decision(org,rejected_item,actor,true,NULL,'Reject','{}',NULL)->>'status' <> 'REJECTED' THEN
    RAISE EXCEPTION 'review_not_rejected';
  END IF;
  IF public.apply_sync_review_decision(org,invoice_item,actor,false,person,NULL,invoice_payload,'{"status":"SENT"}')->>'status' <> 'RESOLVED'
    OR public.apply_sync_review_decision(org,paid_item,actor,false,NULL,NULL,paid_payload,NULL)->>'status' <> 'RESOLVED'
    OR public.apply_sync_review_decision(org,contract_item,actor,false,NULL,NULL,contract_payload,NULL)->>'status' <> 'RESOLVED' THEN
    RAISE EXCEPTION 'business_review_did_not_resolve';
  END IF;
  EXECUTE 'RESET ROLE';
  IF NOT EXISTS(SELECT 1 FROM public."PaymentAllocation" alloc JOIN public."Invoice" invoice ON invoice.id=alloc."invoiceId" WHERE invoice."organizationId"=org AND alloc.amount=50)
    OR NOT EXISTS(SELECT 1 FROM public."ExternalReference" WHERE "organizationId"=org AND "contractId"=org)
    OR (SELECT count(*) FROM public."ExternalReference" WHERE "organizationId"=org AND "personId"=person AND "entityType"='customer') <> 1
    OR (SELECT phone FROM public."Person" WHERE id=person) <> '0701234567'
    OR (SELECT status FROM public."SyncReviewItem" WHERE id=payment_item) <> 'PENDING'
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=customer_item AND action='sync_review_resolved') <> 1
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=rejected_item AND action='sync_review_resolved') <> 1 THEN
    RAISE EXCEPTION 'review_effects_or_audit_not_atomic';
  END IF;
END;
$test$;
ROLLBACK;
