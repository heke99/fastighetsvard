BEGIN;

-- Keep the same RPC and grants for application rollback. Older snapshots still skip
-- before reconciliation, and ambiguous paid balances go through the existing review queue.
CREATE OR REPLACE FUNCTION public.persist_external_invoice(
  p_organization_id text,
  p_external_system text,
  p_entity_type text,
  p_external_id text,
  p_person_id text,
  p_contract_id text,
  p_unit_id text,
  p_credits_invoice_id text,
  p_status public."InvoiceStatus",
  p_invoice jsonb,
  p_source_version text DEFAULT NULL,
  p_source_updated_at timestamp without time zone DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reference public."ExternalReference"%ROWTYPE;
  v_invoice public."Invoice"%ROWTYPE;
  v_invoice_id text;
  v_status_allowed boolean;
  v_line jsonb;
  v_index integer := 0;
  v_incoming_version text := nullif(trim(p_source_version), '');
  v_version_order integer;
  v_existing_version text;
  v_currency text := nullif(upper(trim(p_invoice->>'currency')), '');
  v_invoice_number text := p_invoice->>'invoiceNumber';
BEGIN
  PERFORM public.assert_service_role();
  PERFORM pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('external-invoice', p_organization_id, p_external_system, p_entity_type, p_external_id)::text, 0
  ));
  SELECT * INTO v_reference
  FROM public."ExternalReference"
  WHERE "organizationId" = p_organization_id
    AND "externalSystem" = p_external_system
    AND "entityType" = p_entity_type
    AND "externalId" = p_external_id
  FOR UPDATE;

  IF FOUND AND v_reference."invoiceId" IS NOT NULL THEN
    v_existing_version := nullif(trim(v_reference."sourceVersion"), '');
    IF v_incoming_version IS NOT NULL AND v_incoming_version = v_existing_version THEN
      v_version_order := 0;
    ELSIF v_incoming_version ~ '^[0-9]{1,100}$' AND v_existing_version ~ '^[0-9]{1,100}$' THEN
      v_version_order := sign(v_incoming_version::numeric - v_existing_version::numeric)::integer;
    END IF;
    -- A source timestamp takes precedence over provider revision ordering.
    IF (v_reference."sourceUpdatedAt" IS NOT NULL
        AND (p_source_updated_at IS NULL OR p_source_updated_at < v_reference."sourceUpdatedAt"))
       OR (p_source_updated_at IS NOT DISTINCT FROM v_reference."sourceUpdatedAt"
           AND (v_version_order <= 0 OR
                (v_reference."sourceUpdatedAt" IS NOT NULL AND v_version_order IS NULL)))
       OR (p_source_updated_at IS NULL AND v_existing_version IS NOT NULL AND v_incoming_version IS NULL) THEN
      RETURN jsonb_build_object('status', 'skipped', 'invoiceId', v_reference."invoiceId");
    END IF;

    SELECT * INTO v_invoice
    FROM public."Invoice"
    WHERE id = v_reference."invoiceId" AND "organizationId" = p_organization_id
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'referenced_invoice_not_found'; END IF;
    IF p_person_id IS DISTINCT FROM v_invoice."personId"
       OR p_contract_id IS DISTINCT FROM v_invoice."contractId"
       OR p_unit_id IS DISTINCT FROM v_invoice."unitId"
    THEN RETURN jsonb_build_object('status','review','reason','invoice_identity_mismatch'); END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public."Person" p WHERE p.id = v_invoice."personId" AND p."organizationId" = p_organization_id
    ) THEN RETURN jsonb_build_object('status','review','reason','customer_mismatch'); END IF;
    IF v_invoice."contractId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public."Contract" c JOIN public."ContractParty" cp ON cp."contractId" = c.id
      WHERE c.id = v_invoice."contractId" AND c."organizationId" = p_organization_id
        AND c."unitId" IS NOT DISTINCT FROM v_invoice."unitId"
        AND cp."personId" = v_invoice."personId" AND cp."role" IN ('TENANT','CO_TENANT')
    ) THEN RETURN jsonb_build_object('status','review','reason','contract_party_mismatch'); END IF;
    IF v_invoice."unitId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public."Unit" u WHERE u.id = v_invoice."unitId" AND u."organizationId" = p_organization_id
    ) THEN RETURN jsonb_build_object('status','review','reason','unit_mismatch'); END IF;
    IF coalesce(p_credits_invoice_id, v_invoice."creditsInvoiceId") IS NOT NULL AND (
      NOT (v_invoice."isCreditNote") OR coalesce(p_credits_invoice_id, v_invoice."creditsInvoiceId") = v_invoice.id OR NOT EXISTS (
        SELECT 1 FROM public."Invoice" original
        WHERE original.id = coalesce(p_credits_invoice_id, v_invoice."creditsInvoiceId") AND original."organizationId" = p_organization_id
          AND original."personId" = v_invoice."personId" AND NOT original."isCreditNote"
          AND upper(trim(original.currency)) = coalesce(v_currency, upper(trim(v_invoice.currency)))
      )
    ) THEN RETURN jsonb_build_object('status','review','reason','credit_origin_mismatch'); END IF;
    IF v_currency IS NOT NULL AND v_currency <> upper(trim(v_invoice.currency)) AND EXISTS (
      SELECT 1 FROM public."PaymentAllocation" pa
      JOIN public."Payment" payment ON payment.id = pa."paymentId"
      WHERE pa."invoiceId" = v_invoice.id AND upper(trim(payment.currency)) <> v_currency
    ) THEN
      RETURN jsonb_build_object('status', 'review', 'reason', 'currency_mismatch');
    END IF;
    IF v_invoice_number IS DISTINCT FROM v_invoice."invoiceNumber" THEN
      RETURN jsonb_build_object('status', 'review', 'reason', 'changed_invoice_number');
    END IF;
    v_status_allowed := v_invoice.status = p_status OR CASE v_invoice.status
      WHEN 'DRAFT' THEN p_status IN ('SENT', 'CANCELLED')
      WHEN 'SENT' THEN p_status IN ('PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CREDITED', 'CANCELLED', 'DISPUTED')
      WHEN 'PARTIALLY_PAID' THEN p_status IN ('PAID', 'OVERDUE', 'CREDITED', 'DISPUTED')
      WHEN 'PAID' THEN p_status IN ('CREDITED')
      WHEN 'OVERDUE' THEN p_status IN ('REMINDED', 'PARTIALLY_PAID', 'PAID', 'COLLECTION', 'CREDITED', 'DISPUTED')
      WHEN 'REMINDED' THEN p_status IN ('PARTIALLY_PAID', 'PAID', 'COLLECTION', 'CREDITED', 'DISPUTED')
      WHEN 'COLLECTION' THEN p_status IN ('PAID', 'PARTIALLY_PAID', 'CREDITED')
      WHEN 'DISPUTED' THEN p_status IN ('SENT', 'PAID', 'CREDITED', 'CANCELLED')
      ELSE false
    END;
    -- A rejected transition must not apply the financial snapshot or advance its revision.
    IF NOT coalesce(v_status_allowed, false) THEN
      RETURN jsonb_build_object('status','review','reason','status_conflict','invoiceId',v_invoice.id,
        'statusConflict',true,'internalStatus',v_invoice.status,'externalStatus',p_status);
    END IF;
    -- Compare the amounts the UPDATE would store, including an omitted paid amount.
    IF p_status = 'PAID' AND NOT v_invoice."isCreditNote"
       AND coalesce((p_invoice->>'totalAmount')::numeric(12,2), v_invoice."totalAmount")
         > coalesce((p_invoice->>'paidAmount')::numeric(12,2), v_invoice."paidAmount") THEN
      RETURN jsonb_build_object('status', 'review', 'reason', 'paid_invoice_has_balance', 'invoiceId', v_invoice.id);
    END IF;
    UPDATE public."Invoice"
    SET status = p_status,
        "invoiceDate" = coalesce((p_invoice->>'invoiceDate')::timestamp, "invoiceDate"),
        "periodStart" = CASE WHEN p_invoice ? 'periodStart' THEN nullif(p_invoice->>'periodStart', '')::timestamp ELSE "periodStart" END,
        "periodEnd" = CASE WHEN p_invoice ? 'periodEnd' THEN nullif(p_invoice->>'periodEnd', '')::timestamp ELSE "periodEnd" END,
        "totalAmount" = coalesce((p_invoice->>'totalAmount')::numeric, "totalAmount"),
        "vatAmount" = coalesce((p_invoice->>'vatAmount')::numeric, "vatAmount"),
        currency = coalesce(v_currency, currency),
        bankgiro = CASE WHEN p_invoice ? 'bankgiro' THEN nullif(p_invoice->>'bankgiro', '') ELSE bankgiro END,
        "creditsInvoiceId" = coalesce(p_credits_invoice_id, "creditsInvoiceId"),
        "paidAmount" = coalesce((p_invoice->>'paidAmount')::numeric, "paidAmount"),
        "dueDate" = coalesce((p_invoice->>'dueDate')::timestamp, "dueDate"),
        ocr = CASE WHEN p_invoice ? 'ocr' THEN nullif(p_invoice->>'ocr', '') ELSE ocr END,
        reference = CASE WHEN p_invoice ? 'reference' THEN nullif(p_invoice->>'reference', '') ELSE reference END,
        "updatedAt" = now()
    WHERE id = v_invoice.id;
    IF jsonb_typeof(p_invoice->'lines') = 'array' THEN
      DELETE FROM public."InvoiceLine" WHERE "invoiceId" = v_invoice.id;
      INSERT INTO public."InvoiceLine" (
        id, "invoiceId", description, quantity, "unitPrice", "vatRate", amount, "sortOrder"
      )
      SELECT gen_random_uuid()::text, v_invoice.id, line->>'description',
        (line->>'quantity')::numeric, (line->>'unitPrice')::numeric,
        (line->>'vatRate')::numeric, (line->>'amount')::numeric, position - 1
      FROM jsonb_array_elements(p_invoice->'lines') WITH ORDINALITY AS entry(line, position);
    END IF;
    IF v_invoice.status <> p_status AND v_status_allowed THEN
      INSERT INTO public."InvoiceStatusEvent" (
        id, "invoiceId", "fromStatus", "toStatus", source
      ) VALUES (
        gen_random_uuid()::text, v_invoice.id, v_invoice.status, p_status, 'sync'
      );
    END IF;
    UPDATE public."ExternalReference"
    SET "lastSyncedAt" = now(),
        "syncStatus" = 'synced',
        "sourceVersion" = v_incoming_version,
        "sourceUpdatedAt" = p_source_updated_at,
        "updatedAt" = now()
    WHERE id = v_reference.id;
    RETURN jsonb_build_object(
      'status', 'updated',
      'invoiceId', v_invoice.id,
      'statusConflict', NOT v_status_allowed,
      'internalStatus', v_invoice.status,
      'externalStatus', p_status
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('invoice-number', p_organization_id, v_invoice_number)::text, 0
  ));
  IF EXISTS (
    SELECT 1 FROM public."Invoice"
    WHERE "organizationId" = p_organization_id
      AND "invoiceNumber" = v_invoice_number
  ) THEN
    RETURN jsonb_build_object('status', 'review', 'reason', 'duplicate_invoice_number');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public."Person" p WHERE p.id = p_person_id AND p."organizationId" = p_organization_id
  ) THEN RETURN jsonb_build_object('status','review','reason','customer_mismatch'); END IF;
  IF p_contract_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public."Contract" c JOIN public."ContractParty" cp ON cp."contractId" = c.id
    WHERE c.id = p_contract_id AND c."organizationId" = p_organization_id
      AND c."unitId" IS NOT DISTINCT FROM p_unit_id
      AND cp."personId" = p_person_id AND cp."role" IN ('TENANT','CO_TENANT')
  ) THEN RETURN jsonb_build_object('status','review','reason','contract_party_mismatch'); END IF;
  IF p_unit_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public."Unit" u WHERE u.id = p_unit_id AND u."organizationId" = p_organization_id
  ) THEN RETURN jsonb_build_object('status','review','reason','unit_mismatch'); END IF;
  IF p_credits_invoice_id IS NOT NULL AND (
    NOT (coalesce((p_invoice->>'isCreditNote')::boolean,false)) OR false OR NOT EXISTS (
      SELECT 1 FROM public."Invoice" original
      WHERE original.id = p_credits_invoice_id AND original."organizationId" = p_organization_id
        AND original."personId" = p_person_id AND NOT original."isCreditNote"
        AND upper(trim(original.currency)) = coalesce(v_currency,'SEK')
    )
  ) THEN RETURN jsonb_build_object('status','review','reason','credit_origin_mismatch'); END IF;

  IF p_status = 'PAID' AND NOT coalesce((p_invoice->>'isCreditNote')::boolean, false)
     AND (p_invoice->>'totalAmount')::numeric(12,2) > coalesce((p_invoice->>'paidAmount')::numeric(12,2), 0) THEN
    RETURN jsonb_build_object('status', 'review', 'reason', 'paid_invoice_has_balance');
  END IF;

  v_invoice_id := gen_random_uuid()::text;
  INSERT INTO public."Invoice" (
    id, "organizationId", "personId", "contractId", "unitId", "invoiceNumber",
    status, "invoiceDate", "dueDate", "periodStart", "periodEnd", "totalAmount",
    "vatAmount", "paidAmount", currency, ocr, bankgiro, reference,
    "isCreditNote", "creditsInvoiceId"
  ) VALUES (
    v_invoice_id, p_organization_id, p_person_id, p_contract_id, p_unit_id,
    v_invoice_number, p_status,
    (p_invoice->>'invoiceDate')::timestamp,
    (p_invoice->>'dueDate')::timestamp,
    nullif(p_invoice->>'periodStart', '')::timestamp,
    nullif(p_invoice->>'periodEnd', '')::timestamp,
    (p_invoice->>'totalAmount')::numeric,
    coalesce((p_invoice->>'vatAmount')::numeric, 0),
    coalesce((p_invoice->>'paidAmount')::numeric, 0),
    coalesce(v_currency, 'SEK'),
    nullif(p_invoice->>'ocr', ''),
    nullif(p_invoice->>'bankgiro', ''),
    nullif(p_invoice->>'reference', ''),
    coalesce((p_invoice->>'isCreditNote')::boolean, false),
    p_credits_invoice_id
  );
  FOR v_line IN SELECT value FROM jsonb_array_elements(coalesce(p_invoice->'lines', '[]'::jsonb))
  LOOP
    INSERT INTO public."InvoiceLine" (
      id, "invoiceId", description, quantity, "unitPrice", "vatRate", amount, "sortOrder"
    ) VALUES (
      gen_random_uuid()::text, v_invoice_id, v_line->>'description',
      (v_line->>'quantity')::numeric, (v_line->>'unitPrice')::numeric,
      (v_line->>'vatRate')::numeric, (v_line->>'amount')::numeric, v_index
    );
    v_index := v_index + 1;
  END LOOP;
  INSERT INTO public."InvoiceStatusEvent" (id, "invoiceId", "toStatus", source)
  VALUES (gen_random_uuid()::text, v_invoice_id, p_status, 'sync');
  INSERT INTO public."ExternalReference" (
    id, "organizationId", "externalSystem", "entityType", "externalId",
    "invoiceId", "syncStatus", "lastSyncedAt", "sourceVersion", "sourceUpdatedAt"
  ) VALUES (
    gen_random_uuid()::text, p_organization_id, p_external_system, p_entity_type,
    p_external_id, v_invoice_id, 'synced', now(), v_incoming_version, p_source_updated_at
  )
  ON CONFLICT ("organizationId", "externalSystem", "entityType", "externalId")
  DO UPDATE SET "invoiceId" = EXCLUDED."invoiceId", "syncStatus" = 'synced',
    "lastSyncedAt" = now(), "sourceVersion" = EXCLUDED."sourceVersion",
    "sourceUpdatedAt" = EXCLUDED."sourceUpdatedAt", "updatedAt" = now()
  WHERE "ExternalReference"."invoiceId" IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'external_invoice_reference_conflict'; END IF;
  RETURN jsonb_build_object('status', 'created', 'invoiceId', v_invoice_id);
END;
$$;

COMMIT;
