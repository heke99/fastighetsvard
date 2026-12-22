BEGIN;

-- K03. The immutable foreign keys remain Unit.id. Preserve the existing
-- organization/number lookup prefix, but scope uniqueness to one property.
SET LOCAL lock_timeout = '5s';
CREATE UNIQUE INDEX "Unit_organizationId_unitNumber_propertyId_key"
  ON public."Unit" ("organizationId","unitNumber","propertyId");
DROP INDEX public."Unit_organizationId_unitNumber_key";

-- A second property must not acquire the same number between batch review
-- and registration. Reuse the lock taken by batches, groups and retries.
CREATE FUNCTION public.serialize_unit_number_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('tenant-import:' || NEW."organizationId",0));
  ELSIF ROW(OLD."unitNumber",OLD."propertyId",OLD."organizationId") IS DISTINCT FROM
        ROW(NEW."unitNumber",NEW."propertyId",NEW."organizationId") THEN
    -- UPDATE already owns the row lock. Fail for retry instead of waiting
    -- behind a batch which could be waiting for this same row.
    IF NOT pg_try_advisory_xact_lock(hashtextextended('tenant-import:' || OLD."organizationId",0))
      OR NOT pg_try_advisory_xact_lock(hashtextextended('tenant-import:' || NEW."organizationId",0)) THEN
      RAISE EXCEPTION 'unit_import_busy' USING ERRCODE='55P03';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.serialize_unit_number_change() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER serialize_unit_number_change BEFORE INSERT OR UPDATE OF "unitNumber","propertyId","organizationId" ON public."Unit"
  FOR EACH ROW EXECUTE FUNCTION public.serialize_unit_number_change();

-- Keep the existing identity, conflict, terms and authorization checks.
-- Sign the actual property even on rows with an unqualified unique number.
DO $change$
DECLARE
  prior text := pg_get_functiondef('public.tenant_import_row_preview(text,jsonb,jsonb)'::regprocedure);
  ambiguous text := 'Objektsnumret är inte unikt. Ange ett entydigt objektsnummer.';
  fields text := 'INTO v_block,v_status,v_deposit,v_notice';
  lookup text := $s$WHERE id=v_unit_id AND "organizationId"=p_organization_id AND "unitNumber"=p_row->>'unitNumber';$s$;
  decision text := 'jsonb_build_array(v_match,v_unit_id,v_status,v_deposit,v_notice,v_end)';
  summary text := $s$v_message || format(' Uppsägning$s$;
BEGIN
  IF position(ambiguous IN prior)=0 OR position(fields IN prior)=0 OR position(lookup IN prior)=0
     OR position(decision IN prior)=0 OR position(summary IN prior)=0
     OR position('IF p_unit_state IS NULL OR v_property IS NOT NULL' IN prior)=0 THEN
    RAISE EXCEPTION 'unexpected_tenant_import_preview_version';
  END IF;
  prior := replace(prior, ambiguous,
    'Objektsnumret finns på flera fastigheter. Ange fastighets-ID (propertyId) från objektkortet och granska igen.');
  prior := replace(prior, fields, ',"propertyId" '||fields||',v_property');
  prior := replace(prior, lookup, rtrim(lookup,';')||' AND (v_property IS NULL OR "propertyId"=v_property);');
  prior := replace(prior, decision, 'jsonb_build_array(v_match,v_unit_id,v_status,v_deposit,v_notice,v_end,v_property)');
  prior := replace(prior, summary, $s$v_message || format(' Objekt %s · Fastighets-ID %s.',p_row->>'unitNumber',v_property) || format(' Uppsägning$s$);
  EXECUTE prior;
END;
$change$;

CREATE OR REPLACE VIEW public.contract_registration_unit_choices WITH (security_invoker = true) AS
SELECT u.id, u."organizationId", u."unitNumber", u.address, u.city, u.rent, u.deposit, u."noticePeriodMonths", u.status, u."propertyId"
FROM public."Unit" u
WHERE public.tenant_registration_block(u.type, u.status) IS NULL
AND NOT public.registration_conflict(u."organizationId",u.id)
AND NOT EXISTS (
  SELECT 1 FROM public."Contract" c
  WHERE c."organizationId" = u."organizationId" AND c."unitId" = u.id
    AND c.status IN ('ACTIVE','SIGNED','SENT_FOR_SIGNING','PARTIALLY_SIGNED')
    AND (LEAST(c."endDate"::date,c."confirmedTerminationEndsOn") IS NULL OR LEAST(c."endDate"::date,c."confirmedTerminationEndsOn") >= (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date)
);
REVOKE ALL ON public.contract_registration_unit_choices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.contract_registration_unit_choices TO service_role;

COMMIT;
