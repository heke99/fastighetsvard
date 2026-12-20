BEGIN;
-- Apply the same rule to the admin editor, imports and direct writes.
-- Existing rows remain searchable through the literal, whitespace-tolerant filter.
CREATE FUNCTION public.normalize_unit_location() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  NEW.city := regexp_replace(NEW.city, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  NEW.address := regexp_replace(NEW.address, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  IF nullif(NEW.city, '') IS NULL OR nullif(NEW.address, '') IS NULL THEN
    RAISE EXCEPTION 'missing_unit_location' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.normalize_unit_location() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.normalize_unit_location() TO service_role;
CREATE TRIGGER normalize_unit_location BEFORE INSERT OR UPDATE OF city,address ON public."Unit"
FOR EACH ROW EXECUTE FUNCTION public.normalize_unit_location();
COMMIT;
