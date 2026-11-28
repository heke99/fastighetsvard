BEGIN;

-- The server repositories use explicit, organization-scoped projections. New
-- Supabase instances no longer guarantee the historical default table grants,
-- so BYPASSRLS alone is insufficient: service_role still needs SELECT. Keep
-- these grants explicit instead of enabling blanket defaults for future tables.
-- Browser roles are unchanged. Server writes below match direct repositories
-- and SECURITY INVOKER commands; do not grant ALL or default privileges.
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT ON TABLE
  public."ApiKey", public."Application", public."ApplicationMember",
  public."ApplicationSnapshot", public."ApplicationStatusEvent", public."AuditEvent",
  public."Building", public."Contract", public."ContractParty", public."ContractVersion", public."ContractSignature",
  public."ContractStatusEvent", public."Document", public."EvidenceReport",
  public."ExternalReference", public."Favorite", public."ImportJob",
  public."InboundWebhookEvent", public."Inspection", public."IntegrationConnection",
  public."IntegrationSyncJob", public."Invitation", public."Invoice",
  public."InvoiceLine", public."InvoiceStatusEvent", public."Listing",
  public."ListingMediaDeletion", public."MaintenanceComment", public."MaintenanceRequest",
  public."MaintenanceStatusEvent", public."Message", public."MoveInCase",
  public."MoveOutCase", public."Note", public."Notification", public."Offer",
  public."Organization", public."OutboxEvent", public."Payment", public."PaymentAllocation",
  public."Person", public."PersonRole", public."Property", public."Reservation",
  public."Role", public."RolePermission", public."SavedSearch", public."SigningSession",
  public."Supplier", public."SyncReviewItem", public."Termination", public."Unit",
  public."UnitMedia", public."User", public."UserRole", public."Viewing",
  public."ViewingAttendee", public."WebhookDelivery", public."WebhookSubscription",
  public."WorkOrder"
TO service_role;

-- Single-row server writes and service-only invoker RPCs. Multi-row business
-- transitions remain in their existing atomic commands.
GRANT INSERT ON TABLE public."AuditEvent", public."OutboxEvent", public."UnitMedia",
  public."ContractStatusEvent", public."ApplicationStatusEvent", public."Document"
TO service_role;
GRANT INSERT, UPDATE ON TABLE public."ApiKey", public."ExternalReference",
  public."ImportJob", public."InboundWebhookEvent", public."IntegrationConnection",
  public."IntegrationSyncJob", public."Note", public."WebhookDelivery", public."WebhookSubscription"
TO service_role;
GRANT UPDATE ON TABLE public."Application", public."Contract", public."Offer",
  public."Reservation", public."SigningSession", public."Person", public."SyncReviewItem",
  public."OutboxEvent"
TO service_role;
GRANT UPDATE, DELETE ON TABLE public."Property", public."Unit", public."Listing", public."UnitMedia"
TO service_role;

COMMIT;
