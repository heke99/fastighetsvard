BEGIN;

DO $test$
DECLARE
  missing_defaults text[];
BEGIN
  SELECT array_agg(expected.name ORDER BY expected.name) INTO missing_defaults
  FROM unnest(ARRAY[
    'ApplicationMember', 'ApplicationStatusEvent', 'AuditEvent',
    'ContractParty', 'ContractStatusEvent', 'Document', 'ExternalReference',
    'Favorite', 'Inspection', 'IntegrationSyncJob', 'MaintenanceComment',
    'Message', 'Payment', 'PaymentAllocation', 'PersonRole', 'UserRole',
    'Viewing', 'ViewingAttendee', 'WebhookDelivery'
  ]) AS expected(name)
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = to_regclass(format('public.%I', expected.name))
      AND a.attname = 'id'
      AND a.attnotnull
      AND pg_get_expr(d.adbin, d.adrelid) IN (
        'gen_random_uuid()::text', '(gen_random_uuid())::text'
      )
  );

  IF missing_defaults IS NOT NULL THEN
    RAISE EXCEPTION 'Missing canonical UUID defaults on %', array_to_string(missing_defaults, ', ');
  END IF;
END;
$test$;

ROLLBACK;
