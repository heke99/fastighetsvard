BEGIN;
DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_actor text := gen_random_uuid()::text;
  v_auth uuid := gen_random_uuid();
  v_rows jsonb;
  v_preview jsonb;
  v_job jsonb;
  v_first text;
  v_run integer;
  contact_id text;
  property_id text;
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

  SELECT jsonb_agg(jsonb_build_object('firstName','Test','lastName','Kontakt','email',v_org||i||'@example.invalid',
    'externalSystem','test','externalCustomerId',i::text) ORDER BY i) INTO v_rows FROM generate_series(1,10) i;
  BEGIN
    PERFORM public.import_contacts_only(v_org,v_actor,v_rows,NULL);
    RAISE EXCEPTION 'missing_contact_permission';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (v_actor || '-role','imports:contacts');
  DELETE FROM public."RolePermission" WHERE "roleId"=v_actor||'-role' AND permission='imports:create';
  v_preview := public.import_contacts_only(v_org,v_actor,v_rows,NULL);
  IF v_preview->>'new' IS DISTINCT FROM '10' OR EXISTS (SELECT FROM public."Person" WHERE "organizationId"=v_org)
    THEN RAISE EXCEPTION 'contact_preview'; END IF;
  BEGIN
    PERFORM public.import_contacts_only(v_org,v_actor,v_rows,repeat('0',64));
    RAISE EXCEPTION 'changed_approval';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  FOR v_run IN 1..3 LOOP
    v_job := public.import_contacts_only(v_org,v_actor,v_rows,v_preview->>'decision');
    IF v_run=1 THEN v_first:=v_job->>'groupId'; END IF;
    IF v_first IS NULL OR v_first IS DISTINCT FROM v_job->>'groupId' OR
      (SELECT count(*) FROM public."Person" WHERE "organizationId"=v_org)<>10 OR
      (SELECT count(*) FROM public."ImportJob" WHERE "organizationId"=v_org)<>1 THEN RAISE EXCEPTION 'replay_changed_rows'; END IF;
  END LOOP;
  IF EXISTS (SELECT FROM public."Contract" WHERE "organizationId"=v_org)
    OR EXISTS (SELECT FROM public."PersonRole" pr JOIN public."Person" p ON p.id=pr."personId" WHERE p."organizationId"=v_org)
    OR EXISTS (SELECT FROM public."User" WHERE "organizationId"=v_org AND id<>v_actor)
    OR EXISTS (SELECT FROM public."Invitation" WHERE "organizationId"=v_org)
    OR EXISTS (SELECT FROM public."OutboxEvent" WHERE "organizationId"=v_org)
    THEN RAISE EXCEPTION 'unexpected_contact_side_effect'; END IF;
  v_preview := public.import_contacts_only(v_org,v_actor,jsonb_set(v_rows,'{0,email}',v_rows->1->'email'),NULL);
  IF v_preview->'conflicts' IS DISTINCT FROM '[1,2]'::jsonb THEN RAISE EXCEPTION 'shared_mail'; END IF;
  v_preview := public.import_contacts_only(v_org,v_actor,jsonb_set(v_rows,'{0,externalCustomerId}','"other"'),NULL);
  IF v_preview->'conflicts' IS DISTINCT FROM '[1]'::jsonb THEN RAISE EXCEPTION 'email_only_match'; END IF;
  INSERT INTO public."RolePermission" ("roleId",permission)
    SELECT v_actor||'-role',permission FROM unnest(array['persons:read','persons:update','properties:read']) permission;
  INSERT INTO public."Property" ("organizationId",name,address,"postalCode",city,"brandId")
    SELECT v_org,'Home','Testgatan 1','12345','Ort',id FROM public."Brand" WHERE "organizationId"=v_org RETURNING id INTO property_id;
  v_rows := jsonb_build_array(jsonb_build_object('firstName','Test','lastName','Kontakt','email',v_org||'auto@example.invalid',
    'externalSystem','test','externalCustomerId','auto','address','Testgatan 1 B lgh 1102','postalCode','12345','city','Ort'));
  v_preview := public.import_contacts_only(v_org,v_actor,v_rows,NULL);
  v_job := public.import_contacts_only(v_org,v_actor,v_rows,v_preview->>'decision');
  select id into strict contact_id from public.admin_property_contacts where "organizationId"=v_org and source='billing' and "propertyId"=property_id;
  if exists(select from public."PersonRole" where "personId"=contact_id) then raise exception 'unconfirmed_role'; end if;
  insert into public."PersonRole" ("personId",role) values(contact_id,'APPLICANT');
  if not public.assign_contact_property(v_org,v_actor,contact_id,null,'none') then raise exception 'clear_failed'; end if;
  if public.assign_contact_property(v_org,v_actor,contact_id,null,property_id) then raise exception 'stale_assignment'; end if;
  perform public.import_contacts_only(v_org,v_actor,v_rows,v_preview->>'decision');
  if not exists(select from public.admin_property_contacts where id=contact_id and "propertyId" is null and choice='none')
    then raise exception 'lost_manual_choice'; end if;
  if not public.assign_contact_property(v_org,v_actor,contact_id,
    (select revision from public.admin_property_contacts where id=contact_id),property_id)
    then raise exception 'reassign_failed'; end if;
  v_rows := jsonb_build_array(jsonb_build_object('firstName','Test','lastName','Kontakt','email',v_org||'direct@example.invalid',
    'externalSystem','test','externalCustomerId','direct','propertyChoice',property_id));
  v_preview := public.import_contacts_only(v_org,v_actor,v_rows,NULL);
  perform public.import_contacts_only(v_org,v_actor,v_rows,v_preview->>'decision');
  if (select count(*) from public.admin_property_contacts where "propertyId"=property_id and source='assigned')<>2
    then raise exception 'assigned_count'; end if;
  if (select count(*) from public."PersonRole" pr join public.admin_property_contacts c on c.id=pr."personId"
      where c."propertyId"=property_id and pr.role='TENANT')<>2 then raise exception 'tenant_role_missing'; end if;
  if not exists(select from public."PersonRole" where "personId"=contact_id and role='APPLICANT') then raise exception 'lost_applicant'; end if;
  if not public.assign_contact_property(v_org,v_actor,contact_id,
    (select revision from public.admin_property_contacts where id=contact_id),'none')
    then raise exception 'unlink_failed'; end if;
  if exists(select from public."PersonRole" where "personId"=contact_id and role='TENANT') then raise exception 'stale_tenant'; end if;
  insert into public."PersonRole" ("personId",role) values(contact_id,'TENANT');
  perform public.assign_contact_property(v_org,v_actor,contact_id,
    (select revision from public.admin_property_contacts where id=contact_id),property_id);
  perform public.assign_contact_property(v_org,v_actor,contact_id,
    (select revision from public.admin_property_contacts where id=contact_id),'auto');
  if (select count(*) from public."PersonRole" where "personId"=contact_id and role in ('TENANT','APPLICANT'))<>2
    then raise exception 'lost_independent_role'; end if;
END;
$test$;
ROLLBACK;
