BEGIN;

-- Saving criteria does not enable notifications.
ALTER TABLE public."SavedSearch" ALTER COLUMN "emailAlerts" SET DEFAULT false;

COMMIT;
