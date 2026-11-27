BEGIN;

-- A rounded timestamp(3) can land after the transaction timestamp and
-- prevent a freshly inserted event from being claimed in that transaction.
ALTER TABLE public."InboundWebhookEvent"
  ALTER COLUMN "processingDueAt" SET DEFAULT date_trunc('milliseconds', CURRENT_TIMESTAMP AT TIME ZONE 'UTC');

ALTER TABLE public."OutboxEvent"
  ALTER COLUMN "nextAttemptAt" SET DEFAULT date_trunc('milliseconds', LOCALTIMESTAMP);

COMMIT;
