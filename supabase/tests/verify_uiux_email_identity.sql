BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  actor text := gen_random_uuid()::text;
  person text := gen_random_uuid()::text;
  other text := gen_random_uuid()::text;
  auth_id uuid := gen_random_uuid();
  old_email text := actor || '@example.invalid';
  next_email text := actor || '-new@example.invalid';
  invite text := gen_random_uuid()::text;
  foreign_org text := gen_random_uuid()::text;
  foreign_person text := gen_random_uuid()::text;
  challenge_id text;
  history_before jsonb;
  signature_before jsonb;
BEGIN
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(org,'Email fixture','Email fixture AB'),(foreign_org,'Other fixture','Other fixture AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary")
  VALUES(org,'Email fixture',org,'Email fixture AB',true),(foreign_org,'Other fixture',foreign_org,'Other fixture AB',true);
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName",email)
  VALUES(person,org,'Synthetic','Profile',old_email),(other,org,'Other','Profile',other||'@example.invalid'),
    (foreign_person,foreign_org,'Foreign','Profile',foreign_person||'@example.invalid');
  INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(auth_id,old_email,'{"claim_mode":"invitation"}');
  INSERT INTO public."User"(id,"authUserId","organizationId","personId",email,"isActive") VALUES(actor,auth_id,org,person,old_email,true);
  UPDATE auth.users SET email_confirmed_at=now() WHERE id=auth_id;
  INSERT INTO public."Invitation"(id,"organizationId","personId",email,"tokenHash","expiresAt") VALUES(invite,org,person,old_email,encode(extensions.digest(invite,'sha256'),'hex'),now()+interval '1 day');

  INSERT INTO public."Property"(id,"organizationId",name,address,city)
  VALUES(org||'-property',org,'Email fixture','Testgatan 1','Teststad'),
    (foreign_org||'-property',foreign_org,'Other fixture','Testgatan 2','Teststad');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city)
  VALUES(org||'-unit',org,org||'-property','1','APARTMENT','Testgatan 1','Teststad'),
    (foreign_org||'-unit',foreign_org,foreign_org||'-property','1','APARTMENT','Testgatan 2','Teststad');
  INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber","startDate",rent)
  VALUES(org||'-contract',org,org||'-unit','EMAIL',CURRENT_DATE,100),
    (foreign_org||'-contract',foreign_org,foreign_org||'-unit','EMAIL',CURRENT_DATE,100);
  INSERT INTO public."ContractParty"(id,"contractId","personId",role)
  VALUES(org||'-party',org||'-contract',person,'TENANT');
  INSERT INTO public."ContractVersion"(id,"contractId","versionNumber",content,"documentHash")
  VALUES(org||'-version',org||'-contract',1,'{}',repeat('a',64)),
    (foreign_org||'-version',foreign_org||'-contract',1,'{}',repeat('b',64));
  INSERT INTO public."SigningSession"(id,"organizationId","contractId","contractVersionId","expiresAt")
  VALUES(org||'-session',org,org||'-contract',org||'-version',now()+interval '1 day'),
    (foreign_org||'-session',foreign_org,foreign_org||'-contract',foreign_org||'-version',now()+interval '1 day');
  INSERT INTO public."SigningChallenge"(id,"organizationId","signingSessionId","contractId","contractVersionId","personId","destinationHash","codeHash","expiresAt","pendingDelivery","verifiedAt","cancelledAt")
  VALUES
    (org||'-delivered',org,org||'-session',org||'-contract',org||'-version',person,'old-email','old-code',now()+interval '10 minutes',false,NULL,NULL),
    (org||'-pending',org,org||'-session',org||'-contract',org||'-version',person,'old-email','old-code',now()+interval '10 minutes',true,NULL,NULL),
    (org||'-verified',org,org||'-session',org||'-contract',org||'-version',person,'old-email','historic-code',now()-interval '1 day',false,now()-interval '2 days',NULL),
    (org||'-cancelled',org,org||'-session',org||'-contract',org||'-version',person,'old-email','historic-code',now()-interval '1 day',false,NULL,now()-interval '2 days'),
    (org||'-other-person',org,org||'-session',org||'-contract',org||'-version',other,'other-email','other-code',now()+interval '10 minutes',false,NULL,NULL),
    (foreign_org||'-challenge',foreign_org,foreign_org||'-session',foreign_org||'-contract',foreign_org||'-version',foreign_person,'foreign-email','foreign-code',now()+interval '10 minutes',false,NULL,NULL);
  INSERT INTO public."ContractSignature"(id,"organizationId","signingSessionId","contractId","contractVersionId","contractPartyId","personId","authUserId","documentHash","authenticationMethod","providerReference",evidence)
  VALUES(org||'-signature',org,org||'-session',org||'-contract',org||'-version',org||'-party',person,auth_id,repeat('a',64),'email_otp',org||'-verified','{"destinationHash":"old-email"}');
  SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) INTO history_before FROM public."SigningChallenge" c
    WHERE c.id IN (org||'-verified',org||'-cancelled',org||'-other-person',foreign_org||'-challenge');
  SELECT to_jsonb(s) INTO signature_before FROM public."ContractSignature" s WHERE s.id=org||'-signature';

  UPDATE auth.users SET email_change=next_email WHERE id=auth_id;
  IF (SELECT email FROM public."Person" WHERE id=person) IS DISTINCT FROM old_email THEN RAISE EXCEPTION 'pending_email_changed_profile'; END IF;
  IF EXISTS(SELECT 1 FROM public."SigningChallenge" WHERE id IN (org||'-delivered',org||'-pending') AND "cancelledAt" IS NOT NULL)
    THEN RAISE EXCEPTION 'pending_email_revoked_signing_code'; END IF;
  UPDATE auth.users SET email=next_email,email_change='' WHERE id=auth_id;
  IF (SELECT email FROM public."Person" WHERE id=person) IS DISTINCT FROM next_email OR (SELECT email FROM public."User" WHERE id=actor) IS DISTINCT FROM next_email THEN RAISE EXCEPTION 'verified_email_not_synchronized'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public."Invitation" WHERE id=invite AND "revokedAt" IS NOT NULL) THEN RAISE EXCEPTION 'old_invitation_not_revoked'; END IF;
  IF (SELECT count(*) FROM public."SigningChallenge" WHERE id IN (org||'-delivered',org||'-pending') AND "cancelledAt" IS NOT NULL AND "verifiedAt" IS NULL)<>2
    THEN RAISE EXCEPTION 'old_signing_codes_not_revoked'; END IF;
  IF (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM public."SigningChallenge" c
      WHERE c.id IN (org||'-verified',org||'-cancelled',org||'-other-person',foreign_org||'-challenge')) IS DISTINCT FROM history_before
    THEN RAISE EXCEPTION 'email_change_modified_history_or_foreign_challenge'; END IF;
  IF (SELECT to_jsonb(s) FROM public."ContractSignature" s WHERE s.id=org||'-signature') IS DISTINCT FROM signature_before
    THEN RAISE EXCEPTION 'email_change_modified_signature_evidence'; END IF;
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  IF public.confirm_signing_challenge_delivery(org||'-pending') THEN
    RAISE EXCEPTION 'old_address_pending_delivery_reactivated';
  END IF;
  FOREACH challenge_id IN ARRAY ARRAY[org||'-delivered',org||'-pending'] LOOP
    BEGIN
      PERFORM public.verify_signing_challenge(challenge_id,person,'old-code');
      RAISE EXCEPTION 'old_address_code_still_usable';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM<>'signing_challenge_cancelled' THEN RAISE; END IF;
    END;
  END LOOP;
  IF (SELECT count(*) FROM public."AuditEvent" WHERE "userId"=actor AND action='verified_email_changed')<>1 THEN RAISE EXCEPTION 'verified_email_audit_missing'; END IF;
  UPDATE public."User" SET "staffDeactivatedAt"=now(),"isActive"=false WHERE id=actor;
  UPDATE auth.users SET email=actor||'-final@example.invalid' WHERE id=auth_id;
  IF (SELECT "isActive" FROM public."User" WHERE id=actor) THEN RAISE EXCEPTION 'email_change_reactivated_account'; END IF;
  BEGIN
    UPDATE auth.users SET email=other||'@example.invalid' WHERE id=auth_id;
    RAISE EXCEPTION 'existing_person_identity_taken';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'email_change_conflicts_with_existing_person' THEN RAISE; END IF;
  END;
  IF (SELECT email FROM public."Person" WHERE id=person) IS DISTINCT FROM actor||'-final@example.invalid' THEN RAISE EXCEPTION 'conflict_changed_profile'; END IF;
  IF has_function_privilege('authenticated','public.sync_verified_auth_email_change()','EXECUTE') OR has_function_privilege('anon','public.sync_verified_auth_email_change()','EXECUTE') THEN RAISE EXCEPTION 'email_trigger_exposed'; END IF;
END;
$test$;
ROLLBACK;
