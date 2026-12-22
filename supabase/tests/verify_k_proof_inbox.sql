BEGIN;
SET LOCAL lock_timeout='2s';
DO $test$
DECLARE
  prefix text := gen_random_uuid()::text;
  owner_auth uuid := gen_random_uuid();
  other_auth uuid := gen_random_uuid();
  page jsonb;
  bid text;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (prefix, 'Paging test', 'Paging test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
    VALUES (prefix, 'Paging test', prefix, 'Paging test AB', true);
  INSERT INTO auth.users (id, email) VALUES
    (owner_auth, prefix || '-owner@example.invalid'), (other_auth, prefix || '-other@example.invalid');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName") VALUES
    (prefix || '-owner', prefix, 'Test', 'Owner'), (prefix || '-other', prefix, 'Test', 'Other');
  INSERT INTO public."User" (id, "authUserId", "organizationId", "personId", email, "isActive") VALUES
    (prefix || '-owner-user', owner_auth, prefix, prefix || '-owner', prefix || '-owner@example.invalid', true),
    (prefix || '-other-user', other_auth, prefix, prefix || '-other', prefix || '-other@example.invalid', true);
  -- K58/59/88 data only. No rendered text or link targets tested here.
  SELECT id INTO STRICT bid FROM public."Brand" WHERE "organizationId"=prefix;
  UPDATE public."Person" SET "optionalNotificationsEnabled"=false WHERE "organizationId"=prefix;
  INSERT INTO public."Message"(id,"organizationId","brandId","recipientPersonId",subject,body,"isImportant")
    VALUES(prefix||'-m',prefix,bid,prefix||'-owner','Test','Test',false),
          (prefix||'-x',prefix,bid,prefix||'-other','Test','Test',false);
  INSERT INTO public."Notification"(id,"organizationId","brandId","personId","eventType",title,body,"isImportant")
    VALUES(prefix||'-n',prefix,bid,prefix||'-owner','synthetic','Test','Test',false),
          (prefix||'-n2',prefix,bid,prefix||'-owner','synthetic','Test','Test',false);
  INSERT INTO public."Document" (id, "organizationId", "personId", type, title, "fileName", "mimeType",
    "sizeBytes", "storageKey", sha256, "storageBucket") VALUES
    (prefix || '-doc', prefix, prefix || '-owner', 'OTHER', 'A', 'a.pdf', 'application/pdf', 100,
      prefix || '/' || prefix || '-owner/a.pdf', 'test', 'tenant-documents');
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', owner_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', owner_auth)::text, true);
  SET LOCAL ROLE authenticated;
  IF (SELECT count(*) FROM public."Message" WHERE "organizationId"=prefix AND "recipientPersonId"=prefix||'-owner' AND "readAt" IS NULL)<>1
    OR (SELECT count(*) FROM public."Notification" WHERE "organizationId"=prefix AND "personId"=prefix||'-owner' AND "readAt" IS NULL)<>2
    OR public.current_person_inbox_page('message',0,50,true)->'items'->0->>'id' IS DISTINCT FROM prefix||'-m'
    OR public.current_person_inbox_page('notification',0,50,true)->>'total' IS DISTINCT FROM '2'
  THEN RAISE EXCEPTION 'inbox totals'; END IF;
  UPDATE public."Message" SET "readAt"=now() WHERE id=prefix||'-m' AND "readAt" IS NULL;
  IF public.current_person_inbox_page('message',0,50,true) IS DISTINCT FROM '{"items":[],"total":0}'::jsonb
    OR public.current_person_inbox_page('message',0,50,false)->>'total' IS DISTINCT FROM '1'
    OR public.current_person_inbox_page('notification',0,50,true)->>'total' IS DISTINCT FROM '2'
  THEN RAISE EXCEPTION 'read message changed wrong tab'; END IF;
  UPDATE public."Notification" SET "readAt"=now() WHERE id IN (prefix||'-n',prefix||'-n2') AND "readAt" IS NULL;
  IF public.current_person_inbox_page('notification',0,50,true) IS DISTINCT FROM '{"items":[],"total":0}'::jsonb
    OR public.current_person_inbox_page('notification',0,50,false)->>'total' IS DISTINCT FROM '2'
  THEN RAISE EXCEPTION 'notification empty state'; END IF;
  page := public.current_person_document_catalog_page(NULL,0,50,NULL,'nothing');
  IF page->'items' IS DISTINCT FROM '[]'::jsonb OR page->>'total' IS DISTINCT FROM '0'
    OR public.current_person_document_catalog_page(NULL,0,50,NULL,NULL)->>'total' IS DISTINCT FROM '1'
  THEN RAISE EXCEPTION 'filtered document empty state'; END IF;
  PERFORM set_config('request.jwt.claim.sub', other_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', other_auth)::text, true);
  IF public.current_person_document_catalog_page(NULL,0,50,NULL,NULL)->>'total' IS DISTINCT FROM '0'
    OR public.current_person_inbox_page('message',0,50,true)->'items'->0->>'id' IS DISTINCT FROM prefix||'-x'
  THEN RAISE EXCEPTION 'empty catalog or unrelated message changed'; END IF;
  RESET ROLE;
END
$test$;
ROLLBACK;
