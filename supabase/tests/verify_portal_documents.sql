BEGIN;

DO $test$
DECLARE
  prefix text := gen_random_uuid()::text;
  owner_auth uuid := gen_random_uuid();
  other_auth uuid := gen_random_uuid();
  doc jsonb;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (prefix, 'Document test', 'Document test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (prefix, 'Document test', prefix, 'Document test AB', true);
  INSERT INTO auth.users (id, email)
  VALUES (owner_auth, prefix || '-own@example.invalid'), (other_auth, prefix || '-other@example.invalid');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (prefix || '-owner', prefix, 'Test', 'Owner'), (prefix || '-other', prefix, 'Test', 'Other');
  INSERT INTO public."User" (id, "authUserId", "organizationId", "personId", email, "isActive")
  VALUES (prefix || '-owner-user', owner_auth, prefix, prefix || '-owner', prefix || '-own@example.invalid', true),
         (prefix || '-other-user', other_auth, prefix, prefix || '-other', prefix || '-other@example.invalid', true);
  INSERT INTO public."Document" (id, "organizationId", "personId", type, title, "fileName", "mimeType",
    "sizeBytes", "storageKey", sha256, "storageBucket", "archivedAt")
  VALUES (prefix || '-doc', prefix, prefix || '-owner', 'OTHER', 'Testfil', 'test.pdf', 'application/pdf',
           100, prefix || '/' || prefix || '-owner/test.pdf', 'test', 'tenant-documents', NULL),
         (prefix || '-archived', prefix, prefix || '-owner', 'OTHER', 'Arkiverad', 'old.pdf', 'application/pdf',
           100, prefix || '/' || prefix || '-owner/old.pdf', 'test', 'tenant-documents', LOCALTIMESTAMP);

  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', owner_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', owner_auth)::text, true);
  SELECT payload INTO doc FROM public.current_person_document_catalog(prefix || '-doc');
  IF doc->>'storageBucket' IS DISTINCT FROM 'tenant-documents'
     OR EXISTS (SELECT 1 FROM public.current_person_document_catalog() v WHERE payload ? 'storageKey')
     OR EXISTS (SELECT 1 FROM public.current_person_document_catalog(prefix || '-archived')) THEN
    RAISE EXCEPTION 'document_scope_or_metadata_invalid';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', other_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', other_auth)::text, true);
  IF EXISTS (SELECT 1 FROM public.current_person_document_catalog(prefix || '-doc')) THEN
    RAISE EXCEPTION 'document_access_crossed_person_scope';
  END IF;
END
$test$;

ROLLBACK;
