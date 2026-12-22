BEGIN;
SET LOCAL lock_timeout='2s';
DO $test$
DECLARE
  prefix text := gen_random_uuid()::text;
  owner_auth uuid := gen_random_uuid();
  other_auth uuid := gen_random_uuid();
  owner_id text:=prefix||'-owner';
  items text[];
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
  -- Read model only. These portal paths use authenticated table reads, no dedicated RPC.
  INSERT INTO public."Invoice"(id,"organizationId","personId","invoiceNumber",status,"invoiceDate","dueDate","totalAmount","paidAmount",currency,"isCreditNote","creditsInvoiceId","pdfUrl")
  VALUES
    (prefix||'1',prefix,owner_id,prefix||'1','SENT','2026-12-01','2026-12-31',900,0,'SEK',false,NULL,NULL),
    (prefix||'2',prefix,owner_id,prefix||'2','PAID','2026-12-31','2027-01-31',800,800,'SEK',false,NULL,'https://example.invalid/test.pdf'),
    (prefix||'3',prefix,owner_id,prefix||'3','SENT','2027-01-01','2027-01-31',100,0,'SEK',true,prefix||'1',NULL),
    (prefix||'4',prefix,owner_id,prefix||'4','SENT','2026-11-30','2026-12-31',600,600,'SEK',false,NULL,NULL),
    (prefix||'5',prefix,prefix||'-other',prefix||'5','SENT','2026-12-01','2026-12-31',700,0,'SEK',false,NULL,NULL);
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub',owner_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',owner_auth)::text,true);
  -- K83/84: test the generated debit flag, status and half-open interval across year end.
  SELECT array_agg(id ORDER BY "invoiceDate" DESC,id) INTO items FROM public."Invoice"
    WHERE "personId"=owner_id AND "invoiceDate">='2026-12-01' AND "invoiceDate"<'2027-01-01';
  IF items IS DISTINCT FROM ARRAY[prefix||'2',prefix||'1'] OR
    (SELECT count(*) FROM public."Invoice" WHERE "personId"=owner_id)<>4 OR
    (SELECT array_agg(id) FROM public."Invoice" WHERE "personId"=owner_id AND status='PAID') IS DISTINCT FROM ARRAY[prefix||'2'] OR
    (SELECT array_agg(id) FROM public."Invoice" WHERE "personId"=owner_id AND status IN ('SENT','PARTIALLY_PAID','OVERDUE','REMINDED','COLLECTION')
      AND "hasOpenDebit") IS DISTINCT FROM ARRAY[prefix||'1'] THEN RAISE EXCEPTION 'history filters'; END IF;
  -- K85: neither selected December ID is part of the January result.
  IF EXISTS(SELECT FROM public."Invoice" WHERE "organizationId"=prefix AND "personId"=owner_id
        AND id=ANY(items) AND "invoiceDate">='2027-01-01' AND "invoiceDate"<'2027-02-01')
    OR (SELECT array_agg(id) FROM public."Invoice" WHERE "organizationId"=prefix AND "personId"=owner_id
        AND "invoiceDate">='2027-01-01' AND "invoiceDate"<'2027-02-01') IS DISTINCT FROM ARRAY[prefix||'3']
    THEN RAISE EXCEPTION 'December selection persisted in January'; END IF;
  -- K86: reverse credit lookup and direct original read.
  IF (SELECT array_agg(id) FROM public."Invoice" WHERE "creditsInvoiceId"=prefix||'1' AND "personId"=owner_id) IS DISTINCT FROM ARRAY[prefix||'3']
    OR NOT EXISTS(SELECT FROM public."Invoice" WHERE id=prefix||'1' AND "personId"=owner_id AND NOT "isCreditNote")
    THEN RAISE EXCEPTION 'invoice credit link'; END IF;
  -- K85/121: owner-scoped metadata only. No HTTP, source resolution or ZIP generation.
  SELECT array_agg(id ORDER BY id) INTO items FROM public."Invoice" WHERE "organizationId"=prefix AND "personId"=owner_id
    AND id IN (prefix||'1',prefix||'2',prefix||'5');
  IF items IS DISTINCT FROM ARRAY[prefix||'1',prefix||'2'] OR
    NOT EXISTS(SELECT FROM public."Invoice" WHERE id=prefix||'1' AND "pdfUrl" IS NULL) OR
    NOT EXISTS(SELECT FROM public."Invoice" WHERE id=prefix||'2' AND "pdfUrl"='https://example.invalid/test.pdf')
    THEN RAISE EXCEPTION 'invoice file metadata'; END IF;
  PERFORM set_config('request.jwt.claim.sub',other_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',other_auth)::text,true);
  IF (SELECT array_agg(id) FROM public."Invoice" WHERE "organizationId"=prefix) IS DISTINCT FROM ARRAY[prefix||'5']
    THEN RAISE EXCEPTION 'second resident invoice scope'; END IF;
  RESET ROLE;
END
$test$;
ROLLBACK;
