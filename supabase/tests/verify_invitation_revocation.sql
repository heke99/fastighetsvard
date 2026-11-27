-- Run against an isolated test database; the fixtures are rolled back.
BEGIN;

DO $test$
DECLARE
  v_prefix text := gen_random_uuid()::text;
  v_org text := v_prefix || '-org';
  v_resend_person text := v_prefix || '-resend';
  v_email_person text := v_prefix || '-changed-email';
  v_resend_email text := v_prefix || '-resend@example.test';
  v_old_email text := v_prefix || '-old@example.test';
  v_new_email text := v_prefix || '-new@example.test';
  v_resend_auth uuid := gen_random_uuid();
  v_old_auth uuid := gen_random_uuid();
  v_new_auth uuid := gen_random_uuid();
  v_expires timestamp := CURRENT_TIMESTAMP + interval '14 days';
  v_claim jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (v_org, 'Invitation test', 'Invitation test AB');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName", email)
  VALUES (v_resend_person, v_org, 'Test', 'Omskick', v_resend_email),
         (v_email_person, v_org, 'Test', 'E-postbyte', v_old_email);
  INSERT INTO public."PersonRole" ("personId", role)
  VALUES (v_resend_person, 'TENANT'), (v_email_person, 'TENANT');

  PERFORM public.create_person_invitation(v_org, v_resend_person, v_prefix || '-first', v_expires);
  PERFORM public.create_person_invitation(v_org, v_resend_person, v_prefix || '-replacement', v_expires);
  PERFORM public.create_person_invitation(v_org, v_email_person, v_prefix || '-old-address', v_expires);

  UPDATE public."Person" SET email = v_new_email WHERE id = v_email_person;
  UPDATE public."Person" SET email = v_old_email WHERE id = v_email_person;
  IF NOT EXISTS (
    SELECT 1 FROM public."Invitation" WHERE "tokenHash" = v_prefix || '-old-address' AND "revokedAt" IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'restoring the previous email reactivated the old invitation';
  END IF;
  UPDATE public."Person" SET email = v_new_email WHERE id = v_email_person;
  PERFORM public.create_person_invitation(v_org, v_email_person, v_prefix || '-new-address', v_expires);
  -- Normalizing the same mailbox does not require a new invitation.
  UPDATE public."Person" SET email = UPPER(v_new_email) WHERE id = v_email_person;

  INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  VALUES (v_resend_auth, v_resend_email, CURRENT_TIMESTAMP, '{"claim_mode":"invitation"}'),
         (v_old_auth, v_old_email, CURRENT_TIMESTAMP, '{"claim_mode":"invitation"}'),
         (v_new_auth, v_new_email, CURRENT_TIMESTAMP, '{"claim_mode":"invitation"}');

  IF public.claim_invitation(v_prefix || '-first', v_resend_auth)->>'error' IS DISTINCT FROM 'invitation_revoked' THEN
    RAISE EXCEPTION 'superseded invitation remains claimable';
  END IF;
  IF public.claim_invitation(v_prefix || '-old-address', v_old_auth)->>'error' IS DISTINCT FROM 'invitation_revoked' THEN
    RAISE EXCEPTION 'invitation to the old email remains claimable';
  END IF;

  v_claim := public.claim_invitation(v_prefix || '-replacement', v_resend_auth);
  IF v_claim->>'ok' IS DISTINCT FROM 'true' OR v_claim->>'personId' IS DISTINCT FROM v_resend_person THEN
    RAISE EXCEPTION 'replacement invitation failed to claim: %', v_claim;
  END IF;
  v_claim := public.claim_invitation(v_prefix || '-new-address', v_new_auth);
  IF v_claim->>'ok' IS DISTINCT FROM 'true' OR v_claim->>'personId' IS DISTINCT FROM v_email_person THEN
    RAISE EXCEPTION 'invitation to the corrected address failed to claim: %', v_claim;
  END IF;
  IF public.claim_invitation(v_prefix || '-new-address', v_new_auth)->>'error' IS DISTINCT FROM 'invitation_already_used' THEN
    RAISE EXCEPTION 'accepted invitation can be reused';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public."User" u
    JOIN public."PersonRole" pr ON pr."personId" = u."personId"
    WHERE u."authUserId" = v_new_auth AND u."personId" = v_email_person
      AND u."organizationId" = v_org AND u."isActive" AND pr.role = 'TENANT'
  ) THEN
    RAISE EXCEPTION 'claim did not preserve the tenant association';
  END IF;
END;
$test$;

ROLLBACK;
