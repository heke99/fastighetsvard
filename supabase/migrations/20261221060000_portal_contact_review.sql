BEGIN;

-- Use the six displayed fields as the version, independent of other Person updates.
-- A retransmission of an already saved edit must not add another audit row.
CREATE FUNCTION public.update_my_contact_profile(p_person_id text, p_expected jsonb, p_changes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_person text := public.current_app_person_id();
  v_org text := public.current_app_organization_id();
  v_actor text := public.current_app_user_id();
  v_before jsonb;
  v_after jsonb;
  v_changed text[];
BEGIN
  IF v_person IS NULL OR v_person IS DISTINCT FROM p_person_id OR v_org IS NULL OR v_actor IS NULL THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501';
  END IF;
  SELECT jsonb_build_object('firstName',coalesce("firstName",''),'lastName',coalesce("lastName",''),
    'phone',coalesce(phone,''),'address',coalesce(address,''),'postalCode',coalesce("postalCode",''),'city',coalesce(city,''))
    INTO v_before FROM public."Person" WHERE id=v_person AND "organizationId"=v_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'person_not_found' USING ERRCODE='P0002'; END IF;
  IF jsonb_typeof(p_expected) IS DISTINCT FROM 'object' OR jsonb_typeof(p_changes) IS DISTINCT FROM 'object'
    OR NOT p_expected ?& ARRAY['firstName','lastName','phone','address','postalCode','city']
    OR EXISTS (SELECT 1 FROM jsonb_each(p_expected || p_changes) WHERE NOT (v_before ? key) OR jsonb_typeof(value) <> 'string') THEN
    RAISE EXCEPTION 'invalid_profile' USING ERRCODE='22023';
  END IF;

  v_after := p_expected || p_changes;
  IF v_before = v_after THEN RETURN jsonb_build_object('profile',v_before,'conflict',false); END IF;
  IF v_before <> p_expected THEN
    SELECT array_agg(key ORDER BY key) INTO v_changed FROM jsonb_each(v_before) WHERE value IS DISTINCT FROM (p_expected->key);
    RETURN jsonb_build_object('profile',v_before,'conflict',true,'changed',v_changed);
  END IF;
  IF length(btrim(v_after->>'firstName')) NOT BETWEEN 1 AND 100 OR length(btrim(v_after->>'lastName')) NOT BETWEEN 1 AND 100
    OR length(v_after->>'phone') > 30 OR length(v_after->>'address') > 200 OR length(v_after->>'postalCode') > 10
    OR length(v_after->>'city') > 100 OR EXISTS(SELECT 1 FROM jsonb_each_text(p_changes) WHERE btrim(value) <> value) THEN
    RAISE EXCEPTION 'invalid_profile' USING ERRCODE='22023';
  END IF;
  UPDATE public."Person" SET "firstName"=v_after->>'firstName', "lastName"=v_after->>'lastName',
    phone=NULLIF(v_after->>'phone',''), address=NULLIF(v_after->>'address',''),
    "postalCode"=NULLIF(v_after->>'postalCode',''), city=NULLIF(v_after->>'city','')
    WHERE id=v_person AND "organizationId"=v_org;
  SELECT array_agg(key ORDER BY key) INTO v_changed FROM jsonb_each(v_before) WHERE value IS DISTINCT FROM (v_after->key);
  INSERT INTO public."AuditEvent" ("organizationId","userId","actorType","actorId",action,"entityType","entityId","after")
    VALUES (v_org,v_actor,'person',v_person,'profile_updated','person',v_person,jsonb_build_object('fields',v_changed));
  RETURN jsonb_build_object('profile',v_after,'conflict',false);
END;
$function$;
REVOKE ALL ON FUNCTION public.update_my_contact_profile(text,jsonb,jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.update_my_contact_profile(text,jsonb,jsonb) TO authenticated;
REVOKE UPDATE ON public."Person" FROM authenticated;

DROP FUNCTION public.set_my_optional_notifications(boolean);
CREATE FUNCTION public.set_my_optional_notifications(p_enabled boolean, p_expected boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
  v_person_id text := public.current_app_person_id();
  v_org_id text := public.current_app_organization_id();
  v_user_id text := public.current_app_user_id();
  v_previous boolean;
BEGIN
  IF v_person_id IS NULL OR v_org_id IS NULL OR v_user_id IS NULL OR p_enabled IS NULL THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT "optionalNotificationsEnabled" INTO v_previous FROM public."Person"
    WHERE id = v_person_id AND "organizationId" = v_org_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'person_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_previous IS DISTINCT FROM p_enabled AND p_expected IS DISTINCT FROM v_previous THEN
    RAISE EXCEPTION 'notification_preference_changed' USING ERRCODE='PT409';
  END IF;
  IF v_previous IS DISTINCT FROM p_enabled THEN
    UPDATE public."Person" SET "optionalNotificationsEnabled" = p_enabled WHERE id = v_person_id;
    INSERT INTO public."AuditEvent" ("organizationId", "userId", "actorType", "actorId", action, "entityType", "entityId", "before", "after")
      VALUES (v_org_id, v_user_id, 'person', v_person_id, 'optional_notifications_updated', 'person', v_person_id,
        jsonb_build_object('optionalNotificationsEnabled', v_previous), jsonb_build_object('optionalNotificationsEnabled', p_enabled));
  END IF;
  RETURN p_enabled;
END;
$function$;
REVOKE ALL ON FUNCTION public.set_my_optional_notifications(boolean,boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.set_my_optional_notifications(boolean,boolean) TO authenticated;

COMMIT;
