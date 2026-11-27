BEGIN;

CREATE FUNCTION public.edit_listing_record(
  p_organization_id text, p_user_id text, p_record_type text, p_record_id text, p_values jsonb
) RETURNS boolean LANGUAGE plpgsql SET search_path = public, pg_temp
AS $function$
DECLARE
  v_before jsonb;
BEGIN
  CASE p_record_type
    WHEN 'property' THEN
      SELECT jsonb_build_object('name', "name", 'address', "address", 'city', "city",
          'publiclyListed', "publiclyListed", 'photoUrl', "photoUrl", 'designation', "designation", 'yearBuilt', "yearBuilt")
      INTO v_before FROM public."Property"
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      UPDATE public."Property" SET
        "name" = p_values->>'name', "address" = p_values->>'address', "city" = p_values->>'city',
        "publiclyListed" = (p_values->>'publiclyListed')::boolean, "photoUrl" = p_values->>'photoUrl',
        "designation" = CASE WHEN p_values ? 'designation' THEN p_values->>'designation' ELSE "designation" END,
        "yearBuilt" = CASE WHEN p_values ? 'yearBuilt' THEN (p_values->>'yearBuilt')::integer ELSE "yearBuilt" END
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id;
    WHEN 'unit' THEN
      SELECT jsonb_build_object('address', "address", 'city', "city", 'rent', "rent", 'price', "price")
      INTO v_before FROM public."Unit"
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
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
      SELECT jsonb_build_object('title', "title", 'description', "description")
      INTO v_before FROM public."Listing"
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      UPDATE public."Listing" SET "title" = p_values->>'title', "description" = p_values->>'description',
        "seoTitle" = p_values->>'title', "seoDescription" = left(p_values->>'description', 160)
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
REVOKE ALL ON FUNCTION public.edit_listing_record(text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.edit_listing_record(text,text,text,text,jsonb) TO service_role;

COMMIT;
