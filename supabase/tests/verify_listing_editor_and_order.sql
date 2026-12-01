-- Versioned editing and complete media ordering keep canonical writes atomic.
BEGIN;

-- Test-only privileged inspection keeps production service table ACLs intact.
CREATE FUNCTION pg_temp.inspect_media_cleanup(p_key text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp
AS $inspect$ SELECT to_jsonb(pending) FROM public."ListingMediaDeletion" pending WHERE pending."storageKey"=p_key $inspect$;
REVOKE ALL ON FUNCTION pg_temp.inspect_media_cleanup(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.inspect_media_cleanup(text) TO service_role;
DO $inspection_schema$
BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO service_role', (SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END;
$inspection_schema$;

DO $fixture$
DECLARE
  prefix text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
BEGIN
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (prefix,'UX fixture','UX Fixture AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(prefix,'UX fixture',prefix,'UX Fixture AB',true);
  INSERT INTO auth.users(id,email) VALUES(actor_auth,prefix||'@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId",email,"isActive") VALUES(prefix||'-actor',actor_auth,prefix,prefix||'@example.invalid',true);
  INSERT INTO public."Property"(id,"organizationId",name,address,city,"updatedAt") VALUES(prefix||'-property',prefix,'Before','Testgatan 1','Teststad','2020-01-01');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES(prefix||'-unit',prefix,prefix||'-property','001','APARTMENT','Testgatan 1','Teststad');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city,rent)
    VALUES(prefix||'-commercial',prefix,prefix||'-property','002','OFFICE','Testgatan 2','Teststad',8000);
  INSERT INTO public."Listing"(id,"organizationId","unitId",title,slug,description,category,status,"updatedAt") VALUES
    (prefix||'-listing',prefix,prefix||'-commercial','Testlokal',prefix||'-listing','En lokal för verksamhet.','RENTAL','DRAFT','2020-01-01');
  INSERT INTO public."UnitMedia"(id,"unitId",kind,url,"sortOrder") VALUES
    (prefix||'-image1',prefix||'-unit','IMAGE','/api/media/annons/'||prefix||'-image1',0),
    (prefix||'-plan',prefix||'-unit','FLOORPLAN','/api/media/annons/'||prefix||'-plan',1),
    (prefix||'-image2',prefix||'-unit','IMAGE','/api/media/annons/'||prefix||'-image2',2);
  INSERT INTO public."Property"(id,"organizationId",name,address,city,"photoUrl")
    VALUES(prefix||'-empty',prefix,'Empty fixture','Testgatan 3','Teststad',
      '/api/media/fastighet/'||prefix||'-empty/33333333-3333-3333-3333-333333333333');
  PERFORM set_config('ux.fixture',prefix,true);
END;
$fixture$;
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
DO $test$
DECLARE
  prefix text := current_setting('ux.fixture');
  result jsonb;
  observed timestamp;
  original_ids text[] := ARRAY[prefix||'-image1',prefix||'-plan',prefix||'-image2'];
  ordered_ids text[] := ARRAY[prefix||'-image2',prefix||'-image1',prefix||'-plan'];
  actual_ids text[];
BEGIN
  result := public.edit_listing_record_versioned(prefix,prefix||'-actor','property',prefix||'-property',
    jsonb_build_object('name','After','address','Testgatan 2','city','Teststad','publiclyListed',false,'expectedUpdatedAt','2020-01-01T00:00:00'));
  SELECT "updatedAt" INTO observed FROM public."Property" WHERE id=prefix||'-property';
  IF (result->>'updatedAt')::timestamp IS DISTINCT FROM observed OR observed='2020-01-01'::timestamp THEN
    RAISE EXCEPTION 'versioned_edit_did_not_return_atomic_version';
  END IF;
  BEGIN
    PERFORM public.edit_listing_record_versioned(prefix,prefix||'-actor','property',prefix||'-property',
      jsonb_build_object('name','Stale overwrite','address','Testgatan 2','city','Teststad','publiclyListed',false,'expectedUpdatedAt','2020-01-01T00:00:00'));
    RAISE EXCEPTION 'stale_version_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  IF (SELECT name FROM public."Property" WHERE id=prefix||'-property') <> 'After' THEN RAISE EXCEPTION 'stale_edit_changed_record'; END IF;
  BEGIN
    PERFORM public.edit_listing_record_versioned(prefix||'-other',prefix||'-actor','property',prefix||'-property','{"expectedUpdatedAt":"2020-01-01T00:00:00"}');
    RAISE EXCEPTION 'cross_org_actor_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.edit_listing_record_versioned(prefix,prefix||'-actor','property',prefix||'-property','{}');
    RAISE EXCEPTION 'missing_version_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  result := public.edit_listing_record_versioned(prefix,prefix||'-actor','listing',prefix||'-listing',
    jsonb_build_object('expectedUpdatedAt','2020-01-01T00:00:00','title','Testlokal','description','En lokal för verksamhet.','category','COMMERCIAL','featured',true));
  IF NOT EXISTS(SELECT 1 FROM public."Listing" WHERE id=prefix||'-listing' AND category='COMMERCIAL' AND featured) THEN RAISE EXCEPTION 'listing_metadata_not_saved'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public."AuditEvent" WHERE "entityId"=prefix||'-listing' AND "before"->>'category'='RENTAL' AND "after"->>'category'='COMMERCIAL') THEN RAISE EXCEPTION 'listing_metadata_audit_missing'; END IF;
  BEGIN
    PERFORM public.edit_listing_record_versioned(prefix,prefix||'-actor','listing',prefix||'-listing',
      jsonb_build_object('expectedUpdatedAt',result->>'updatedAt','title','Testlokal','description','En lokal för verksamhet.','category','RENTAL'));
    RAISE EXCEPTION 'incompatible_category_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  UPDATE public."Listing" SET status='PUBLISHED',"publishedAt"=now(),rent=8000 WHERE id=prefix||'-listing';
  SELECT "updatedAt" INTO observed FROM public."Listing" WHERE id=prefix||'-listing';
  BEGIN
    PERFORM public.edit_listing_record_versioned(prefix,prefix||'-actor','listing',prefix||'-listing',
      jsonb_build_object('expectedUpdatedAt',observed,'title','Testlokal','description','En lokal för verksamhet.','category','RENTAL'));
    RAISE EXCEPTION 'published_category_change_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  PERFORM public.edit_listing_record_versioned(prefix,prefix||'-actor','listing',prefix||'-listing',
    jsonb_build_object('expectedUpdatedAt',observed,'title','Testlokal','description','En lokal för verksamhet.','featured',false));
  IF NOT EXISTS(SELECT 1 FROM public."Listing" WHERE id=prefix||'-listing' AND category='COMMERCIAL' AND NOT featured) THEN RAISE EXCEPTION 'published_featured_not_updated'; END IF;
  SELECT "updatedAt" INTO observed FROM public."Property" WHERE id=prefix||'-property';
  IF NOT public.reorder_listing_media(prefix,prefix||'-actor',prefix||'-unit',original_ids,ordered_ids) THEN RAISE EXCEPTION 'order_not_saved'; END IF;
  SELECT array_agg(id ORDER BY "sortOrder","createdAt",id) INTO actual_ids FROM public."UnitMedia" WHERE "unitId"=prefix||'-unit';
  IF actual_ids IS DISTINCT FROM ordered_ids THEN RAISE EXCEPTION 'wrong_saved_order'; END IF;
  BEGIN
    PERFORM public.reorder_listing_media(prefix,prefix||'-actor',prefix||'-unit',original_ids,original_ids);
    RAISE EXCEPTION 'stale_order_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  BEGIN
    PERFORM public.reorder_listing_media(prefix,prefix||'-actor',prefix||'-unit',ordered_ids,ARRAY[prefix||'-image2',prefix||'-image2',prefix||'-plan']);
    RAISE EXCEPTION 'duplicate_order_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM public.reorder_listing_media(prefix,prefix||'-actor',prefix||'-unit',ordered_ids,ARRAY[prefix||'-image2',prefix||'-outside',prefix||'-plan']);
    RAISE EXCEPTION 'foreign_media_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  SELECT array_agg(id ORDER BY "sortOrder","createdAt",id) INTO actual_ids FROM public."UnitMedia" WHERE "unitId"=prefix||'-unit';
  IF actual_ids IS DISTINCT FROM ordered_ids THEN RAISE EXCEPTION 'failed_order_partially_changed_data'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public."AuditEvent" WHERE "entityId"=prefix||'-unit' AND action='reorder_media' AND "userId"=prefix||'-actor') THEN RAISE EXCEPTION 'order_audit_missing'; END IF;
  -- Adoption removes its delayed cleanup entry atomically; failed adoption
  -- leaves a safe retryable cleanup item, and replaced photos are queued.
  INSERT INTO public."ListingMediaDeletion"("storageKey","notBefore") VALUES
    ('property-photos/'||prefix||'-property/11111111-1111-1111-1111-111111111111',now()+interval '1 hour'),
    ('property-photos/'||prefix||'-property/22222222-2222-2222-2222-222222222222',now()-interval '1 minute');
  result := public.edit_listing_record_versioned(prefix,prefix||'-actor','property',prefix||'-property',
    jsonb_build_object('name','With photo','address','Testgatan 2','city','Teststad','publiclyListed',false,'expectedUpdatedAt',observed,
      'photoUrl','/api/media/fastighet/'||prefix||'-property/11111111-1111-1111-1111-111111111111'));
  IF pg_temp.inspect_media_cleanup('property-photos/'||prefix||'-property/11111111-1111-1111-1111-111111111111') IS NOT NULL THEN RAISE EXCEPTION 'adopted_photo_still_queued'; END IF;
  BEGIN
    PERFORM public.edit_listing_record_versioned(prefix,prefix||'-actor','property',prefix||'-property',
      jsonb_build_object('name','Expired photo','address','Testgatan 2','city','Teststad','publiclyListed',false,'expectedUpdatedAt',result->>'updatedAt',
        'photoUrl','/api/media/fastighet/'||prefix||'-property/22222222-2222-2222-2222-222222222222'));
    RAISE EXCEPTION 'expired_photo_adopted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  IF pg_temp.inspect_media_cleanup('property-photos/'||prefix||'-property/22222222-2222-2222-2222-222222222222') IS NULL THEN RAISE EXCEPTION 'failed_photo_cleanup_lost'; END IF;
  PERFORM public.edit_listing_record_versioned(prefix,prefix||'-actor','property',prefix||'-property',
    jsonb_build_object('name','Replaced photo','address','Testgatan 2','city','Teststad','publiclyListed',false,'expectedUpdatedAt',result->>'updatedAt','photoUrl',NULL));
  IF COALESCE((pg_temp.inspect_media_cleanup('property-photos/'||prefix||'-property/11111111-1111-1111-1111-111111111111')->>'notBefore')::timestamptz<=now(),false) IS NOT TRUE THEN RAISE EXCEPTION 'replaced_photo_not_queued'; END IF;
  -- FAD-151: deleting an otherwise empty property also queues its selected
  -- photo, without touching unrelated media. No actual storage is deleted.
  DELETE FROM public."Property" WHERE id=prefix||'-empty' AND "organizationId"=prefix;
  IF EXISTS(SELECT 1 FROM public."Property" WHERE id=prefix||'-empty')
     OR COALESCE((pg_temp.inspect_media_cleanup('property-photos/'||prefix||'-empty/33333333-3333-3333-3333-333333333333')->>'notBefore')::timestamptz<=now(),false) IS NOT TRUE
     OR EXISTS(SELECT 1 FROM public.claim_listing_media_deletions(1,'property-photos/'||prefix||'-empty/44444444-4444-4444-4444-444444444444')) THEN
    RAISE EXCEPTION 'deleted_property_photo_cleanup_incorrect';
  END IF;
  IF has_function_privilege('authenticated','public.reorder_listing_media(text,text,text,text[],text[])','execute')
    OR has_function_privilege('anon','public.edit_listing_record_versioned(text,text,text,text,jsonb)','execute') THEN RAISE EXCEPTION 'rpc_grant_leak'; END IF;
END;
$test$;
RESET ROLE;
ROLLBACK;
