BEGIN;
DO $test$
DECLARE
  prefix text := gen_random_uuid()::text;
  owner_auth uuid := gen_random_uuid();
  other_auth uuid := gen_random_uuid();
  page jsonb;
  detail jsonb;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (prefix, 'Paging test', 'Paging test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
    VALUES (prefix, 'Paging test', prefix, 'Paging test AB', true);
  INSERT INTO auth.users (id, email) VALUES
    (owner_auth, prefix || '-owner@example.invalid'), (other_auth, prefix || '-other@example.invalid');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName") VALUES
    (prefix || '-owner', prefix, 'Test', 'Owner'), (prefix || '-other', prefix, 'Test', 'Other');
  INSERT INTO public."User" (id, "authUserId", "organizationId", "personId", email, "isActive") VALUES
    (prefix || '-owner-user', owner_auth, prefix, prefix || '-owner', prefix || '-owner@example.invalid', true),
    (prefix || '-other-user', other_auth, prefix, prefix || '-other', prefix || '-other@example.invalid', true);
  INSERT INTO public."Document" (id, "organizationId", "personId", type, title, "fileName", "mimeType",
    "sizeBytes", "storageKey", sha256, "storageBucket", "createdAt")
  SELECT prefix || '-doc-' || lpad(n::text, 3, '0'), prefix, prefix || '-owner',
    CASE WHEN n % 2 = 0 THEN 'FLOORPLAN'::public."DocumentType" ELSE 'OTHER'::public."DocumentType" END,
    'Fil ' || lpad(n::text, 3, '0'), 'test.pdf', 'application/pdf', 100,
    prefix || '/' || prefix || '-owner/' || n || '.pdf', 'test', 'tenant-documents', TIMESTAMP '2026-11-01 10:00:00'
  FROM generate_series(1, 230) AS n;
  INSERT INTO public."Document" (id, "organizationId", "personId", type, title, "fileName", "mimeType",
    "sizeBytes", "storageKey", sha256, "storageBucket", "archivedAt") VALUES
    (prefix || '-archived', prefix, prefix || '-owner', 'OTHER', 'Arkiverad', 'old.pdf', 'application/pdf', 100,
      prefix || '/' || prefix || '-owner/old.pdf', 'test', 'tenant-documents', LOCALTIMESTAMP),
    (prefix || '-other-doc', prefix, prefix || '-other', 'OTHER', 'Annan person', 'other.pdf', 'application/pdf', 100,
      prefix || '/' || prefix || '-other/other.pdf', 'test', 'tenant-documents', NULL);

  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', owner_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', owner_auth)::text, true);
  page := public.current_person_document_catalog_page(NULL, 200, 50, NULL, NULL);
  IF (page->>'total')::integer <> 230 OR jsonb_array_length(page->'items') <> 30
    OR page->'items'->0->>'id' <> prefix || '-doc-201'
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(page->'items') item WHERE item ? 'storageKey') THEN
    RAISE EXCEPTION 'document_page_dropped_history_or_exposed_private_location';
  END IF;
  page := public.current_person_document_catalog_page(NULL, 0, 50, 'FLOORPLAN', NULL);
  IF (page->>'total')::integer <> 115 OR jsonb_array_length(page->'items') <> 50 THEN
    RAISE EXCEPTION 'document_type_filter_did_not_precede_paging';
  END IF;
  page := public.current_person_document_catalog_page(NULL, 0, 50, NULL, 'Fil 230');
  IF (page->>'total')::integer <> 1 OR page->'items'->0->>'id' <> prefix || '-doc-230' THEN
    RAISE EXCEPTION 'document_search_cannot_reach_older_history';
  END IF;
  page := public.current_person_document_catalog_page(NULL, 0, 50, NULL, '%_');
  IF (page->>'total')::integer <> 0 THEN RAISE EXCEPTION 'document_search_treats_input_as_wildcards'; END IF;
  page := public.current_person_document_catalog_page(NULL, 500, 50, NULL, NULL);
  IF (page->>'total')::integer <> 230 OR jsonb_array_length(page->'items') <> 0 THEN
    RAISE EXCEPTION 'document_out_of_range_lost_total';
  END IF;
  SELECT payload INTO detail FROM public.current_person_document_catalog(prefix || '-doc-230');
  IF detail->>'storageBucket' IS DISTINCT FROM 'tenant-documents' THEN RAISE EXCEPTION 'legacy_file_catalog_broken'; END IF;

  PERFORM set_config('request.jwt.claim.sub', other_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', other_auth)::text, true);
  page := public.current_person_document_catalog_page(NULL, 0, 50, NULL, NULL);
  IF (page->>'total')::integer <> 1 OR page->'items'->0->>'id' <> prefix || '-other-doc'
    OR EXISTS (SELECT 1 FROM public.current_person_document_catalog(prefix || '-doc-230')) THEN
    RAISE EXCEPTION 'document_paging_crossed_person_scope';
  END IF;
END
$test$;
ROLLBACK;
