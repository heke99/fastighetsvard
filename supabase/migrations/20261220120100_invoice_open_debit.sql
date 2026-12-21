BEGIN;

-- Filter before count/range. No separate relation, extra grants or change to RLS.
ALTER TABLE public."Invoice" ADD COLUMN "hasOpenDebit" boolean
  GENERATED ALWAYS AS (NOT "isCreditNote" AND "totalAmount" > "paidAmount") STORED;

COMMIT;
