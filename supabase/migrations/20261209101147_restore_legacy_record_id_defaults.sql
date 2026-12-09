BEGIN;

SET LOCAL lock_timeout = '4s';

-- These tables were already present on a hosted installation when the canonical
-- schema was applied. CREATE TABLE IF NOT EXISTS did not restore their defaults.
-- Restore only missing UUID defaults. Existing rows and defaults are preserved.
DO $migration$
DECLARE
  target_table text;
  existing_default boolean;
BEGIN
  FOREACH target_table IN ARRAY ARRAY[
    'ApiKey', 'Application', 'ApplicationMember', 'ApplicationStatusEvent',
    'AuditEvent', 'Building', 'Contract', 'ContractParty',
    'ContractStatusEvent', 'ContractVersion', 'Document', 'Entrance',
    'ExternalReference', 'Favorite', 'Floor', 'IdempotencyRecord',
    'ImportJob', 'InboundWebhookEvent', 'Inspection', 'IntegrationConnection',
    'IntegrationSyncJob', 'Invitation', 'Invoice', 'InvoiceLine',
    'InvoiceStatusEvent', 'Listing', 'MaintenanceComment', 'MaintenanceRequest',
    'MasterDataConfig', 'Message', 'Offer', 'Organization',
    'Payment', 'PaymentAllocation', 'Person', 'PersonRole',
    'Property', 'Role', 'RolePermission', 'SavedSearch',
    'Supplier', 'SyncReviewItem', 'Termination', 'Unit',
    'UnitMedia', 'User', 'UserRole', 'Viewing',
    'ViewingAttendee', 'WebhookDelivery', 'WebhookSubscription', 'WorkOrder'
  ] LOOP
    SELECT a.atthasdef INTO STRICT existing_default
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = target_table
      AND c.relkind IN ('r', 'p')
      AND a.attname = 'id'
      AND a.atttypid = 'pg_catalog.text'::regtype
      AND a.attnotnull
      AND a.attnum > 0
      AND NOT a.attisdropped;

    IF NOT existing_default THEN
      EXECUTE format(
        'ALTER TABLE public.%I ALTER COLUMN id SET DEFAULT pg_catalog.gen_random_uuid()::text',
        target_table
      );
    END IF;
  END LOOP;
END;
$migration$;

COMMIT;
