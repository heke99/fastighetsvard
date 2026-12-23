BEGIN;

-- Reuse the authoritative party, organization, signature, version and deadline
-- checks. Only the status crosses the network. Missing and inaccessible sources
-- both produce no row, just as a single source lookup returns null.
CREATE FUNCTION public.current_contract_signing_statuses(p_contract_ids text[])
RETURNS TABLE ("contractId" text, "canSign" boolean)
LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF cardinality(p_contract_ids) > 100 THEN
    RAISE EXCEPTION 'too_many_contracts' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    WITH sources AS MATERIALIZED (
      SELECT ids.id, public.current_contract_signing_source(ids.id) AS source
      FROM (SELECT DISTINCT unnest(p_contract_ids) AS id) ids
    )
    SELECT s.id, (s.source->>'canSign')::boolean IS TRUE
    FROM sources s WHERE s.source IS NOT NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.current_contract_signing_statuses(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_contract_signing_statuses(text[]) TO authenticated;

COMMIT;
