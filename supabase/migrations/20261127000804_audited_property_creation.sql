BEGIN;

CREATE FUNCTION public.create_audited_admin_catalog_record(
  p_organization_id text, p_actor_user_id text, p_entity text, p_values jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  relation_name text;
  allowed_columns text[];
  columns text;
  values_to_insert jsonb;
  created_record jsonb;
  audit_values jsonb;
BEGIN
  PERFORM public.assert_service_role();
  IF NOT EXISTS (
    SELECT 1 FROM public."User" WHERE id = p_actor_user_id
      AND "organizationId" = p_organization_id AND "isActive"
  ) THEN RAISE EXCEPTION 'catalog_actor_inactive' USING ERRCODE = '42501'; END IF;

  CASE p_entity
    WHEN 'property' THEN
      relation_name := 'Property';
      allowed_columns := ARRAY['name','designation','address','postalCode','city','municipality',
        'yearBuilt','energyClass','emergencyPhone','publiclyListed'];
    WHEN 'unit' THEN
      relation_name := 'Unit';
      allowed_columns := ARRAY['propertyId','unitNumber','apartmentNumber','type','status','address','postalCode',
        'city','area','floorLevel','rooms','livingArea','rent','price','deposit','noticePeriodMonths',
        'description','hasElevator','hasBalcony','hasPatio','hasStorage','hasParking','furnished','accessible','petsAllowed'];
      IF NOT EXISTS (SELECT 1 FROM public."Property" WHERE id = p_values->>'propertyId'
        AND "organizationId" = p_organization_id) THEN RAISE EXCEPTION 'catalog_property_not_found'; END IF;
    WHEN 'listing' THEN
      relation_name := 'Listing';
      allowed_columns := ARRAY['unitId','slug','title','description','category','rent','price','moveInDate',
        'applicationDeadline','contactName','contactEmail','contactPhone','featured','seoTitle','seoDescription'];
      IF NOT EXISTS (SELECT 1 FROM public."Unit" WHERE id = p_values->>'unitId'
        AND "organizationId" = p_organization_id) THEN RAISE EXCEPTION 'catalog_unit_not_found'; END IF;
    ELSE RAISE EXCEPTION 'invalid_catalog_entity' USING ERRCODE = '22023';
  END CASE;

  IF jsonb_typeof(p_values) IS DISTINCT FROM 'object' OR EXISTS (
    SELECT 1 FROM jsonb_object_keys(p_values) AS key WHERE NOT key = ANY(allowed_columns)
  ) THEN RAISE EXCEPTION 'invalid_catalog_fields' USING ERRCODE = '22023'; END IF;

  values_to_insert := p_values || jsonb_build_object('organizationId', p_organization_id);
  SELECT string_agg(quote_ident(key), ', ' ORDER BY key) INTO columns
  FROM jsonb_object_keys(values_to_insert) AS key;
  EXECUTE format(
    'INSERT INTO public.%1$I AS inserted (%2$s) SELECT %2$s FROM jsonb_populate_record(NULL::public.%1$I, $1) RETURNING to_jsonb(inserted)',
    relation_name, columns
  ) INTO STRICT created_record USING values_to_insert;

  audit_values := CASE p_entity
    WHEN 'property' THEN jsonb_build_object('name', created_record->'name', 'city', created_record->'city')
    WHEN 'unit' THEN jsonb_build_object('unitNumber', created_record->'unitNumber')
    ELSE jsonb_build_object('title', created_record->'title', 'slug', created_record->'slug')
  END;
  INSERT INTO public."AuditEvent" ("organizationId", "userId", "actorType", "actorId", action,
    "entityType", "entityId", "after")
  VALUES (p_organization_id, p_actor_user_id, 'user', p_actor_user_id, 'create',
    p_entity, created_record->>'id', audit_values);
  RETURN created_record;
END
$function$;

REVOKE ALL ON FUNCTION public.create_audited_admin_catalog_record(text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_audited_admin_catalog_record(text,text,text,jsonb) TO service_role;
COMMIT;
