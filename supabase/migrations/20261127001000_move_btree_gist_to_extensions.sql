BEGIN;

-- Keep extension functions outside the public PostgREST schema.
ALTER EXTENSION btree_gist SET SCHEMA extensions;

COMMIT;
