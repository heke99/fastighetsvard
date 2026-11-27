BEGIN;

CREATE VIEW public.admin_invoice_currency_metrics WITH (security_invoker = true) AS
SELECT
  "organizationId",
  upper(trim(currency)) AS currency,
  count(*) FILTER (WHERE NOT "isCreditNote") AS "invoiceCount",
  sum(CASE WHEN "isCreditNote" THEN -abs("totalAmount") ELSE "totalAmount" END) AS "totalAmount",
  sum(CASE WHEN "isCreditNote" THEN -abs("paidAmount") ELSE "paidAmount" END) AS "paidAmount",
  count(*) FILTER (WHERE is_overdue) AS "overdueCount",
  coalesce(sum("totalAmount" - "paidAmount") FILTER (WHERE is_overdue), 0) AS "overdueBalance"
FROM (
  SELECT i.*,
    NOT i."isCreditNote" AND i."totalAmount" > i."paidAmount"
    AND i.status IN ('SENT', 'PARTIALLY_PAID', 'OVERDUE', 'REMINDED', 'COLLECTION')
    AND i."dueDate"::date < (now() AT TIME ZONE 'Europe/Stockholm')::date AS is_overdue
  FROM public."Invoice" i
  WHERE i.status NOT IN ('DRAFT', 'CANCELLED')
) issued
GROUP BY "organizationId", upper(trim(currency));

REVOKE ALL ON public.admin_invoice_currency_metrics FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.admin_invoice_currency_metrics TO service_role;

COMMIT;
