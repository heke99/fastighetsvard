BEGIN;

-- Older hosted databases can have this table without its canonical ID default.
-- The first web publication inserts a row without an explicit ID.
ALTER TABLE public."ListingPublication"
  ALTER COLUMN id SET DEFAULT pg_catalog.gen_random_uuid()::text;

COMMIT;
