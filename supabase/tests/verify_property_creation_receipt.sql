BEGIN;

DO $fixture$
DECLARE
  prefix text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
  inactive_auth uuid := gen_random_uuid();
BEGIN
  INSERT INTO public."Organization"(id,name,"legalName")
    VALUES (prefix,'Fastigheter','Fastigheter AB'),(prefix||'-other','Andra fastigheter','Andra Fastigheter AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary")
    VALUES (prefix,'Fastigheter',prefix,'Fastigheter AB',true),
      (prefix||'-other','Andra fastigheter',prefix||'-other','Andra Fastigheter AB',true);
  INSERT INTO auth.users(id,email)
    VALUES (actor_auth,prefix||'@example.invalid'),(inactive_auth,prefix||'-inactive@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId",email,"isActive")
    VALUES (prefix||'-actor',actor_auth,prefix,prefix||'@example.invalid',true),
      (prefix||'-inactive',inactive_auth,prefix,prefix||'-inactive@example.invalid',false);
  PERFORM set_config('test.property_receipt_organization',prefix,true);
END;
$fixture$;

SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);

DO $test$
DECLARE
  organization_id text := current_setting('test.property_receipt_organization');
  actor_id text := organization_id||'-actor';
  operation_id text := gen_random_uuid()::text;
  payload jsonb := '{"name":"Fastighet A","address":"Testgatan 1","city":"Teststad","postalCode":"592 30","municipality":"Testkommun","energyClass":"F","emergencyPhone":"0701234567","publiclyListed":true}';
  original_edit jsonb := '{"name":"Fastighet A","address":"Testgatan 1","city":"Teststad","publiclyListed":true}';
  first_receipt jsonb;
  next_receipt jsonb;
  property_id text;
  current_version timestamp;
BEGIN
  first_receipt := public.create_admin_property_once(organization_id,actor_id,operation_id,payload);
  property_id := first_receipt->>'id';
  IF property_id IS NULL OR first_receipt IS DISTINCT FROM jsonb_build_object('id',property_id) THEN
    RAISE EXCEPTION 'missing_or_oversized_property_receipt';
  END IF;
  IF public.create_admin_property_once(organization_id,actor_id,operation_id,payload) IS DISTINCT FROM first_receipt THEN
    RAISE EXCEPTION 'property_receipt_not_replayed';
  END IF;
  IF (SELECT count(*) FROM public."Property" WHERE "organizationId"=organization_id)<>1
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=property_id AND action='create')<>1 THEN
    RAISE EXCEPTION 'property_replay_duplicated_or_lost_receipt';
  END IF;
  PERFORM set_config('test.property_receipt_operation',operation_id,true);
  PERFORM set_config('test.property_receipt_response',first_receipt::text,true);
  BEGIN
    PERFORM public.create_admin_property_once(organization_id,actor_id,operation_id,payload||'{"energyClass":"B"}');
    RAISE EXCEPTION 'changed_property_attempt_accepted';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM <> 'idempotency_key_reused_with_different_request' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.create_admin_property_once(organization_id||'-other',actor_id,operation_id,payload);
    RAISE EXCEPTION 'cross_organization_property_attempt_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.create_admin_property_once(organization_id,organization_id||'-inactive',operation_id,payload);
    RAISE EXCEPTION 'inactive_property_actor_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.create_admin_property_once(organization_id,actor_id,gen_random_uuid()::text,payload||'{"name":"   "}');
    RAISE EXCEPTION 'blank_property_name_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  next_receipt := public.create_admin_property_once(organization_id,actor_id,gen_random_uuid()::text,payload||'{"name":"Fastighet B"}');
  IF next_receipt->>'id' IS NULL OR next_receipt=first_receipt THEN
    RAISE EXCEPTION 'separate_property_at_same_address_missing';
  END IF;
  PERFORM set_config('test.property_receipt_separate_property',next_receipt->>'id',true);

  SELECT "updatedAt" INTO current_version FROM public."Property" WHERE id=property_id;
  PERFORM public.edit_listing_record_versioned(organization_id,actor_id,'property',property_id,
    original_edit||jsonb_build_object('expectedUpdatedAt',current_version));
  IF NOT EXISTS (SELECT 1 FROM public."Property" WHERE id=property_id AND "postalCode"='592 30'
    AND municipality='Testkommun' AND "energyClass"='F' AND "emergencyPhone"='0701234567') THEN
    RAISE EXCEPTION 'older_property_editor_erased_optional_metadata';
  END IF;
  SELECT "updatedAt" INTO current_version FROM public."Property" WHERE id=property_id;
  PERFORM public.edit_listing_record_versioned(organization_id,actor_id,'property',property_id,
    original_edit||jsonb_build_object('expectedUpdatedAt',current_version,'postalCode','592 31',
      'municipality','Ny kommun','energyClass','C','emergencyPhone',NULL));
  IF NOT EXISTS (SELECT 1 FROM public."Property" WHERE id=property_id AND "postalCode"='592 31' AND "energyClass"='C'
    AND municipality='Ny kommun' AND "emergencyPhone" IS NULL)
    OR NOT EXISTS (SELECT 1 FROM public."AuditEvent" WHERE "entityId"=property_id AND action='update'
      AND "before"->>'postalCode'='592 30' AND "after"->>'postalCode'='592 31') THEN
    RAISE EXCEPTION 'property_metadata_edit_not_applied_atomically';
  END IF;
  BEGIN
    PERFORM public.edit_listing_record_versioned(organization_id,actor_id,'property',property_id,
      original_edit||'{"expectedUpdatedAt":"2000-01-01T00:00:00","postalCode":"000 00"}');
    RAISE EXCEPTION 'stale_property_metadata_edit_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
END;
$test$;

RESET ROLE;

DO $persisted$
DECLARE organization_id text := current_setting('test.property_receipt_organization');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public."OperationIdempotency" WHERE "organizationId"=organization_id
    AND "actorId"=organization_id||'-actor' AND "idempotencyKey"=current_setting('test.property_receipt_operation')
    AND operation='admin_property_create' AND status='COMPLETED'
    AND "responseBody"=current_setting('test.property_receipt_response')::jsonb) THEN
    RAISE EXCEPTION 'property_receipt_missing_from_storage';
  END IF;
END;
$persisted$;

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);

DO $catalog$
DECLARE property_id text := current_setting('test.property_receipt_response')::jsonb->>'id';
BEGIN
  IF (SELECT count(*) FROM public.public_property_catalog WHERE id IN
    (property_id,current_setting('test.property_receipt_separate_property')))<>2
    OR NOT EXISTS (SELECT 1 FROM public.public_property_catalog WHERE id=property_id AND "postalCode"='592 31' AND "energyClass"='C') THEN
    RAISE EXCEPTION 'property_metadata_missing_from_public_catalog';
  END IF;
END;
$catalog$;

RESET ROLE;
ROLLBACK;
