-- Validates ordering, owned edits, and the durable deletion queue in an isolated database.
BEGIN;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);

ALTER TABLE public."AuditEvent" ADD CHECK ("after"->>'name' <> 'Reject audit');

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  property_id text := org_id || '-property';
  unit_id text := org_id || '-unit';
  actor_id text := org_id || '-actor';
  actor_auth uuid := gen_random_uuid();
  image_id text := org_id || '-image';
  plan_id text := org_id || '-plan';
  cover_id text := org_id || '-cover';
  cover_key text := org_id || '/cover.png';
  media_order text[];
BEGIN
  IF (SELECT public FROM storage.buckets WHERE id = 'listing-media') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'listing_media_bucket_is_not_private';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname IN ('public_listing_media_read', 'listing_media_staff_insert', 'listing_media_staff_update', 'listing_media_staff_delete')) THEN
    RAISE EXCEPTION 'legacy_listing_media_storage_policy_remains';
  END IF;

  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org_id, 'Fixture', 'Fixture AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
    VALUES (org_id, 'Fixture', org_id, 'Fixture AB', true);
  INSERT INTO auth.users (id, email) VALUES (actor_auth, org_id || '@example.invalid');
  INSERT INTO public."User" (id, "authUserId", "organizationId", email, "isActive")
    VALUES (actor_id, actor_auth, org_id, org_id || '@example.invalid', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
    VALUES (property_id, org_id, 'Intern', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, address, city, status)
    VALUES (unit_id, org_id, property_id, '001', 'APARTMENT', 'Testgatan 1', 'Teststad', 'UPCOMING');

  IF EXISTS (SELECT 1 FROM public.public_property_catalog WHERE id = property_id) THEN
    RAISE EXCEPTION 'new_property_should_default_to_internal';
  END IF;
  IF EXISTS (SELECT 1 FROM public.upcoming_unit_catalog WHERE id = unit_id) THEN
    RAISE EXCEPTION 'upcoming_unit_leaks_internal_property';
  END IF;
  BEGIN
    PERFORM public.edit_listing_record(org_id, actor_id, 'property', property_id,
      '{"name":"Reject audit","address":"Testgatan 1","city":"Teststad","publiclyListed":true}');
    RAISE EXCEPTION 'expected_audit_check_violation';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM public.public_property_catalog WHERE id = property_id) THEN
    RAISE EXCEPTION 'publication_survived_audit_failure';
  END IF;
  IF NOT public.edit_listing_record(org_id, actor_id, 'property', property_id,
      '{"name":"Publik","address":"Testgatan 2","city":"Teststad","publiclyListed":true,"photoUrl":"https://example.invalid/property.jpg","designation":"Testbeteckning 1","yearBuilt":1920}')
  THEN RAISE EXCEPTION 'property_edit_failed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.public_property_catalog WHERE id = property_id AND name = 'Publik' AND "photoUrl" IS NOT NULL AND "yearBuilt" = 1920) THEN
    RAISE EXCEPTION 'property_publication_missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."AuditEvent" WHERE "entityId" = property_id AND "userId" = actor_id) THEN
    RAISE EXCEPTION 'property_edit_audit_missing';
  END IF;

  PERFORM public.append_listing_media(org_id, unit_id, plan_id, 'FLOORPLAN', org_id || '/plan.png');
  PERFORM public.append_listing_media(org_id, unit_id, image_id, 'IMAGE', org_id || '/image.png');
  PERFORM public.append_listing_media(org_id, unit_id, cover_id, 'IMAGE', cover_key);
  IF public.set_listing_media_cover(org_id, unit_id, plan_id) THEN
    RAISE EXCEPTION 'floorplan_accepted_as_cover';
  END IF;
  IF NOT public.set_listing_media_cover(org_id, unit_id, cover_id) THEN
    RAISE EXCEPTION 'cover_edit_failed';
  END IF;
  SELECT array_agg(id ORDER BY "sortOrder") INTO media_order FROM public."UnitMedia" WHERE "unitId" = unit_id;
  IF media_order IS DISTINCT FROM ARRAY[cover_id, plan_id, image_id] THEN
    RAISE EXCEPTION 'media_order_incorrect: %', media_order;
  END IF;

  INSERT INTO public."UnitMedia" (id, "unitId", kind, url, "storageKey", "sortOrder")
    VALUES (org_id || '-legacy', unit_id, 'IMAGE', 'https://example.invalid/old-public-url', org_id || '/legacy.png', 3);
  IF NOT EXISTS (SELECT 1 FROM public."UnitMedia" WHERE id = org_id || '-legacy'
      AND url = '/api/media/annons/' || id) THEN
    RAISE EXCEPTION 'legacy_insert_retained_public_url';
  END IF;

  DELETE FROM public."UnitMedia" WHERE id = cover_id;
  IF NOT EXISTS (SELECT 1 FROM public."ListingMediaDeletion" WHERE "storageKey" = cover_key AND attempts = 0) THEN
    RAISE EXCEPTION 'storage_delete_not_queued';
  END IF;
  -- Use a stale timestamp and require the transaction to preserve the existing record.
  BEGIN
    PERFORM public.edit_listing_record(org_id,actor_id,'property',property_id,jsonb_build_object('name','Gammalt formulär','address','Testgatan 1','city','Teststad','publiclyListed',true,'expectedUpdatedAt','2000-01-01T00:00:00'));
    RAISE EXCEPTION 'stale_edit_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  IF EXISTS(SELECT 1 FROM public."Property" WHERE id=property_id AND name='Gammalt formulär') THEN RAISE EXCEPTION 'stale_edit_overwrote_record'; END IF;
END;
$test$;

ROLLBACK;
