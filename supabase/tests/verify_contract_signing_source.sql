BEGIN;

DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  contract_id text := org || '-contract';
  person_id text := org || '-tenant';
  user_id text := org || '-user';
  verifier uuid := gen_random_uuid();
  approver uuid := gen_random_uuid();
  final_key text;
  session_id text;
  deadline timestamp;
  successor_start date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date + 10;
  source jsonb;
  replacement jsonb;
  challenge jsonb;
  challenge_replay jsonb;
  delivery_operation uuid := gen_random_uuid();
  destination_hash text := encode(extensions.digest(convert_to(org || '@example.invalid', 'UTF8'), 'sha256'), 'hex');
  first_signature jsonb;
  replayed_signature jsonb;
  package_assets jsonb;
  assets jsonb := jsonb_build_array(jsonb_build_object(
    'name', 'avtal.pdf', 'sha256', repeat('a', 64),
    'key', org || '/' || contract_id || '/' || gen_random_uuid()::text || '.pdf'),
    jsonb_build_object('name', 'bilaga.pdf', 'sha256', repeat('c',64),
    'key', org || '/' || contract_id || '/' || gen_random_uuid()::text || '.pdf'));
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org, 'Test AB', 'Test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (org, 'Test AB', org, 'Test AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
  VALUES (org || '-property', org, 'Test', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, address, city)
  VALUES (org || '-unit', org, org || '-property', '1', 'APARTMENT', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (person_id, org, 'Test', 'Hyresgäst'), (org || '-other-tenant', org, 'Test', 'Medhyresgäst');
  INSERT INTO auth.users (id, email)
  VALUES (verifier, org || '@example.invalid'), (approver, org || '-staff@example.invalid');
  INSERT INTO public."User" (id, "authUserId", "organizationId", "personId", email, "emailVerifiedAt", "isActive")
  VALUES (user_id, verifier, org, person_id, org || '@example.invalid', CURRENT_TIMESTAMP, true);
  INSERT INTO public."User" (id, "authUserId", "organizationId", email, "isActive")
  VALUES (org || '-staff', approver, org, org || '-staff@example.invalid', true);
  INSERT INTO public."Role" (id, "organizationId", name, slug)
  VALUES (org || '-approval-role', org, 'Avtalsgranskare', 'contract-approver');
  INSERT INTO public."RolePermission" ("roleId", permission) VALUES (org || '-approval-role', 'contracts:approve');
  INSERT INTO public."UserRole" ("roleId","userId") VALUES (org || '-approval-role', org || '-staff');
  INSERT INTO public."Contract" (id, "organizationId", "unitId", "contractNumber", "startDate", status, rent)
  VALUES (contract_id, org, org || '-unit', 'TEST', successor_start, 'APPROVED', 5000);
  INSERT INTO public."ContractParty" ("contractId", "personId", role, "requiredSignature")
  VALUES (contract_id, person_id, 'TENANT', true), (contract_id, org || '-other-tenant', 'CO_TENANT', true);
  INSERT INTO public."ContractVersion" (id, "contractId", "versionNumber", content, "documentHash")
  VALUES (org || '-old-version', contract_id, 1, '{}', repeat('b', 64));
  PERFORM public.create_signing_session(contract_id, org || '-old-version', LOCALTIMESTAMP + interval '1 day');
  BEGIN
    PERFORM public.create_signing_challenge(contract_id, person_id, 'code', 'destination', LOCALTIMESTAMP + interval '5 minutes');
    RAISE EXCEPTION 'unpublished_version_could_be_signed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'contract_signing_source_required' THEN RAISE; END IF;
  END;

  source := public.publish_contract_signing_source(org, contract_id, user_id, assets);
  challenge := public.create_signing_challenge(contract_id, person_id, 'code', 'destination', LOCALTIMESTAMP + interval '5 minutes');
  IF challenge->>'documentHash' IS DISTINCT FROM source->>'documentHash' THEN
    RAISE EXCEPTION 'challenge_hash_not_bound_to_source';
  END IF;
  PERFORM public.confirm_signing_challenge_delivery(challenge->>'challengeId');
  replacement := public.publish_contract_signing_source(org, contract_id, user_id, assets);
  IF replacement->>'documentHash' = source->>'documentHash' THEN
    RAISE EXCEPTION 'replacement_reused_manifest';
  END IF;
  BEGIN
    UPDATE public."ContractVersion" SET "sourceAssets" = '[]' WHERE id = replacement->>'versionId';
    RAISE EXCEPTION 'published_source_changed';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'contract_source_is_immutable' THEN RAISE; END IF;
  END;

  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', verifier::text, true);
  IF public.current_contract_signing_source(contract_id)->>'documentHash' IS DISTINCT FROM replacement->>'documentHash'
    OR jsonb_array_length(public.current_contract_signing_source(contract_id)->'assets') IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'wrong_current_version';
  END IF;
  SET LOCAL ROLE authenticated;
  IF (SELECT jsonb_agg(to_jsonb(row_status))
      FROM public.current_contract_signing_statuses(ARRAY[contract_id, contract_id, org || '-missing']) row_status)
      IS DISTINCT FROM jsonb_build_array(jsonb_build_object('contractId', contract_id, 'canSign', true)) THEN
    RAISE EXCEPTION 'unexpected_portal_signing_status';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', approver::text, true);
  IF EXISTS (SELECT FROM public.current_contract_signing_statuses(ARRAY[contract_id])) THEN
    RAISE EXCEPTION 'non_party_saw_contract_signing_status';
  END IF;
  BEGIN
    PERFORM public.current_contract_signing_statuses(array_fill(contract_id, ARRAY[101]));
    RAISE EXCEPTION 'unbounded_portal_signing_lookup';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', verifier::text, true);
  RESET ROLE;
  BEGIN
    PERFORM public.verify_contract_source_signing_challenge(challenge->>'challengeId', contract_id, source->>'documentHash', 'code');
    RAISE EXCEPTION 'old_version_could_be_signed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'signing_session_not_open' THEN RAISE; END IF;
  END;

  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  SET LOCAL ROLE service_role;
  challenge := public.begin_resumable_signing_delivery(contract_id, person_id, replacement->>'documentHash',
    delivery_operation, 'code', destination_hash, LOCALTIMESTAMP + interval '5 minutes');
  challenge_replay := public.begin_resumable_signing_delivery(contract_id, person_id, replacement->>'documentHash',
    delivery_operation, 'code', destination_hash, LOCALTIMESTAMP + interval '9 minutes');
  IF challenge_replay IS DISTINCT FROM challenge THEN
    RAISE EXCEPTION 'pending_delivery_did_not_return_identical_receipt';
  END IF;
  PERFORM public.confirm_signing_challenge_delivery(challenge->>'challengeId');
  challenge_replay := public.begin_resumable_signing_delivery(contract_id, person_id, replacement->>'documentHash',
    delivery_operation, 'code', destination_hash, LOCALTIMESTAMP + interval '9 minutes');
  IF challenge_replay->>'challengeId' IS DISTINCT FROM challenge->>'challengeId'
    OR challenge_replay->>'deliveryConfirmed' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'confirmed_delivery_lost_its_receipt';
  END IF;
  RESET ROLE;
  IF (SELECT "requestCount" FROM public."RateLimitBucket" WHERE scope = 'signing_otp_issue' AND subject = person_id)
    IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'delivery_replay_consumed_a_new_code_request';
  END IF;
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  IF public.verify_contract_source_signing_challenge(challenge->>'challengeId', contract_id,
      replacement->>'documentHash', NULL)->>'error' IS DISTINCT FROM 'invalid_signing_code' THEN
    RAISE EXCEPTION 'missing_signing_code_not_rejected';
  END IF;
  first_signature := public.verify_contract_source_signing_challenge(
    challenge->>'challengeId', contract_id, replacement->>'documentHash', 'code');
  replayed_signature := public.verify_contract_source_signing_challenge(
    challenge->>'challengeId', contract_id, replacement->>'documentHash', 'code');
  IF replayed_signature->>'isReplay' IS DISTINCT FROM 'true'
    OR first_signature->>'signatureId' IS NULL
    OR replayed_signature->>'signatureId' IS DISTINCT FROM first_signature->>'signatureId'
    OR (SELECT count(*) FROM public."ContractSignature" WHERE "contractId" = contract_id) <> 1
  THEN RAISE EXCEPTION 'signed_challenge_retry_not_idempotent'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public."ContractSignature"
     WHERE "contractId" = contract_id AND "documentHash" = replacement->>'documentHash') THEN
    RAISE EXCEPTION 'source_manifest_hash_missing_from_signature';
  END IF;
  SELECT id INTO STRICT session_id FROM public."SigningSession"
    WHERE "contractId" = contract_id AND status = 'OPEN';
  UPDATE public."SigningSession" SET "expiresAt" = LOCALTIMESTAMP - interval '1 day' WHERE id = session_id;
  INSERT INTO public."Reservation" ("organizationId","unitId","contractId","expiresAt")
  VALUES (org, org || '-unit', contract_id, LOCALTIMESTAMP - interval '1 day');
  BEGIN
    PERFORM public.extend_partial_contract_signing(contract_id, replacement->>'versionId');
    RAISE EXCEPTION 'unprivileged_signer_could_extend';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', approver::text, true);
  -- FAD-137 original acceptance: closing partial signing restores the actual public catalog
  -- only when no other business restriction remains.
  INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status,rent)
  VALUES (org||'-listing',org,org||'-unit','Fixture',org||'-listing','Fixture','RENTAL','PUBLISHED',5000);
  UPDATE public."Unit" SET status='CONTRACT_SENT' WHERE id=org||'-unit';
  IF EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id=org||'-listing') THEN
    RAISE EXCEPTION 'partially_signed_listing_visible';
  END IF;
  BEGIN
    PERFORM public.close_partial_contract_signing(contract_id, replacement->>'versionId', 'Test av kontrollerat avslut');
    IF (SELECT status FROM public."Contract" c WHERE c.id = contract_id) <> 'RESCINDED'
      OR (SELECT status FROM public."SigningSession" WHERE id = session_id) <> 'CANCELLED'
      OR (SELECT status FROM public."Reservation" WHERE "contractId" = contract_id) <> 'RELEASED'
      OR (SELECT count(*) FROM public."ContractSignature" WHERE "signingSessionId" = session_id) <> 1
    THEN RAISE EXCEPTION 'partial_signing_close_failed'; END IF;
    IF (SELECT status FROM public."Unit" WHERE id=org||'-unit') IS DISTINCT FROM 'PUBLISHED'::public."UnitStatus"
       OR NOT EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id=org||'-listing') THEN
      RAISE EXCEPTION 'closed_partial_signing_did_not_restore_public_listing';
    END IF;
    RAISE EXCEPTION 'close_fixture_restore' USING ERRCODE = 'P9999';
  EXCEPTION WHEN SQLSTATE 'P9999' THEN NULL;
  END;
  BEGIN
    UPDATE public."Unit" SET status='BLOCKED' WHERE id=org||'-unit';
    PERFORM public.close_partial_contract_signing(contract_id, replacement->>'versionId', 'Test av manuell spärr');
    IF (SELECT status FROM public."Unit" WHERE id=org||'-unit') IS DISTINCT FROM 'BLOCKED'::public."UnitStatus"
       OR EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id=org||'-listing') THEN
      RAISE EXCEPTION 'partial_signing_close_overrode_manual_hold';
    END IF;
    RAISE EXCEPTION 'close_fixture_restore' USING ERRCODE = 'P9999';
  EXCEPTION WHEN SQLSTATE 'P9999' THEN NULL;
  END;
  BEGIN
    INSERT INTO public."Contract" (id, "organizationId", "unitId", "contractNumber", "startDate", "endDate", status, rent)
    VALUES (org || '-predecessor', org, org || '-unit', 'PREDECESSOR', successor_start - 90, successor_start - 1, 'ACTIVE', 5000);
    INSERT INTO public."Termination" ("organizationId", "contractId", "requestedByPersonId", status,
      "desiredMoveOutDate", "earliestEndDate", "effectiveEndDate")
    VALUES (org, org || '-predecessor', person_id, 'CONFIRMED', successor_start - 1, successor_start - 1, successor_start - 1);
    UPDATE public."Listing" SET "moveInDate"=successor_start WHERE id=org||'-listing';
    PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', approver)::text, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.close_partial_contract_signing(contract_id, replacement->>'versionId', 'Test av framtida återuthyrning');
    RESET ROLE;
    IF NOT EXISTS (SELECT 1 FROM public."Unit" WHERE id=org||'-unit' AND status='RENTED')
      OR NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id=org||'-predecessor' AND status='ACTIVE')
      OR NOT EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id=org||'-listing' AND "moveInDate"::date=successor_start)
      OR (SELECT count(*) FROM public."ContractSignature" WHERE "signingSessionId"=session_id) <> 1 THEN
      RAISE EXCEPTION 'partial signing close did not restore the future listing and retain the current lease and signature';
    END IF;
    RAISE EXCEPTION 'restore reletting fixture' USING ERRCODE = 'P9999';
  EXCEPTION WHEN SQLSTATE 'P9999' THEN NULL;
  END;
  deadline := public.extend_partial_contract_signing(contract_id, replacement->>'versionId');
  IF deadline <= LOCALTIMESTAMP OR
     (SELECT "expiresAt" FROM public."Reservation" WHERE "contractId" = contract_id) IS DISTINCT FROM deadline OR
     (SELECT count(*) FROM public."ContractSignature" WHERE "signingSessionId" = session_id) <> 1 THEN
    RAISE EXCEPTION 'signing_extension_did_not_preserve_signature_or_reservation';
  END IF;
  BEGIN
    PERFORM public.extend_partial_contract_signing(contract_id, replacement->>'versionId');
    RAISE EXCEPTION 'fresh_deadline_could_be_extended_again';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'expired_partial_signing_required' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM public.record_contract_signature(session_id, org || '-other-tenant', replacement->>'documentHash', 'email_otp');
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  final_key := org || '/' || contract_id || '/' || (replacement->>'versionId') || '.pdf';
  INSERT INTO storage.objects (id, bucket_id, name, metadata)
  VALUES (gen_random_uuid(), 'signed-contracts', final_key, '{"size":500}');
  INSERT INTO storage.objects (id, bucket_id, name, metadata)
  VALUES (gen_random_uuid(), 'contract-drafts', assets->0->>'key', '{"size":500}');
  BEGIN
    PERFORM public.finalize_contract_signing_source(contract_id, replacement->>'versionId');
    RAISE EXCEPTION 'unverified_package_accepted';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'verified_signing_package_required' THEN RAISE; END IF;
  END;
  IF (SELECT "landlordCountersignedAt" FROM public."Contract" WHERE id=contract_id) IS NOT NULL OR
      (SELECT count(*) FROM public."ContractSignature" WHERE "contractId"=contract_id) <> 2 THEN
    RAISE EXCEPTION 'failed_package_verification_changed_signatures';
  END IF;
  INSERT INTO storage.objects (id, bucket_id, name, metadata)
  VALUES (gen_random_uuid(), 'contract-drafts', assets->1->>'key', '{"size":500}');
  package_assets := jsonb_build_array(
    jsonb_build_object('name','avtal.pdf','key',final_key,'sha256',repeat('a',64),'sizeBytes',500),
    jsonb_build_object('name','bilaga.pdf','key',org||'/'||contract_id||'/'||(replacement->>'versionId')||'-1.pdf','sha256',repeat('c',64),'sizeBytes',500));
  BEGIN
    PERFORM public.prepare_contract_signing_package(org,contract_id,replacement->>'versionId',replacement->>'documentHash',package_assets);
    RAISE EXCEPTION 'authenticated_could_attest_package';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  BEGIN
    PERFORM public.prepare_contract_signing_package(org,contract_id,replacement->>'versionId',replacement->>'documentHash',package_assets);
    RAISE EXCEPTION 'missing_archive_attachment_accepted';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'signing_package_file_missing' THEN RAISE; END IF;
  END;
  INSERT INTO storage.objects(id,bucket_id,name,metadata)
  VALUES(gen_random_uuid(),'signed-contracts',package_assets->1->>'key','{"size":500}');
  BEGIN
    PERFORM public.prepare_contract_signing_package(org,contract_id,replacement->>'versionId',replacement->>'documentHash',
      jsonb_set(package_assets,'{1,sha256}',to_jsonb(repeat('d',64))));
    RAISE EXCEPTION 'wrong_attachment_hash_attested';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'signing_package_invalid' THEN RAISE; END IF;
  END;
  PERFORM public.prepare_contract_signing_package(org,contract_id,replacement->>'versionId',replacement->>'documentHash',package_assets);
  IF public.prepare_contract_signing_package(org,contract_id,replacement->>'versionId',replacement->>'documentHash',package_assets)->>'isReplay' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'package_retry_not_idempotent';
  END IF;
  BEGIN
    UPDATE storage.objects SET metadata='{"size":501}' WHERE bucket_id='contract-drafts' AND name=assets->1->>'key';
    RAISE EXCEPTION 'bound_source_bytes_mutable';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'signing_object_is_immutable' THEN RAISE; END IF;
  END;
  BEGIN
    DELETE FROM storage.objects WHERE bucket_id='signed-contracts' AND name=package_assets->1->>'key';
    RAISE EXCEPTION 'attested_archive_can_disappear';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'signing_object_is_immutable' THEN RAISE; END IF;
  WHEN OTHERS THEN
    -- Storage versions use different SQLSTATEs for the direct deletion guard.
    -- Accept only its exact diagnostic; all unexpected failures still fail.
    -- The real Storage API deletion is independently tested in E2E.
    IF SQLERRM <> 'Direct deletion from storage tables is not allowed. Use the Storage API instead.' THEN RAISE; END IF;
  END;
  IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id='signed-contracts'
      AND name=package_assets->1->>'key' AND (metadata->>'size')::integer=500) THEN
    RAISE EXCEPTION 'refused_archive_delete_changed_object';
  END IF;
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM public.finalize_contract_signing_source(contract_id, replacement->>'versionId');
  IF public.finalize_contract_signing_source(contract_id,replacement->>'versionId')->>'isReplay' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'countersign_retry_not_idempotent';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."EvidenceReport" WHERE "contractId" = contract_id
       AND "documentHash" = replacement->>'documentHash' AND "finalPdfHash" = repeat('a', 64)
       AND jsonb_array_length(report->'verifiedAssets')=2)
    OR NOT EXISTS (SELECT 1 FROM public."Document" WHERE "contractId" = contract_id
       AND "storageBucket" = 'signed-contracts' AND "storageKey" = final_key)
    OR (SELECT count(*) FROM public."Document" WHERE "contractId"=contract_id AND "storageBucket"='signed-contracts') <> 2 THEN
    RAISE EXCEPTION 'evidence_or_archived_document_missing';
  END IF;
  PERFORM public.activate_signed_contract(contract_id, 'activate-test', 'request-hash');
  IF NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = contract_id AND status = 'ACTIVE')
     OR NOT EXISTS (SELECT 1 FROM public."MoveInCase" WHERE "contractId" = contract_id)
     OR NOT EXISTS (SELECT 1 FROM public."PersonRole" WHERE "personId" = person_id AND role = 'TENANT') THEN
    RAISE EXCEPTION 'manual_signed_contract_not_activated';
  END IF;
END
$test$;

ROLLBACK;
