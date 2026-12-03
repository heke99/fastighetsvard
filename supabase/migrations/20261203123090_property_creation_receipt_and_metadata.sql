BEGIN;

-- Keep the existing audited create command for older app instances and for the
-- other catalog entities. The property and its new receipt commit together.
CREATE FUNCTION public.create_admin_property_once(
  p_organization_id text, p_actor_user_id text, p_operation_id text, p_values jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_claim record;
  v_receipt jsonb;
BEGIN
  PERFORM public.assert_service_role();
  IF p_operation_id IS NULL OR p_operation_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    OR jsonb_typeof(p_values) IS DISTINCT FROM 'object'
    OR COALESCE(p_values->>'name', '') !~ '[^[:space:]]'
    OR COALESCE(p_values->>'address', '') !~ '[^[:space:]]'
    OR COALESCE(p_values->>'city', '') !~ '[^[:space:]]'
  THEN RAISE EXCEPTION 'invalid_property_creation' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public."User" WHERE id=p_actor_user_id
    AND "organizationId"=p_organization_id AND "isActive") THEN
    RAISE EXCEPTION 'catalog_actor_inactive' USING ERRCODE='42501';
  END IF;

  SELECT * INTO v_claim FROM public.claim_idempotent_operation(
    p_organization_id, 'user', p_actor_user_id, 'admin_property_create', p_operation_id,
    encode(digest(convert_to(p_values::text, 'UTF8'), 'sha256'), 'hex'), 120);
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;

  v_receipt := jsonb_build_object('id', public.create_audited_admin_catalog_record(
    p_organization_id, p_actor_user_id, 'property', p_values)->>'id');
  PERFORM public.complete_idempotent_operation(v_claim."recordId", 201, v_receipt);
  RETURN v_receipt;
