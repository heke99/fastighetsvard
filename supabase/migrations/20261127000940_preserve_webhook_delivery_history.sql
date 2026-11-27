BEGIN;

-- Retiring a subscription preserves its delivery history. A direct deletion
-- cannot implicitly discard that history.
ALTER TABLE public."WebhookDelivery"
  DROP CONSTRAINT "WebhookDelivery_subscriptionId_fkey",
  ADD CONSTRAINT "WebhookDelivery_subscriptionId_fkey"
    FOREIGN KEY ("subscriptionId") REFERENCES public."WebhookSubscription"(id)
    ON DELETE NO ACTION ON UPDATE CASCADE;

COMMIT;
