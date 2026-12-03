BEGIN;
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
  v_transactional_webhook_setting text;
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
    -- Reuse the canonical creation trigger and preserve the caller's setting.
    v_transactional_webhook_setting := current_setting('faddebo.transactional_maintenance_create', true);
    PERFORM set_config('faddebo.transactional_maintenance_create', 'on', true);
    v_result := public.create_maintenance_request(b."organizationId",v_property_id,v_unit_id,NULL,'Övrigt',NULL,NULL,
      'Felanmälan från webbplatsen',p_payload->>'description','NORMAL',NULL,NULL,NULL,false,false,false,NULL);
    PERFORM set_config('faddebo.transactional_maintenance_create', coalesce(v_transactional_webhook_setting, ''), true);
    v_request_id := v_result->>'id';
    INSERT INTO public."PublicIntake"(id,"organizationId","brandId","operationId",kind,"requestHash","maintenanceRequestId",name,email,phone,address,city,"apartmentNumber","commonArea","requestedMasterKey","needsLinking")
      VALUES(v_id,b."organizationId",b.id,p_operation_id,p_kind,p_request_hash,v_request_id,v_name,v_email,v_phone,v_address,v_city,CASE WHEN v_common THEN NULL ELSE v_apartment END,v_common,v_key,v_needs_linking);
    PERFORM public.enqueue_outbox_event(b."organizationId",'maintenance.mail.receipt','maintenance_request',v_request_id,v_email,'{}'::jsonb,'maintenance/mail/receipt/'||v_request_id);
    RETURN jsonb_build_object('id',v_id,'requestNumber',v_result->'requestNumber');
  ELSE
    IF v_city NOT IN ('Vadstena','Skänninge','Boxholm','Valfri ort') OR coalesce(p_payload->>'rooms','') NOT IN ('','1','2','3','4','5+') OR coalesce(char_length(p_payload->>'wishes'),0)>2000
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
COMMIT;