END;
$function$;
REVOKE ALL ON FUNCTION public.create_admin_property_once(text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_admin_property_once(text,text,text,jsonb) TO service_role;

-- Optional property fields omitted by an older editor retain their values.
CREATE OR REPLACE FUNCTION public.edit_listing_record(
  p_organization_id text, p_user_id text, p_record_type text, p_record_id text, p_values jsonb
) RETURNS boolean LANGUAGE plpgsql SET search_path = public, pg_temp
AS $function$
DECLARE
  v_before jsonb;
  v_updated_at timestamp without time zone;
  v_unit_id text;
BEGIN
  CASE p_record_type
    WHEN 'property' THEN
      SELECT jsonb_build_object('name', "name", 'address', "address", 'city', "city",
          'publiclyListed', "publiclyListed", 'photoUrl', "photoUrl", 'designation', "designation", 'yearBuilt', "yearBuilt",
          'postalCode', "postalCode", 'municipality', municipality, 'energyClass', "energyClass", 'emergencyPhone', "emergencyPhone")
      ,"updatedAt" INTO v_before, v_updated_at FROM public."Property"
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      IF p_values ? 'expectedUpdatedAt' AND v_updated_at IS DISTINCT FROM (p_values->>'expectedUpdatedAt')::timestamp THEN
        RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='PT409';
      END IF;
      UPDATE public."Property" SET
        "name" = p_values->>'name', "address" = p_values->>'address', "city" = p_values->>'city',
        "publiclyListed" = (p_values->>'publiclyListed')::boolean, "photoUrl" = p_values->>'photoUrl',
        "designation" = CASE WHEN p_values ? 'designation' THEN p_values->>'designation' ELSE "designation" END,
        "yearBuilt" = CASE WHEN p_values ? 'yearBuilt' THEN (p_values->>'yearBuilt')::integer ELSE "yearBuilt" END,
        "postalCode" = CASE WHEN p_values ? 'postalCode' THEN p_values->>'postalCode' ELSE "postalCode" END,
        municipality = CASE WHEN p_values ? 'municipality' THEN p_values->>'municipality' ELSE municipality END,
        "energyClass" = CASE WHEN p_values ? 'energyClass' THEN p_values->>'energyClass' ELSE "energyClass" END,
        "emergencyPhone" = CASE WHEN p_values ? 'emergencyPhone' THEN p_values->>'emergencyPhone' ELSE "emergencyPhone" END
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id;
    WHEN 'unit' THEN
      SELECT jsonb_build_object('address', "address", 'city', "city", 'rent', "rent", 'price', "price")
      ,"updatedAt" INTO v_before, v_updated_at FROM public."Unit"
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      IF p_values ? 'expectedUpdatedAt' AND v_updated_at IS DISTINCT FROM (p_values->>'expectedUpdatedAt')::timestamp THEN
        RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='PT409';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public."Listing"
        WHERE "organizationId" = p_organization_id AND "unitId" = p_record_id AND "status" = 'PUBLISHED'
          AND CASE WHEN "category" = 'SALE'
            THEN COALESCE("price", (p_values->>'price')::numeric, 0) <= 0
            ELSE COALESCE("rent", (p_values->>'rent')::numeric, 0) <= 0 END
      ) THEN
        RAISE EXCEPTION 'published_listing_amount_required' USING ERRCODE = '23514';
      END IF;
      UPDATE public."Unit" SET "address" = p_values->>'address', "city" = p_values->>'city',
        "rent" = (p_values->>'rent')::numeric, "price" = (p_values->>'price')::numeric
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id;
    WHEN 'listing' THEN
      SELECT "unitId" INTO v_unit_id FROM public."Listing" WHERE id=p_record_id AND "organizationId"=p_organization_id;
      IF NOT FOUND THEN RETURN false; END IF;
      PERFORM 1 FROM public."Unit" WHERE id=v_unit_id AND "organizationId"=p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      SELECT jsonb_build_object('title',"title",'description',"description",'rent',"rent",'price',"price",'applicationDeadline',"applicationDeadline",'moveInDate',"moveInDate",'contactName',"contactName",'contactEmail',"contactEmail",'contactPhone',"contactPhone")
      ,"updatedAt" INTO v_before, v_updated_at FROM public."Listing"
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      IF p_values ? 'expectedUpdatedAt' AND v_updated_at IS DISTINCT FROM (p_values->>'expectedUpdatedAt')::timestamp THEN
        RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='PT409';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public."Listing" l JOIN public."Unit" u ON u.id=l."unitId" AND u."organizationId"=l."organizationId"
        WHERE l.id=p_record_id AND l."organizationId"=p_organization_id AND l.status='PUBLISHED'
          AND CASE WHEN l.category='SALE' THEN COALESCE(CASE WHEN p_values ? 'price' THEN (p_values->>'price')::numeric ELSE l.price END,u.price,0)<=0
          ELSE COALESCE(CASE WHEN p_values ? 'rent' THEN (p_values->>'rent')::numeric ELSE l.rent END,u.rent,0)<=0 END
      ) THEN RAISE EXCEPTION 'published_listing_amount_required' USING ERRCODE='23514'; END IF;
      UPDATE public."Listing" SET "title" = p_values->>'title', "description" = p_values->>'description',
        "seoTitle" = p_values->>'title', "seoDescription" = left(p_values->>'description', 160),
        "rent"=CASE WHEN p_values ? 'rent' THEN (p_values->>'rent')::numeric ELSE "rent" END,
        "price"=CASE WHEN p_values ? 'price' THEN (p_values->>'price')::numeric ELSE "price" END,
        "applicationDeadline"=CASE WHEN p_values ? 'applicationDeadline' THEN (p_values->>'applicationDeadline')::timestamp ELSE "applicationDeadline" END,
        "moveInDate"=CASE WHEN p_values ? 'moveInDate' THEN (p_values->>'moveInDate')::timestamp ELSE "moveInDate" END,
        "contactName"=CASE WHEN p_values ? 'contactName' THEN p_values->>'contactName' ELSE "contactName" END,
        "contactEmail"=CASE WHEN p_values ? 'contactEmail' THEN p_values->>'contactEmail' ELSE "contactEmail" END,
        "contactPhone"=CASE WHEN p_values ? 'contactPhone' THEN p_values->>'contactPhone' ELSE "contactPhone" END
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id;
    ELSE
      RAISE EXCEPTION 'invalid_record_type' USING ERRCODE = '22023';
  END CASE;

  INSERT INTO public."AuditEvent" (
    "organizationId", "userId", "actorType", "actorId", "action", "entityType", "entityId", "before", "after"
  ) VALUES (
    p_organization_id, p_user_id, 'user', p_user_id, 'update', p_record_type, p_record_id, v_before, p_values
  );
  RETURN true;
END;
$function$;

COMMIT;
