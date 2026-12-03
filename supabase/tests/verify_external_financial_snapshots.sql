BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  person_id text;
  payment_id text;
  invoice_id text;
  result jsonb;
  source_time timestamp := '2026-11-20 10:00';
  invoice jsonb := '{
    "invoiceNumber":"REF-1", "invoiceDate":"2026-11-01", "dueDate":"2026-11-15",
    "totalAmount":1000, "paidAmount":800, "vatAmount":100, "currency":"EUR",
    "lines":[{"description":"Original","quantity":1,"unitPrice":1000,"vatRate":10,"amount":1000}]
  }'::jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org_id, 'Synktest', 'Synktest AB');
  INSERT INTO public."Brand" (id, "organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (org_id || '-brand', org_id, 'Sync test', org_id, 'Sync test AB', true);

  result := public.upsert_external_customer(org_id, 'Jane', 'First',
    p_external_system => ' Provider ', p_external_customer_id => ' customer ');
  person_id := result->>'personId';
  result := public.upsert_external_customer(org_id, 'Jane', 'Second', 'new@example.test',
    p_external_system => 'Provider', p_external_customer_id => 'customer');
  IF result->>'personId' IS DISTINCT FROM person_id
     OR (SELECT count(*) FROM public."Person" WHERE "organizationId" = org_id) <> 1 THEN
    RAISE EXCEPTION 'external_customer_rebound';
  END IF;

  INSERT INTO public."PersonRole" ("personId", role) VALUES (person_id, 'TENANT');
  IF NOT EXISTS (SELECT 1 FROM public.api_tenant_catalog WHERE id = person_id AND NOT "hasActiveContract") THEN
    RAISE EXCEPTION 'registered_tenant_missing';
  END IF;
  IF has_table_privilege('authenticated', 'public.api_tenant_catalog', 'SELECT')
     OR has_table_privilege('anon', 'public.admin_invoice_currency_metrics', 'SELECT') THEN
    RAISE EXCEPTION 'api_views_exposed';
  END IF;

  result := public.persist_external_invoice(org_id, 'test', 'invoice', 'invoice', person_id,
    NULL, NULL, NULL, 'PARTIALLY_PAID', invoice, '10', source_time);
  invoice_id := result->>'invoiceId';
  IF result->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'invoice_not_created'; END IF;

  result := public.persist_external_invoice(org_id, 'test', 'invoice', 'invoice', person_id,
    NULL, NULL, NULL, 'PAID', invoice || '{"totalAmount":9000,"lines":[]}', '99', source_time - interval '1 second');
  IF result->>'status' IS DISTINCT FROM 'skipped'
     OR (SELECT "totalAmount" FROM public."Invoice" WHERE id = invoice_id) <> 1000 THEN
    RAISE EXCEPTION 'stale_invoice_accepted';
  END IF;

  result := public.persist_external_invoice(org_id, 'test', 'invoice', 'invoice', person_id,
    NULL, NULL, NULL, 'PARTIALLY_PAID',
    (invoice - 'paidAmount') || '{"totalAmount":1100,"vatAmount":110,"lines":[]}', '11', source_time);
  IF result->>'status' IS DISTINCT FROM 'updated'
     OR NOT EXISTS (SELECT 1 FROM public."Invoice" WHERE id = invoice_id
       AND "totalAmount" = 1100 AND "vatAmount" = 110 AND "paidAmount" = 800)
     OR EXISTS (SELECT 1 FROM public."InvoiceLine" WHERE "invoiceId" = invoice_id) THEN
    RAISE EXCEPTION 'invoice_financial_correction_not_applied';
  END IF;

  result := public.persist_external_invoice(org_id, 'test', 'invoice', 'invoice', person_id,
    NULL, NULL, NULL, 'PARTIALLY_PAID', invoice, '9', source_time);
  IF result->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'older_revision_accepted'; END IF;

  result := public.apply_external_payment(org_id, 'test', 'payment', 'invoice', 200, 'EUR', source_time, NULL, NULL, source_time);
  payment_id := result->>'paymentId';
  IF result->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'payment_not_created'; END IF;

  result := public.apply_external_payment(org_id, 'test', 'payment', 'invoice', 250, 'eur', source_time, NULL, NULL, source_time + interval '1 second');
  IF result->>'status' IS DISTINCT FROM 'updated'
     OR result->>'paymentId' IS DISTINCT FROM payment_id
     OR NOT EXISTS (SELECT 1 FROM public."PaymentAllocation" WHERE "paymentId" = payment_id AND amount = 250 AND "correctedAt" IS NOT NULL)
     OR (SELECT "paidAmount" FROM public."Invoice" WHERE id = invoice_id) <> 800 THEN
    RAISE EXCEPTION 'payment_correction_overwrote_snapshot_or_created_duplicate';
  END IF;

  result := public.apply_external_payment(org_id, 'test', 'payment', 'invoice', 250, 'EUR', source_time, NULL, NULL, source_time + interval '1 second');
  IF result->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'identical_payment_not_skipped'; END IF;

  result := public.apply_external_payment(org_id, 'test', 'payment', 'invoice', 200, 'EUR', source_time, NULL, NULL, source_time);
  IF result->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'older_payment_not_skipped'; END IF;

  result := public.apply_external_payment(org_id, 'test', 'payment', 'invoice', 300, 'EUR', source_time, NULL, NULL, source_time + interval '1 second');
  IF result->>'reason' IS DISTINCT FROM 'payment_source_order_conflict' THEN
    RAISE EXCEPTION 'conflicting_same_timestamp_payment_not_flagged';
  END IF;

  result := public.apply_external_payment(org_id, 'test', 'payment', 'invoice', 200, 'EUR', source_time, NULL, NULL);
  IF result->>'reason' IS DISTINCT FROM 'payment_source_order_conflict'
     OR NOT EXISTS (SELECT 1 FROM public."Payment" WHERE id = payment_id AND amount = 250)
     OR NOT EXISTS (SELECT 1 FROM public."PaymentAllocation" WHERE "paymentId" = payment_id AND amount = 250)
     OR (SELECT "paidAmount" FROM public."Invoice" WHERE id = invoice_id) <> 800 THEN
    RAISE EXCEPTION 'ambiguous_payment_modified_financial_state';
  END IF;

  -- FAD-057: additional partial history must not replace the authoritative snapshot.
  result := public.apply_external_payment(org_id, 'test', 'payment-second', 'invoice', 100, 'EUR', source_time, NULL, NULL, source_time);
  IF result->>'status' IS DISTINCT FROM 'created' OR (SELECT "paidAmount" FROM public."Invoice" WHERE id = invoice_id) <> 800 THEN
    RAISE EXCEPTION 'partial_payment_history_overwrote_invoice_snapshot';
  END IF;

  INSERT INTO public."Invoice" ("organizationId", "personId", "invoiceNumber", "invoiceDate", "dueDate",
      status, currency, "totalAmount", "paidAmount", "isCreditNote")
  VALUES
    (org_id, person_id, 'draft', source_time, source_time, 'DRAFT', 'EUR', 500, 0, false),
    (org_id, person_id, 'cancelled', source_time, source_time, 'CANCELLED', 'EUR', 500, 0, false),
    (org_id, person_id, 'credit', source_time, source_time, 'SENT', 'EUR', 100, 0, true),
    (org_id, person_id, 'sek', source_time, source_time, 'PAID', 'SEK', 500, 500, false);

  IF NOT EXISTS (SELECT 1 FROM public.admin_invoice_currency_metrics
      WHERE "organizationId" = org_id AND currency = 'EUR'
        AND "invoiceCount" = 1 AND "totalAmount" = 1000 AND "paidAmount" = 800)
     OR NOT EXISTS (SELECT 1 FROM public.admin_invoice_currency_metrics
      WHERE "organizationId" = org_id AND currency = 'SEK'
        AND "invoiceCount" = 1 AND "totalAmount" = 500 AND "paidAmount" = 500) THEN
    RAISE EXCEPTION 'financial_report_amounts_incorrect';
  END IF;
  result := public.persist_external_invoice(org_id, 'test', 'invoice', 'missing-paid', person_id,
    NULL, NULL, NULL, 'PAID', (invoice - 'paidAmount') || '{"invoiceNumber":"MISSING-PAID"}', '1', source_time);
  IF result->>'status' IS DISTINCT FROM 'review' OR result->>'reason' IS DISTINCT FROM 'paid_invoice_has_balance'
     OR EXISTS (SELECT 1 FROM public."Invoice" WHERE "organizationId" = org_id AND "invoiceNumber" = 'MISSING-PAID')
     OR EXISTS (SELECT 1 FROM public."ExternalReference" WHERE "organizationId" = org_id AND "externalId" = 'missing-paid') THEN
    RAISE EXCEPTION 'new_paid_invoice_with_balance_was_saved';
  END IF;

  result := public.persist_external_invoice(org_id, 'test', 'invoice', 'invoice', person_id,
    NULL, NULL, NULL, 'PAID', (invoice - 'paidAmount') || '{"totalAmount":1200}', '12', source_time);
  IF result->>'status' IS DISTINCT FROM 'review' OR result->>'reason' IS DISTINCT FROM 'paid_invoice_has_balance'
     OR NOT EXISTS (SELECT 1 FROM public."Invoice" WHERE id = invoice_id
       AND status = 'PARTIALLY_PAID' AND "totalAmount" = 1100 AND "paidAmount" = 800)
     OR NOT EXISTS (SELECT 1 FROM public."ExternalReference" WHERE "organizationId" = org_id
       AND "externalId" = 'invoice' AND "sourceVersion" = '11')
     OR EXISTS (SELECT 1 FROM public."InvoiceStatusEvent" WHERE "invoiceId" = invoice_id AND "toStatus" = 'PAID')
     OR EXISTS (SELECT 1 FROM public."InvoiceLine" WHERE "invoiceId" = invoice_id) THEN
    RAISE EXCEPTION 'contradictory_paid_snapshot_changed_applied_state';
  END IF;

  result := public.persist_external_invoice(org_id, 'test', 'invoice', 'invoice', person_id,
    NULL, NULL, NULL, 'PAID', invoice || '{"totalAmount":1100,"paidAmount":1100,"lines":[]}', '12', source_time);
  IF result->>'status' IS DISTINCT FROM 'updated' THEN RAISE EXCEPTION 'paid_transition_failed'; END IF;
  result := public.persist_external_invoice(org_id, 'test', 'invoice', 'invoice', person_id,
    NULL, NULL, NULL, 'SENT', invoice || '{"totalAmount":9000}', '13', source_time);
  IF result->>'status' IS DISTINCT FROM 'review' OR result->>'reason' IS DISTINCT FROM 'status_conflict'
     OR NOT EXISTS (SELECT 1 FROM public."Invoice" WHERE id = invoice_id AND status = 'PAID' AND "totalAmount" = 1100)
     OR NOT EXISTS (SELECT 1 FROM public."ExternalReference" WHERE "organizationId"=org_id AND "externalId"='invoice' AND "sourceVersion"='12')
  THEN RAISE EXCEPTION 'invalid_transition_changed_financial_snapshot'; END IF;

  result := public.persist_external_invoice(org_id, 'test', 'invoice', 'rounded-paid', person_id,
    NULL, NULL, NULL, 'PAID',
    invoice || '{"invoiceNumber":"ROUNDED-PAID","totalAmount":1200,"paidAmount":1199.999}', '1', source_time);
  IF result->>'status' IS DISTINCT FROM 'created'
     OR NOT EXISTS (SELECT 1 FROM public."Invoice" WHERE id = result->>'invoiceId'
       AND status = 'PAID' AND "totalAmount" = "paidAmount") THEN
    RAISE EXCEPTION 'paid_snapshot_at_stored_precision_not_created';
  END IF;

  INSERT INTO public."Person" (id,"organizationId","firstName","lastName") VALUES (org_id||'-other',org_id,'Other','Person');
  result := public.persist_external_invoice(org_id, 'test', 'credit_note', 'valid-credit', person_id,
    NULL,NULL,invoice_id,'SENT',invoice || '{"invoiceNumber":"VALID-CREDIT","isCreditNote":true}', '1',source_time);
  IF result->>'status' IS DISTINCT FROM 'created' OR NOT EXISTS (
    SELECT 1 FROM public."Invoice" WHERE "organizationId" = org_id AND "invoiceNumber" = 'VALID-CREDIT'
      AND "creditsInvoiceId" = invoice_id AND "isCreditNote"
  ) THEN RAISE EXCEPTION 'valid_credit_relation_missing'; END IF;
  result := public.persist_external_invoice(org_id, 'test', 'credit_note', 'bad-credit', org_id||'-other',
    NULL,NULL,invoice_id,'SENT',invoice || '{"invoiceNumber":"BAD-CREDIT","isCreditNote":true}', '1',source_time);
  IF result->>'status' IS DISTINCT FROM 'review' OR result->>'reason' IS DISTINCT FROM 'credit_origin_mismatch'
  THEN RAISE EXCEPTION 'wrong_customer_credit_accepted'; END IF;
  result := public.persist_external_invoice(org_id, 'test', 'credit_note', 'bad-currency', person_id,
    NULL,NULL,invoice_id,'SENT',invoice || '{"invoiceNumber":"BAD-CURRENCY","isCreditNote":true,"currency":"SEK"}', '1',source_time);
  IF result->>'status' IS DISTINCT FROM 'review' OR result->>'reason' IS DISTINCT FROM 'credit_origin_mismatch'
  THEN RAISE EXCEPTION 'wrong_currency_credit_accepted'; END IF;
END
$test$;

-- The live admin dashboard reads this security-invoker view as service_role.
-- Running as postgres would conceal missing grants on its underlying table.
SET LOCAL ROLE service_role;
SELECT count(*) FROM public.admin_invoice_currency_metrics;
SELECT count(*) FROM public."User";
SELECT count(*) FROM public."Role";
SELECT count(*) FROM public."UserRole";
RESET ROLE;

ROLLBACK;
