BEGIN;

-- Keep the existing service-only, versioned editor and its atomic audit. Category
-- changes may only correct a never-published draft with no dependent records.
CREATE OR REPLACE FUNCTION public.edit_listing_record(
  p_organization_id text, p_user_id text, p_record_type text, p_record_id text, p_values jsonb
) RETURNS boolean LANGUAGE plpgsql SET search_path = public, pg_temp
AS $function$
DECLARE
  v_before jsonb;
  v_updated_at timestamp without time zone;
  v_unit_id text;
  v_unit_type text;
BEGIN
  CASE p_record_type
    WHEN 'property' THEN
      SELECT jsonb_build_object('name', "name", 'address', "address", 'city', "city",
          'publiclyListed', "publiclyListed", 'photoUrl', "photoUrl", 'designation', "designation", 'yearBuilt', "yearBuilt")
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
        "yearBuilt" = CASE WHEN p_values ? 'yearBuilt' THEN (p_values->>'yearBuilt')::integer ELSE "yearBuilt" END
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
      SELECT type::text INTO v_unit_type FROM public."Unit" WHERE id=v_unit_id AND "organizationId"=p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      SELECT jsonb_build_object('title',"title",'description',"description",'rent',"rent",'price',"price",'applicationDeadline',"applicationDeadline",'moveInDate',"moveInDate",'contactName',"contactName",'contactEmail',"contactEmail",'contactPhone',"contactPhone",'category',category,'featured',featured,'status',status,'publishedAt',"publishedAt")
      ,"updatedAt" INTO v_before, v_updated_at FROM public."Listing"
      WHERE "id" = p_record_id AND "organizationId" = p_organization_id FOR UPDATE;
      IF NOT FOUND THEN RETURN false; END IF;
      IF p_values ? 'expectedUpdatedAt' AND v_updated_at IS DISTINCT FROM (p_values->>'expectedUpdatedAt')::timestamp THEN
        RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='PT409';
      END IF;
      IF p_values ? 'featured' AND jsonb_typeof(p_values->'featured') IS DISTINCT FROM 'boolean' THEN
        RAISE EXCEPTION 'invalid_listing_featured' USING ERRCODE='22023';
      END IF;
      IF p_values ? 'category' AND p_values->>'category' IS DISTINCT FROM v_before->>'category' THEN
        IF v_before->>'status' <> 'DRAFT' OR v_before->>'publishedAt' IS NOT NULL
          OR EXISTS(SELECT 1 FROM public."Application" WHERE "listingId"=p_record_id)
          OR EXISTS(SELECT 1 FROM public."Viewing" WHERE "listingId"=p_record_id)
          OR EXISTS(SELECT 1 FROM public."Offer" WHERE "listingId"=p_record_id)
          OR EXISTS(SELECT 1 FROM public."Reservation" WHERE "listingId"=p_record_id) THEN
          RAISE EXCEPTION 'listing_category_change_locked' USING ERRCODE='22023';
        END IF;
        IF NOT coalesce((p_values->>'category'='RENTAL' AND v_unit_type IN ('APARTMENT','STUDENT','SHORT_TERM')) OR (p_values->>'category'='COMMERCIAL' AND v_unit_type IN ('COMMERCIAL','OFFICE','RETAIL','WAREHOUSE')),false) THEN
          RAISE EXCEPTION 'listing_category_unit_mismatch' USING ERRCODE='22023';
        END IF;
      END IF;
      IF EXISTS (
        SELECT 1 FROM public."Listing" l JOIN public."Unit" u ON u.id=l."unitId" AND u."organizationId"=l."organizationId"
        WHERE l.id=p_record_id AND l."organizationId"=p_organization_id AND l.status='PUBLISHED'
          AND CASE WHEN l.category='SALE' THEN COALESCE(CASE WHEN p_values ? 'price' THEN (p_values->>'price')::numeric ELSE l.price END,u.price,0)<=0
          ELSE COALESCE(CASE WHEN p_values ? 'rent' THEN (p_values->>'rent')::numeric ELSE l.rent END,u.rent,0)<=0 END
      ) THEN RAISE EXCEPTION 'published_listing_amount_required' USING ERRCODE='23514'; END IF;
      UPDATE public."Listing" SET "title" = p_values->>'title', "description" = p_values->>'description',
        "seoTitle" = p_values->>'title', "seoDescription" = left(p_values->>'description', 160),
        category=CASE WHEN p_values ? 'category' THEN (p_values->>'category')::public."ListingCategory" ELSE category END,
        featured=CASE WHEN p_values ? 'featured' THEN (p_values->>'featured')::boolean ELSE featured END,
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
REVOKE ALL ON FUNCTION public.edit_listing_record(text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.edit_listing_record(text,text,text,text,jsonb) TO service_role;

-- Interest is a nonbinding preference; cities are bounded free text rather than
-- a hard-coded list. Existing brand routing, idempotency and grants remain.
CREATE OR REPLACE FUNCTION public.submit_public_intake(p_brand_slug text, p_operation_id uuid, p_kind text, p_payload jsonb, p_request_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  b public."Brand"%ROWTYPE;
  existing public."PublicIntake"%ROWTYPE;
  v_id text := gen_random_uuid()::text;
  v_result jsonb;
  v_request_id text;
  v_property_id text;
  v_unit_id text;
  v_listing_id text;
  v_candidates text[];
  v_name text := trim(p_payload->>'name');
  v_email text := lower(trim(p_payload->>'email'));
  v_phone text := trim(p_payload->>'phone');
  v_city text := trim(p_payload->>'city');
  v_address text := trim(p_payload->>'address');
  v_apartment text := nullif(trim(p_payload->>'apartmentNumber'),'');
  v_common boolean := coalesce(p_payload->>'commonArea','false')='true';
  v_key boolean;
  v_needs_linking boolean := false;
BEGIN
  PERFORM public.assert_service_role();
  IF p_kind NOT IN ('maintenance','interest') OR p_operation_id IS NULL OR p_request_hash IS NULL
    OR p_request_hash !~ '^[a-f0-9]{64}$' OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR coalesce(char_length(v_name),0) NOT BETWEEN 2 AND 150
    OR coalesce(char_length(v_email),0) NOT BETWEEN 3 AND 254 OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    OR coalesce(char_length(v_phone),0) NOT BETWEEN 5 AND 40 OR v_phone !~ '^[+0-9() .-]+$'
    OR coalesce(char_length(v_city),0) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid_public_intake' USING ERRCODE='22023'; END IF;
  SELECT * INTO STRICT b FROM public."Brand" WHERE slug=p_brand_slug AND status='ACTIVE';
  PERFORM pg_advisory_xact_lock(hashtextextended(b.id || ':' || p_operation_id::text,0));
  SELECT * INTO existing FROM public."PublicIntake" WHERE "brandId"=b.id AND "operationId"=p_operation_id;
  IF FOUND THEN
    IF existing."requestHash"<>p_request_hash OR existing.kind<>p_kind THEN RAISE EXCEPTION 'public_intake_conflict' USING ERRCODE='PT409'; END IF;
    IF existing.kind='maintenance' THEN
      SELECT jsonb_build_object('id',existing.id,'requestNumber',r."requestNumber") INTO v_result FROM public."MaintenanceRequest" r WHERE r.id=existing."maintenanceRequestId";
    ELSE v_result := jsonb_build_object('id',existing.id); END IF;
    RETURN v_result;
  END IF;
  IF p_kind='maintenance' THEN
    IF coalesce(char_length(v_address),0) NOT BETWEEN 2 AND 200 OR coalesce(char_length(p_payload->>'description'),0) NOT BETWEEN 10 AND 4000
      OR (NOT v_common AND coalesce(char_length(v_apartment),0) NOT BETWEEN 1 AND 40)
      OR coalesce(p_payload->>'masterKey','') NOT IN ('yes','no') THEN RAISE EXCEPTION 'invalid_maintenance_intake' USING ERRCODE='22023'; END IF;
    v_key := p_payload->>'masterKey'='yes';
    -- Match exact normalized address and city; never guess from a partial match.
    SELECT array_agg(DISTINCT p.id) INTO v_candidates FROM public."Property" p
      WHERE p."organizationId"=b."organizationId" AND p."brandId"=b.id AND p.status IN ('ACTIVE','UNDER_RENOVATION')
        AND (lower(trim(p.address))=lower(v_address) AND lower(trim(p.city))=lower(v_city)
          OR EXISTS (SELECT 1 FROM public."Unit" u WHERE u."propertyId"=p.id AND u."organizationId"=b."organizationId"
            AND u.status<>'ARCHIVED' AND lower(trim(u.address))=lower(v_address) AND lower(trim(u.city))=lower(v_city)));
    IF cardinality(v_candidates)=1 THEN v_property_id := v_candidates[1]; END IF;
    IF NOT v_common AND v_property_id IS NOT NULL THEN
      SELECT array_agg(DISTINCT u.id) INTO v_candidates FROM public."Unit" u WHERE u."organizationId"=b."organizationId" AND u."propertyId"=v_property_id
        AND u.status<>'ARCHIVED' AND lower(trim(u.address))=lower(v_address) AND lower(trim(u.city))=lower(v_city)
        AND (lower(trim(u."apartmentNumber"))=lower(v_apartment) OR lower(trim(u."unitNumber"))=lower(v_apartment))
        AND u.type IN ('APARTMENT','STUDENT','SHORT_TERM','COMMERCIAL','OFFICE','RETAIL','WAREHOUSE');
      IF cardinality(v_candidates)=1 THEN v_unit_id := v_candidates[1]; END IF;
    END IF;
    v_needs_linking := v_property_id IS NULL OR (NOT v_common AND v_unit_id IS NULL);
    -- Existing counter, status history, audit and internal mail trigger are retained.
    v_result := public.create_maintenance_request(b."organizationId",v_property_id,v_unit_id,NULL,'Övrigt',NULL,NULL,
      'Felanmälan från webbplatsen',p_payload->>'description','NORMAL',NULL,NULL,NULL,false,false,false,NULL);
    v_request_id := v_result->>'id';
    INSERT INTO public."PublicIntake"(id,"organizationId","brandId","operationId",kind,"requestHash","maintenanceRequestId",name,email,phone,address,city,"apartmentNumber","commonArea","requestedMasterKey","needsLinking")
      VALUES(v_id,b."organizationId",b.id,p_operation_id,p_kind,p_request_hash,v_request_id,v_name,v_email,v_phone,v_address,v_city,CASE WHEN v_common THEN NULL ELSE v_apartment END,v_common,v_key,v_needs_linking);
    PERFORM public.enqueue_outbox_event(b."organizationId",'maintenance.mail.receipt','maintenance_request',v_request_id,v_email,'{}'::jsonb,'maintenance/mail/receipt/'||v_request_id);
    RETURN jsonb_build_object('id',v_id,'requestNumber',v_result->'requestNumber');
  ELSE
    IF coalesce(p_payload->>'rooms','') NOT IN ('','1','2','3','4','5+') OR coalesce(char_length(p_payload->>'wishes'),0)>2000
      OR coalesce(char_length(p_payload->>'moveIn'),0)>40 THEN RAISE EXCEPTION 'invalid_interest_intake' USING ERRCODE='22023'; END IF;
    IF nullif(p_payload->>'listingSlug','') IS NOT NULL THEN
      SELECT id INTO v_listing_id FROM public.published_listing_catalog WHERE "brandSlug"=b.slug AND slug=p_payload->>'listingSlug' AND category='RENTAL';
      IF v_listing_id IS NULL THEN RAISE EXCEPTION 'invalid_interest_listing' USING ERRCODE='22023'; END IF;
    END IF;
    INSERT INTO public."PublicIntake"(id,"organizationId","brandId","operationId",kind,"requestHash","listingId",name,email,phone,city,rooms,"maxRent","moveIn","householdSize",wishes)
      VALUES(v_id,b."organizationId",b.id,p_operation_id,p_kind,p_request_hash,v_listing_id,v_name,v_email,v_phone,v_city,nullif(p_payload->>'rooms',''),nullif(p_payload->>'maxRent','')::integer,nullif(p_payload->>'moveIn',''),nullif(p_payload->>'householdSize','')::integer,nullif(p_payload->>'wishes',''));
    PERFORM public.enqueue_outbox_event(b."organizationId",'interest.mail.internal','public_intake',v_id,NULL,'{}'::jsonb,'interest/mail/internal/'||v_id);
    PERFORM public.enqueue_outbox_event(b."organizationId",'interest.mail.receipt','public_intake',v_id,v_email,'{}'::jsonb,'interest/mail/receipt/'||v_id);
    RETURN jsonb_build_object('id',v_id);
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.submit_public_intake(text,uuid,text,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_public_intake(text,uuid,text,jsonb,text) TO service_role;
-- Guest attachment reservations are hidden until verified bytes have been stored.
ALTER TABLE public."Document" ADD COLUMN "guestUploadPending" boolean NOT NULL DEFAULT false;
ALTER TABLE public."Document" ADD COLUMN "guestUploadCleanupClaimedAt" timestamptz;
ALTER TABLE public."Document" ADD CONSTRAINT document_guest_pending_scope CHECK (
  NOT "guestUploadPending" OR ("archivedAt" IS NOT NULL AND "personId" IS NULL AND "maintenanceRequestId" IS NOT NULL AND "storageBucket"='maintenance-files')
);
CREATE INDEX document_guest_pending_cleanup ON public."Document"("createdAt",id) WHERE "guestUploadPending";
COMMIT;
