BEGIN;

CREATE FUNCTION public.contract_type_for_unit(p_unit_type public."UnitType")
RETURNS public."ContractType"
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog
AS $function$
BEGIN
  CASE p_unit_type
    WHEN 'APARTMENT', 'STUDENT' THEN RETURN 'RESIDENTIAL';
    WHEN 'COMMERCIAL', 'OFFICE', 'RETAIL', 'WAREHOUSE' THEN RETURN 'COMMERCIAL';
    WHEN 'PARKING' THEN RETURN 'PARKING';
    WHEN 'GARAGE' THEN RETURN 'GARAGE';
    WHEN 'STORAGE' THEN RETURN 'STORAGE';
    WHEN 'SHORT_TERM' THEN RETURN 'SHORT_TERM';
    ELSE RAISE EXCEPTION 'unit_type_not_rentable' USING ERRCODE = '22023';
  END CASE;
END;
$function$;

REVOKE ALL ON FUNCTION public.contract_type_for_unit(public."UnitType") FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.contract_type_for_unit(public."UnitType") TO service_role;

COMMIT;
