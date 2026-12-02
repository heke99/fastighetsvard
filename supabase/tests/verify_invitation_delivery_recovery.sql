BEGIN;

DO $test$
DECLARE
  v_prefix text := gen_random_uuid()::text;
  v_org text := v_prefix || '-org';
  v_person text := v_prefix || '-person';
  v_old text := v_prefix || '-old';
  v_op uuid := gen_random_uuid();
  v_token_hash text := repeat('a',32) || replace(v_prefix,'-','');
  v_first jsonb;
  v_next jsonb;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (v_org, 'Delivery test', 'Delivery test AB');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName", email)
  VALUES (v_person, v_org, 'Synthetic', 'Tenant', v_prefix || '@example.test');
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM public.create_person_invitation(v_org,v_person,v_old,(CURRENT_TIMESTAMP+interval '1 day')::timestamp);
  v_first:=public.prepare_person_invitation_delivery(v_org,v_person,NULL,v_op,'https://example.test');
  v_next:=public.prepare_person_invitation_delivery(v_org,v_person,NULL,gen_random_uuid(),'https://changed.example.test');
  IF v_first IS DISTINCT FROM v_next OR v_first->>'confirmed' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'retry changed pending request or origin';
  END IF;
  EXECUTE 'RESET ROLE';

  IF NOT EXISTS(SELECT 1 FROM public."Invitation" WHERE "tokenHash"=v_old AND "revokedAt" IS NULL)
    OR EXISTS(SELECT 1 FROM public."Invitation" WHERE "tokenHash"=v_token_hash) THEN
    RAISE EXCEPTION 'preparation affected the active invitation';
  END IF;
  EXECUTE 'SET LOCAL ROLE service_role';
  IF NOT public.reserve_invitation_auth_creation(v_old) THEN RAISE EXCEPTION 'active invitation could not reserve Auth'; END IF;
  BEGIN
    PERFORM public.confirm_person_invitation_delivery(v_org,v_person,v_op,v_token_hash);
    RAISE EXCEPTION 'replacement interrupted active Auth creation';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  EXECUTE 'RESET ROLE';
  IF NOT EXISTS(SELECT 1 FROM public."Invitation" WHERE "tokenHash"=v_old AND "revokedAt" IS NULL) THEN
    RAISE EXCEPTION 'failed replacement revoked old invitation';
  END IF;
  UPDATE public."Invitation" SET "authStartedAt"=CURRENT_TIMESTAMP-interval '11 minutes' WHERE "tokenHash"=v_old;
  EXECUTE 'SET LOCAL ROLE service_role';
  IF public.confirm_person_invitation_delivery(v_org,v_person,v_op,v_token_hash)->>'confirmed' IS DISTINCT FROM 'true'
    OR public.confirm_person_invitation_delivery(v_org,v_person,v_op,v_token_hash)->>'confirmed' IS DISTINCT FROM 'true'
    OR public.prepare_person_invitation_delivery(v_org,v_person,NULL,v_op,'https://changed.example.test')->>'confirmed' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'provider acceptance or confirmation replay was not durable';
  END IF;
  EXECUTE 'RESET ROLE';
  IF NOT EXISTS(SELECT 1 FROM public."Invitation" WHERE "tokenHash"=v_old AND "revokedAt" IS NOT NULL)
    OR NOT EXISTS(SELECT 1 FROM public."Invitation" WHERE "tokenHash"=v_token_hash AND "revokedAt" IS NULL)
    OR (SELECT count(*) FROM public."Invitation" WHERE "personId"=v_person) <> 2 THEN
    RAISE EXCEPTION 'replacement not atomic or duplicated';
  END IF;

  EXECUTE 'SET LOCAL ROLE service_role';
  v_op := gen_random_uuid();
  PERFORM public.prepare_person_invitation_delivery(v_org,v_person,NULL,v_op,'https://example.test');
  EXECUTE 'RESET ROLE';
  UPDATE public."Person" SET email=v_prefix||'-changed@example.test' WHERE id=v_person;
  EXECUTE 'SET LOCAL ROLE service_role';
  BEGIN
    PERFORM public.confirm_person_invitation_delivery(v_org,v_person,v_op,repeat('b',64));
    RAISE EXCEPTION 'delivery to stale address accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
END;
$test$;

ROLLBACK;
