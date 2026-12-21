BEGIN;
SET LOCAL lock_timeout = '4s';

-- F77. listing.status_changed is an internal receipt. Publication has its own
-- listing.published outbox row. Completing the receipt records no delivery.
CREATE FUNCTION public.archive_listing_status_receipt()
RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  NEW."webhookEligible" := false;
  NEW.status := 'COMPLETED';
  NEW."completedAt" := CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.archive_listing_status_receipt() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER archive_listing_status_receipt
BEFORE INSERT ON public."OutboxEvent"
FOR EACH ROW WHEN (
  NEW."eventType" = 'listing.status_changed' AND NEW."aggregateType" = 'listing'
  AND NEW."recipient" IS NULL AND NEW.status = 'PENDING' AND NEW."attemptCount" = 0
  AND NEW."claimedAt" IS NULL AND NEW."claimedBy" IS NULL AND NEW."leaseExpiresAt" IS NULL
  AND NEW."providerId" IS NULL AND NEW."lastError" IS NULL
  AND NEW."completedAt" IS NULL AND NEW."deadLetterAt" IS NULL
)
EXECUTE FUNCTION public.archive_listing_status_receipt();

-- Retain IDs, timestamps of creation, payloads and idempotency keys. Do not
-- touch pre-dispatch history, attempts, leased jobs or explicit recipients.
UPDATE public."OutboxEvent"
SET "webhookEligible" = false, status = 'COMPLETED', "completedAt" = CURRENT_TIMESTAMP
WHERE "webhookEligible" AND "eventType" = 'listing.status_changed' AND "aggregateType" = 'listing'
  AND "recipient" IS NULL AND status = 'PENDING' AND "attemptCount" = 0
  AND "claimedAt" IS NULL AND "claimedBy" IS NULL AND "leaseExpiresAt" IS NULL
  AND "providerId" IS NULL AND "lastError" IS NULL
  AND "completedAt" IS NULL AND "deadLetterAt" IS NULL;
COMMIT;
