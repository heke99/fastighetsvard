BEGIN;

ALTER TABLE public."WebhookSubscription"
  ADD COLUMN "retiredAt" timestamp(3),
  ADD CONSTRAINT "WebhookSubscription_retired_inactive" CHECK ("retiredAt" IS NULL OR NOT "isActive");

COMMIT;
