BEGIN;

DO $test$
DECLARE
  prefix text := gen_random_uuid()::text;
  owner_auth uuid := gen_random_uuid();
  owner_role text;
  first_result jsonb;
  conflict jsonb;
  media_snapshot jsonb;
BEGIN
  SELECT id INTO STRICT owner_role FROM public."Role"
  WHERE slug = 'property-owner' AND "organizationId" IS NULL;
  INSERT INTO public."Organization" (id, name, "legalName") VALUES
    (prefix, 'Versioned captions', 'Versioned captions AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary") VALUES
    (prefix, 'Versioned captions', prefix, 'Versioned captions AB', true);
  INSERT INTO auth.users (id, email) VALUES (owner_auth, prefix || '@example.invalid');
  INSERT INTO public."User" (id, "authUserId", "organizationId", email, "isActive") VALUES
    (prefix || '-staff', owner_auth, prefix, prefix || '@example.invalid', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city) VALUES
    (prefix || '-allowed', prefix, 'A', 'Testgatan 1', 'Teststad'),
    (prefix || '-excluded', prefix, 'B', 'Testgatan 2', 'Teststad');
  INSERT INTO public."UserRole" ("userId", "roleId", "propertyId") VALUES
    (prefix || '-staff', owner_role, prefix || '-allowed');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, address, city, rent) VALUES
    (prefix || '-unit-a', prefix, prefix || '-allowed', '1', 'APARTMENT', 'Testgatan 1', 'Teststad', 5000),
    (prefix || '-unit-b', prefix, prefix || '-excluded', '2', 'APARTMENT', 'Testgatan 2', 'Teststad', 5000);
  INSERT INTO public."Listing" (id, "organizationId", "unitId", title, slug, description, category) VALUES
    (prefix || '-listing', prefix, prefix || '-unit-a', 'Annons', prefix, 'Syntetisk lokal ägarannons', 'RENTAL');
  INSERT INTO public."UnitMedia" (id, "unitId", kind, url, caption) VALUES
    (prefix || '-media-a', prefix || '-unit-a', 'IMAGE', '/test-a', 'Ursprunglig text'),
    (prefix || '-media-b', prefix || '-unit-b', 'IMAGE', '/test-b', 'Annat objekt');

  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', owner_auth)::text, true);
  SET LOCAL ROLE authenticated;
  first_result := public.update_listing_media_caption_versioned(prefix || '-media-a', 0, 'Första ändring');
  IF first_result IS DISTINCT FROM '{"status":"saved","caption":"Första ändring","captionVersion":1}'::jsonb THEN
    RAISE EXCEPTION 'caption_update_did_not_return_current_version';
  END IF;
  IF public.update_listing_media_caption_versioned(prefix || '-media-a', 0, 'Första ändring') IS DISTINCT FROM first_result THEN
    RAISE EXCEPTION 'identical_caption_retry_did_not_confirm_current_value';
  END IF;
  conflict := public.update_listing_media_caption_versioned(prefix || '-media-a', 0, 'Gammal flik');
  IF conflict IS DISTINCT FROM '{"status":"conflict","caption":"Första ändring","captionVersion":1}'::jsonb THEN
    RAISE EXCEPTION 'stale_caption_update_not_rejected';
  END IF;
  IF public.update_listing_media_caption_versioned(prefix || '-media-b', 0, 'Otillåten text') IS NOT NULL THEN
    RAISE EXCEPTION 'scoped_actor_probed_caption_outside_property';
  END IF;
  media_snapshot := public.current_listing_publication_readiness(prefix || '-listing')->'media'->0;
  IF media_snapshot->>'caption' IS DISTINCT FROM 'Första ändring'
    OR media_snapshot->>'captionVersion' IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'editor_snapshot_did_not_pair_caption_with_version';
  END IF;

  RESET ROLE;
  IF (SELECT caption FROM public."UnitMedia" WHERE id = prefix || '-media-b') IS DISTINCT FROM 'Annat objekt' THEN
    RAISE EXCEPTION 'scoped_actor_modified_caption_outside_property';
  END IF;
  -- The older app writes the column directly. Even restoring the original
  -- text advances the version observed by a new editor.
  UPDATE public."UnitMedia" SET caption = 'Ursprunglig text' WHERE id = prefix || '-media-a';
  SET LOCAL ROLE authenticated;
  conflict := public.update_listing_media_caption_versioned(prefix || '-media-a', 0, 'Gammal flik');
  IF conflict IS DISTINCT FROM '{"status":"conflict","caption":"Ursprunglig text","captionVersion":2}'::jsonb THEN
    RAISE EXCEPTION 'older_app_caption_update_did_not_advance_version';
  END IF;
  IF public.update_listing_media_caption_versioned(prefix || '-media-a', 2, NULL) IS DISTINCT FROM
    '{"status":"saved","caption":null,"captionVersion":3}'::jsonb THEN
    RAISE EXCEPTION 'caption_clear_did_not_return_next_version';
  END IF;
  RESET ROLE;
END;
$test$;

ROLLBACK;
