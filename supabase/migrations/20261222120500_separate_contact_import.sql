BEGIN;
-- K01, K08. Do not require contract-import power to register contacts.
-- No grants to existing general importers or to an imports wildcard.
DO $change$
DECLARE
  definition text := pg_get_functiondef('public.import_contacts_only(text,text,jsonb,text)'::regprocedure);
  previous text := $old$HAVING bool_or(rp.permission IN ('*','imports:*','imports:create'))
       AND bool_or(rp.permission IN ('*','imports:contacts'))$old$;
BEGIN
  IF position(previous IN definition)=0 THEN RAISE EXCEPTION 'unexpected_contact_import_definition'; END IF;
  EXECUTE replace(definition,previous,$new$HAVING bool_or(rp.permission IN ('*','imports:contacts'))$new$);
END;
$change$;
COMMIT;
