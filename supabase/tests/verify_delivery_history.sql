BEGIN;
DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_actor text := gen_random_uuid()::text;
  v_auth uuid := gen_random_uuid();
  v_rows jsonb;
  v_provider uuid := gen_random_uuid();
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (v_org,'Synthetic import','Synthetic import');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES (v_org,'Synthetic import',v_org,'Synthetic import',true);
  INSERT INTO auth.users (id,email,raw_user_meta_data) VALUES (v_auth,v_auth::text || '@example.invalid','{"claim_mode":"invitation"}');
  INSERT INTO public."User" (id,"authUserId","organizationId",email,"emailVerifiedAt") VALUES (v_actor,v_auth,v_org,v_auth::text || '@example.invalid',now());
  INSERT INTO public."Role" (id,"organizationId",name,slug) VALUES (v_actor || '-role',v_org,'Import operator','import-operator');
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (v_actor || '-role','imports:create');
  INSERT INTO public."UserRole" ("userId","roleId") VALUES (v_actor,v_actor || '-role');
  BEGIN
    PERFORM public.portal_delivery_history(v_org,v_actor,0,10);
    RAISE EXCEPTION 'unauthorized_history';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public."Role" SET slug='superadmin',"isSystem"=true WHERE id=v_actor||'-role';
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (v_actor || '-role','*');
  INSERT INTO public."OutboxEvent" (id,"organizationId","eventType","aggregateType","aggregateId",payload,"idempotencyKey",status,"completedAt")
  VALUES (v_org,v_org,'portal.mail.message','Message',v_org,jsonb_build_object('providerId',v_provider,
    'personId','private-ref','frozenEmail','private-body','providerStatus','accepted','deliveryOutcome','sent'),v_org,'COMPLETED',now());
  v_rows:=public.portal_delivery_history(v_org,v_actor,0,10);
  IF v_rows->>'total' IS DISTINCT FROM '1' OR v_rows::text LIKE '%private-%' OR v_rows#>>'{items,0,status}' IS DISTINCT FROM 'accepted'
    THEN RAISE EXCEPTION 'history_privacy_or_acceptance'; END IF;
  PERFORM public.record_portal_mail_event(v_provider,'delivered',now(),'first');
  PERFORM public.record_portal_mail_event(v_provider,'sent',now()-interval '10 seconds','older');
  PERFORM public.record_portal_mail_event(v_provider,'delivered',now(),'duplicate');
  PERFORM public.record_portal_mail_event(v_provider,'bounced',now(),'bounce');
  IF public.record_portal_mail_event(gen_random_uuid(),'sent',now(),'unknown') THEN RAISE EXCEPTION 'unknown'; END IF;
  v_rows:=public.portal_delivery_history(v_org,v_actor,0,10);
  IF v_rows#>>'{items,0,status}' IS DISTINCT FROM 'bounced' OR jsonb_array_length(v_rows#>'{items,0,events}')<>3
    OR v_rows#>>'{items,0,events,0,kind}' IS DISTINCT FROM 'sent' OR v_rows::text LIKE '%duplicate%'
    OR public.portal_delivery_history(v_org,v_actor,10,10)->'items' IS DISTINCT FROM '[]'::jsonb
    THEN RAISE EXCEPTION 'delivery_history'; END IF;
  BEGIN
    PERFORM public.portal_delivery_history(v_org||'-other',v_actor,0,10);
    RAISE EXCEPTION 'cross_organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END;
$test$;
ROLLBACK;
