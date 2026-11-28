BEGIN;

DROP FUNCTION public.apply_external_payment(text, text, text, text, numeric, text, timestamp, text, text);

CREATE FUNCTION public.apply_external_payment(
  p_organization_id text,
  p_external_system text,
  p_external_payment_id text,
  p_external_invoice_id text,
  p_amount numeric,
  p_currency text,
  p_paid_at timestamp without time zone,
  p_method text,
  p_reference text,
  p_source_updated_at timestamp DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_reference public."ExternalReference"%ROWTYPE;
  v_invoice public."Invoice"%ROWTYPE;
  v_payment public."Payment"%ROWTYPE;
  v_allocation public."PaymentAllocation"%ROWTYPE;
  v_currency text := upper(trim(p_currency));
  v_amount public."Payment".amount%TYPE := p_amount;
  v_paid_at public."Payment"."paidAt"%TYPE := p_paid_at;
  v_source_updated_at public."ExternalReference"."sourceUpdatedAt"%TYPE := p_source_updated_at;
BEGIN
  PERFORM public.assert_service_role();
  PERFORM pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('external-payment', p_organization_id, p_external_system, p_external_payment_id)::text, 0
  ));

  SELECT * INTO v_reference
  FROM public."ExternalReference"
  WHERE "organizationId" = p_organization_id AND "externalSystem" = p_external_system
    AND "entityType" = 'payment' AND "externalId" = p_external_payment_id
  FOR UPDATE;

  SELECT i.* INTO v_invoice
  FROM public."ExternalReference" er
  JOIN public."Invoice" i ON i.id = er."invoiceId" AND i."organizationId" = er."organizationId"
  WHERE er."organizationId" = p_organization_id AND er."externalSystem" = p_external_system
    AND er."entityType" = 'invoice' AND er."externalId" = p_external_invoice_id
  FOR UPDATE OF i;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'review'); END IF;
  IF v_currency IS DISTINCT FROM upper(trim(v_invoice.currency)) THEN
    RETURN jsonb_build_object('status', 'review', 'reason', 'currency_mismatch');
  END IF;

  IF v_reference."paymentId" IS NOT NULL THEN
    SELECT * INTO STRICT v_payment
    FROM public."Payment"
    WHERE id = v_reference."paymentId" AND "organizationId" = p_organization_id
    FOR UPDATE;
    SELECT * INTO STRICT v_allocation
    FROM public."PaymentAllocation"
    WHERE "paymentId" = v_payment.id
    FOR UPDATE;
    IF v_allocation."invoiceId" <> v_invoice.id THEN
      RETURN jsonb_build_object('status', 'review', 'reason', 'invoice_mismatch');
    END IF;
    IF v_source_updated_at < v_reference."sourceUpdatedAt" THEN
      RETURN jsonb_build_object('status', 'skipped', 'paymentId', v_payment.id, 'invoiceId', v_invoice.id);
    END IF;
    IF v_payment.amount = v_amount AND v_allocation.amount = v_amount
       AND v_payment.currency = v_currency AND v_payment."paidAt" = v_paid_at
       AND v_payment.method IS NOT DISTINCT FROM p_method
       AND v_payment.reference IS NOT DISTINCT FROM p_reference THEN
      IF v_source_updated_at IS NOT NULL
         AND (v_reference."sourceUpdatedAt" IS NULL OR v_source_updated_at > v_reference."sourceUpdatedAt") THEN
        UPDATE public."ExternalReference" SET "sourceUpdatedAt" = v_source_updated_at, "updatedAt" = now()
        WHERE id = v_reference.id;
      END IF;
      RETURN jsonb_build_object('status', 'skipped', 'paymentId', v_payment.id, 'invoiceId', v_invoice.id);
    END IF;

    IF v_source_updated_at IS NULL OR v_reference."sourceUpdatedAt" IS NULL
       OR v_source_updated_at = v_reference."sourceUpdatedAt" THEN
      RETURN jsonb_build_object('status', 'review', 'reason', 'payment_source_order_conflict');
    END IF;

    UPDATE public."Payment" SET amount = v_amount, currency = v_currency,
      "paidAt" = v_paid_at, method = p_method, reference = p_reference
    WHERE id = v_payment.id;
    UPDATE public."PaymentAllocation" SET amount = v_amount WHERE id = v_allocation.id;
  ELSE
    INSERT INTO public."Payment" ("organizationId", amount, currency, "paidAt", method, reference)
    VALUES (p_organization_id, v_amount, v_currency, v_paid_at, p_method, p_reference)
    RETURNING * INTO v_payment;
    INSERT INTO public."PaymentAllocation" ("paymentId", "invoiceId", amount)
    VALUES (v_payment.id, v_invoice.id, v_amount);
  END IF;

  INSERT INTO public."ExternalReference" (
    "organizationId", "externalSystem", "entityType", "externalId", "paymentId", "syncStatus", "lastSyncedAt", "sourceUpdatedAt"
  )
  VALUES (p_organization_id, p_external_system, 'payment', p_external_payment_id, v_payment.id, 'synced', now(), v_source_updated_at)
  ON CONFLICT ("organizationId", "externalSystem", "entityType", "externalId")
  DO UPDATE SET "paymentId" = EXCLUDED."paymentId", "syncStatus" = 'synced', "lastSyncedAt" = now(),
    "sourceUpdatedAt" = EXCLUDED."sourceUpdatedAt", "updatedAt" = now()
  WHERE "ExternalReference"."paymentId" IS NULL OR "ExternalReference"."paymentId" = EXCLUDED."paymentId";
  IF NOT FOUND THEN RAISE EXCEPTION 'external_payment_reference_conflict'; END IF;

  -- Invoice snapshots own the cumulative paid amount and lifecycle state.
  RETURN jsonb_build_object(
    'status', CASE WHEN v_reference."paymentId" IS NULL THEN 'created' ELSE 'updated' END,
    'paymentId', v_payment.id, 'invoiceId', v_invoice.id
  );
END
$function$;

REVOKE ALL ON FUNCTION public.apply_external_payment(text, text, text, text, numeric, text, timestamp, text, text, timestamp)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_external_payment(text, text, text, text, numeric, text, timestamp, text, text, timestamp)
  TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
