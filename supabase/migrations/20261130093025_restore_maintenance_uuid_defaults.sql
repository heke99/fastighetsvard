BEGIN;
-- Restore defaults declared in 20260720000500_tables_maintenance_platform.sql.
-- Existing identifiers, counters and historical data remain unchanged.
ALTER TABLE public."Counter" ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
ALTER TABLE public."MaintenanceStatusEvent" ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
ALTER TABLE public."Notification" ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
COMMIT;
