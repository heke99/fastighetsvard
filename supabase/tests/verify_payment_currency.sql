BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  result jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org_id, 'Betaltest', 'Betaltest AB');
  INSERT INTO public."Brand" (id, "organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (org_id || '-brand', org_id, 'Payment test', org_id, 'Payment test AB', true);
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (org_id || '-person', org_id, 'Test', 'Betalning');
  INSERT INTO public."Invoice" (id, "organizationId", "personId", "invoiceNumber", status,
    "invoiceDate", "dueDate", "totalAmount", currency)
  VALUES (org_id || '-invoice', org_id, org_id || '-person', 'TEST-1', 'SENT',
    LOCALTIMESTAMP, LOCALTIMESTAMP, 5000, 'SEK');
  INSERT INTO public."ExternalReference" ("organizationId", "externalSystem", "entityType", "externalId", "invoiceId")
  VALUES (org_id, 'test', 'invoice', 'invoice', org_id || '-invoice');

  result := public.apply_external_payment(org_id, 'test', 'payment', 'invoice', 100, 'EUR',
    LOCALTIMESTAMP, NULL, NULL);
  IF result->>'reason' IS DISTINCT FROM 'currency_mismatch'
     OR EXISTS (SELECT 1 FROM public."Payment" WHERE "organizationId" = org_id)
     OR (SELECT "paidAmount" FROM public."Invoice" WHERE id = org_id || '-invoice') <> 0 THEN
    RAISE EXCEPTION 'currency_mismatch_applied';
  END IF;

  result := public.apply_external_payment(org_id, 'test', 'payment', 'invoice', 100, 'sek',
    LOCALTIMESTAMP, NULL, NULL);
  IF result->>'status' IS DISTINCT FROM 'created'
     OR (SELECT "paidAmount" FROM public."Invoice" WHERE id = org_id || '-invoice') <> 0
     OR (SELECT amount FROM public."Payment" WHERE id = result->>'paymentId') <> 100 THEN
    RAISE EXCEPTION 'corrected_payment_not_applied';
  END IF;
END
$test$;

ROLLBACK;
