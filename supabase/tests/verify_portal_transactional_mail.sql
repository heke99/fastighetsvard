BEGIN;

DO $test$
DECLARE
  prefix text := gen_random_uuid()::text;
  notification_id text;
  booking_id text;
  before_count integer;
  picked public."OutboxEvent"%ROWTYPE;
  second_count integer;
  renewed_count integer;
  provider_id uuid := gen_random_uuid();
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id,name,"legalName") VALUES
    (prefix,'Mail test','Test AB'), (prefix || '-other','Other test','Other AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary")
    VALUES(prefix,'Mail test',prefix,'Test AB',true),
      (prefix || '-other','Other test',prefix || '-other','Other AB',true);
  INSERT INTO public."Person" (id,"organizationId","firstName","lastName",email,"optionalNotificationsEnabled") VALUES
    (prefix || '-person',prefix,'Synthetic','Person','mail-test@example.invalid',true),
    (prefix || '-optout',prefix,'Synthetic','Opt out','mail-optout@example.invalid',false);

  -- Installing the forward trigger does not replay previously stored records.
  ALTER TABLE public."Notification" DISABLE TRIGGER "Notification_queue_portal_mail";
  INSERT INTO public."Notification" (id,"organizationId","personId","eventType",title,body)
    VALUES(prefix || '-historical',prefix,prefix || '-person','application_received','Historical','Private old body');
  ALTER TABLE public."Notification" ENABLE TRIGGER "Notification_queue_portal_mail";
  IF EXISTS(SELECT 1 FROM public."OutboxEvent" WHERE "aggregateId"=prefix || '-historical') THEN
    RAISE EXCEPTION 'historical_notification_replayed';
  END IF;

  INSERT INTO public."Notification" ("organizationId","personId","eventType",title,body)
    VALUES(prefix,prefix || '-person','application_received','Private title','Private body') RETURNING id INTO notification_id;
  IF (SELECT count(*) FROM public."OutboxEvent" WHERE "aggregateId"=notification_id
    AND "eventType"='portal.mail.notification' AND status='PENDING' AND NOT "webhookEligible") <> 1 THEN
    RAISE EXCEPTION 'new_notification_not_queued_once';
  END IF;
  IF EXISTS(SELECT 1 FROM public."OutboxEvent" WHERE "aggregateId"=notification_id
    AND (recipient IS NOT NULL OR payload::text LIKE '%Private%' OR payload::text LIKE '%@%')) THEN
    RAISE EXCEPTION 'queue_copied_private_content';
  END IF;
  UPDATE public."Notification" SET "readAt"=CURRENT_TIMESTAMP WHERE id=notification_id;
  IF (SELECT count(*) FROM public."OutboxEvent" WHERE "aggregateId"=notification_id) <> 1 THEN
    RAISE EXCEPTION 'read_receipt_duplicated_mail';
  END IF;

  INSERT INTO public."Notification" (id,"organizationId","personId","eventType",title,body) VALUES
    (prefix || '-unsupported',prefix,prefix || '-person','unknown_notification','Test','Test'),
    (prefix || '-foreign',prefix || '-other',prefix || '-person','application_received','Test','Test');
  IF EXISTS(SELECT 1 FROM public."OutboxEvent" WHERE "aggregateId" IN (prefix || '-unsupported',prefix || '-foreign')) THEN
    RAISE EXCEPTION 'unsupported_or_cross_organization_mail';
  END IF;

  INSERT INTO public."Message" (id,"organizationId","recipientPersonId",subject,body,"isImportant") VALUES
    (prefix || '-optional',prefix,prefix || '-optout','Private subject','Private content',false),
    (prefix || '-important',prefix,prefix || '-optout','Private subject','Private content',true),
    (prefix || '-foreign-message',prefix || '-other',prefix || '-person','Private subject','Private content',true);
  IF EXISTS(SELECT 1 FROM public."OutboxEvent" WHERE "aggregateId" IN (prefix || '-optional',prefix || '-foreign-message'))
    OR NOT EXISTS(SELECT 1 FROM public."OutboxEvent" WHERE "aggregateId"=prefix || '-important'
      AND "eventType"='portal.mail.message' AND NOT "webhookEligible") THEN
    RAISE EXCEPTION 'message_preference_or_scope_failed';
  END IF;

  INSERT INTO public."Property" (id,"organizationId",name,address,city)
    VALUES(prefix || '-property',prefix,'Test','Testgatan','Teststad');
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
    VALUES(prefix || '-unit',prefix,prefix || '-property','1','OFFICE','PUBLISHED','Testgatan','Teststad',5000);
  INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status,rent)
    VALUES(prefix || '-listing',prefix,prefix || '-unit','Test',prefix,'Test','COMMERCIAL','PUBLISHED',5000);
  INSERT INTO public."Viewing" (id,"organizationId","listingId","startsAt","endsAt","maxAttendees")
    VALUES(prefix || '-viewing',prefix,prefix || '-listing',CURRENT_TIMESTAMP+interval '1 day',CURRENT_TIMESTAMP+interval '25 hours',1);
  booking_id := public.create_viewing_booking(prefix || '-viewing',prefix || '-person')->>'bookingId';
  PERFORM public.create_viewing_booking(prefix || '-viewing',prefix || '-person');
  IF (SELECT count(*) FROM public."OutboxEvent" WHERE "aggregateId"=booking_id AND "eventType"='portal.mail.viewing') <> 1 THEN
    RAISE EXCEPTION 'booking_retry_duplicated_email';
  END IF;
  UPDATE public."ViewingAttendee" SET status='CANCELLED' WHERE id=booking_id;
  UPDATE public."ViewingAttendee" SET status='BOOKED' WHERE id=booking_id;
  IF (SELECT count(*) FROM public."OutboxEvent" WHERE "aggregateId"=booking_id AND payload->>'kind'='viewing_booked') <> 2 THEN
    RAISE EXCEPTION 'legitimate_same_id_rebooking_suppressed';
  END IF;
  UPDATE public."ViewingAttendee" SET status='BOOKED' WHERE id=booking_id;
  IF (SELECT count(*) FROM public."OutboxEvent" WHERE "aggregateId"=booking_id AND "eventType"='portal.mail.viewing') <> 3 THEN
    RAISE EXCEPTION 'unchanged_booking_update_duplicated_mail';
  END IF;

  SELECT count(*) INTO before_count FROM public."OutboxEvent" WHERE "organizationId"=prefix AND "eventType" LIKE 'portal.mail.%';
  SELECT * INTO picked FROM public.claim_portal_mail('portal-mail-sql-test',1);
  IF picked.id IS NULL OR picked."claimedBy" <> 'portal-mail-sql-test' OR picked.status <> 'PROCESSING'
    OR picked."attemptCount" <> 1 OR picked.payload->>'firstAttemptAt' IS NULL THEN
    RAISE EXCEPTION 'portal_mail_claim_missing_fence';
  END IF;
  SELECT count(*) INTO second_count FROM public.claim_portal_mail('portal-mail-sql-other',50);
  IF second_count <> least(before_count - 1,10) THEN RAISE EXCEPTION 'mail_claim_limit_or_lease_broken'; END IF;
  IF EXISTS(SELECT 1 FROM public.claim_portal_mail('portal-mail-no-steal',10)) THEN
    RAISE EXCEPTION 'active_mail_lease_stolen';
  END IF;
  -- The provider-call fence must reject expired, reassigned and completed jobs.
  -- These are the real timestamp(3) columns used by the PostgREST update.
  UPDATE public."OutboxEvent" SET "leaseExpiresAt"=CURRENT_TIMESTAMP-interval '1 second'
    WHERE id=picked.id;
  UPDATE public."OutboxEvent" SET "leaseExpiresAt"=CURRENT_TIMESTAMP+interval '2 minutes'
    WHERE id=picked.id AND "organizationId"=prefix AND status='PROCESSING'
      AND "claimedBy"='portal-mail-sql-test' AND "leaseExpiresAt">CURRENT_TIMESTAMP;
  GET DIAGNOSTICS renewed_count=ROW_COUNT;
  IF renewed_count <> 0 THEN RAISE EXCEPTION 'expired_mail_lease_resurrected'; END IF;
  UPDATE public."OutboxEvent" SET "claimedBy"='replacement-worker',"leaseExpiresAt"=CURRENT_TIMESTAMP+interval '2 minutes'
    WHERE id=picked.id;
  UPDATE public."OutboxEvent" SET "leaseExpiresAt"=CURRENT_TIMESTAMP+interval '2 minutes'
    WHERE id=picked.id AND "organizationId"=prefix AND status='PROCESSING'
      AND "claimedBy"='portal-mail-sql-test' AND "leaseExpiresAt">CURRENT_TIMESTAMP;
  GET DIAGNOSTICS renewed_count=ROW_COUNT;
  IF renewed_count <> 0 THEN RAISE EXCEPTION 'reassigned_mail_lease_stolen'; END IF;
  UPDATE public."OutboxEvent" SET "claimedBy"='portal-mail-sql-test',status='COMPLETED' WHERE id=picked.id;
  UPDATE public."OutboxEvent" SET "leaseExpiresAt"=CURRENT_TIMESTAMP+interval '2 minutes'
    WHERE id=picked.id AND "organizationId"=prefix AND status='PROCESSING'
      AND "claimedBy"='portal-mail-sql-test' AND "leaseExpiresAt">CURRENT_TIMESTAMP;
  GET DIAGNOSTICS renewed_count=ROW_COUNT;
  IF renewed_count <> 0 THEN RAISE EXCEPTION 'completed_mail_job_resurrected'; END IF;
  IF has_function_privilege('authenticated','public.record_portal_mail_event(uuid,text,timestamptz,text)','execute')
    OR has_function_privilege('anon','public.record_portal_mail_event(uuid,text,timestamptz,text)','execute') THEN
    RAISE EXCEPTION 'provider_receipt_permission'; END IF;
  UPDATE public."OutboxEvent" SET payload = payload ||
    jsonb_build_object('providerId',provider_id,'deliveryOutcome','sent','providerStatus','accepted') WHERE id=picked.id;
  IF public.record_portal_mail_event(gen_random_uuid(),'sent',now(),'foreign') THEN
    RAISE EXCEPTION 'unknown_provider_accepted'; END IF;
  PERFORM public.record_portal_mail_event(provider_id,'delivered',now(),'delivered');
  PERFORM public.record_portal_mail_event(provider_id,'delivered',now(),'delivered');
  PERFORM public.record_portal_mail_event(provider_id,'delivery_delayed',now()-interval '5 seconds','delay');
  IF NOT EXISTS (SELECT 1 FROM public."OutboxEvent" WHERE id=picked.id AND payload->>'providerStatus'='delivered'
    AND (SELECT count(*) FROM jsonb_object_keys(payload->'providerEvents'))=2) THEN
    RAISE EXCEPTION 'incorrect_provider_history'; END IF;
  PERFORM public.record_portal_mail_event(provider_id,'bounced',now(),'bounce');
  PERFORM public.record_portal_mail_event(provider_id,'sent',now(),'late');
  IF NOT EXISTS (SELECT 1 FROM public."OutboxEvent" WHERE id=picked.id AND payload->>'providerStatus'='bounced') THEN
    RAISE EXCEPTION 'terminal_event_overwritten'; END IF;

  IF has_function_privilege('anon','public.claim_portal_mail(text,integer)','EXECUTE')
    OR has_function_privilege('authenticated','public.claim_portal_mail(text,integer)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.claim_portal_mail(text,integer)','EXECUTE')
    OR has_function_privilege('authenticated','public.queue_portal_notification_mail()','EXECUTE') THEN
    RAISE EXCEPTION 'mail_function_acl_invalid';
  END IF;
END;
$test$;

ROLLBACK;
