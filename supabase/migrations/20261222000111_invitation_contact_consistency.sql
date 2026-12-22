BEGIN;

-- Separate, explicit action. Never replace an address, alter account identity,
-- authorize an invitation or touch another organization's person.
CREATE OR REPLACE FUNCTION public.confirm_missing_tenant_email(
  p_organization_id text, p_actor_user_id text, p_person_id text, p_email text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_email text := lower(btrim(p_email));
  v_current text;
BEGIN
  PERFORM public.assert_service_role();
  IF NOT EXISTS (
    SELECT 1 FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId"=u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id=ur."roleId" AND (r."organizationId" IS NULL OR r."organizationId"=p_organization_id)
    JOIN public."RolePermission" rp ON rp."roleId"=r.id
    WHERE u."organizationId"=p_organization_id AND u.id=p_actor_user_id AND u."isActive"
      AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL
      AND rp.permission IN ('*','persons:*','persons:update')
  ) THEN RAISE EXCEPTION 'person_update_permission_denied' USING ERRCODE='42501'; END IF;
  IF v_email IS NULL OR length(v_email)>254 OR v_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('tenant-import:' || p_organization_id, 0));
  SELECT lower(NULLIF(btrim(p.email),'')) INTO v_current FROM public."Person" p
    WHERE p.id=p_person_id AND p."organizationId"=p_organization_id
      AND NOT p."protectedIdentity" AND p."gdprAnonymizedAt" IS NULL
      AND (EXISTS (SELECT 1 FROM public."PersonRole" pr WHERE pr."personId"=p.id AND pr.role='TENANT')
        OR EXISTS (SELECT 1 FROM public."ContractParty" party JOIN public."Contract" c ON c.id=party."contractId"
          WHERE party."personId"=p.id AND c."organizationId"=p_organization_id
            AND party.role IN ('TENANT','CO_TENANT') AND public.current_tenancy(c)))
    FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF v_current IS NOT NULL THEN RETURN v_current=v_email; END IF;
  IF EXISTS (SELECT 1 FROM public."User" WHERE "organizationId"=p_organization_id
       AND ("personId"=p_person_id OR lower(btrim(email))=v_email))
    OR EXISTS (SELECT 1 FROM public."Person" WHERE "organizationId"=p_organization_id AND lower(btrim(email))=v_email)
    OR EXISTS (SELECT 1 FROM public."Invitation" WHERE "organizationId"=p_organization_id AND "personId"=p_person_id
       AND "acceptedAt" IS NULL AND "revokedAt" IS NULL AND "lockedAt" IS NULL AND "expiresAt">CURRENT_TIMESTAMP)
    OR EXISTS (SELECT 1 FROM auth.users WHERE raw_app_meta_data->>'faddebo_invitation_person_id'=p_person_id
         AND raw_app_meta_data->>'faddebo_invitation_org_id'=p_organization_id)
    THEN RETURN false; END IF;
  UPDATE public."Person" SET email=v_email WHERE id=p_person_id AND "organizationId"=p_organization_id;
  PERFORM public.write_audit_event(p_organization_id, 'confirm_missing_tenant_email', 'person', p_person_id,
    NULL, jsonb_build_object('addressAdded',true), 'user', p_actor_user_id, NULL);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.confirm_missing_tenant_email(text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_missing_tenant_email(text,text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_person_invitation_delivery(
  p_organization_id text, p_person_id text, p_actor_user_id text, p_operation_id uuid, p_app_origin text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $function$
DECLARE
  v_email text;
  v_delivery public."InvitationDelivery"%ROWTYPE;
BEGIN
  PERFORM public.assert_service_role();
  SELECT lower(nullif(btrim(email), '')) INTO v_email FROM public."Person"
  WHERE id = p_person_id AND "organizationId" = p_organization_id FOR UPDATE;
  IF v_email IS NULL THEN RAISE EXCEPTION 'person_email_missing' USING ERRCODE='22023'; END IF;

  SELECT * INTO v_delivery FROM public."InvitationDelivery" WHERE id = p_operation_id;
  IF FOUND THEN
    IF v_delivery."organizationId" <> p_organization_id OR v_delivery."personId" <> p_person_id THEN
      RAISE EXCEPTION 'invitation_delivery_conflict' USING ERRCODE='PT409';
    END IF;
    IF v_delivery."invitationId" IS NOT NULL THEN
      RETURN jsonb_build_object('id',v_delivery.id,'email',v_delivery.email,'appOrigin',v_delivery."appOrigin",'confirmed',true,
        'invitation', (SELECT jsonb_build_object('acceptedAt', i."acceptedAt", 'revokedAt', i."revokedAt",
          'lockedAt', i."lockedAt", 'expiresAt', i."expiresAt") FROM public."Invitation" i
          WHERE i.id=v_delivery."invitationId" AND i."organizationId"=p_organization_id AND i."personId"=p_person_id));
    END IF;
    IF v_delivery."closedAt" IS NOT NULL OR v_delivery.email <> v_email OR v_delivery."createdAt" <= CURRENT_TIMESTAMP - interval '23 hours' THEN
      RAISE EXCEPTION 'invitation_delivery_expired' USING ERRCODE='PT409';
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public."User" WHERE "organizationId"=p_organization_id AND "personId"=p_person_id)
    OR EXISTS (SELECT 1 FROM auth.users WHERE raw_app_meta_data->>'faddebo_invitation_person_id'=p_person_id
      AND raw_app_meta_data->>'faddebo_invitation_org_id'=p_organization_id AND lower(btrim(email))=v_email) THEN
    RAISE EXCEPTION 'person_already_has_account' USING ERRCODE='PT409';
  END IF;
  IF p_app_origin IS NULL OR length(p_app_origin)>500 OR p_app_origin !~ '^https?://[^[:space:]]+$' THEN
    RAISE EXCEPTION 'invalid_invitation_origin' USING ERRCODE='22023';
  END IF;

  UPDATE public."InvitationDelivery" SET "closedAt"=CURRENT_TIMESTAMP
  WHERE "organizationId"=p_organization_id AND "personId"=p_person_id AND "closedAt" IS NULL
    AND (email<>v_email OR "createdAt" <= CURRENT_TIMESTAMP - interval '23 hours');
  SELECT * INTO v_delivery FROM public."InvitationDelivery"
  WHERE "organizationId"=p_organization_id AND "personId"=p_person_id AND "closedAt" IS NULL;
  IF NOT FOUND THEN
    INSERT INTO public."InvitationDelivery" (id,"organizationId","personId","actorUserId",email,"appOrigin")
    VALUES (p_operation_id,p_organization_id,p_person_id,p_actor_user_id,v_email,p_app_origin)
    RETURNING * INTO v_delivery;
  END IF;
  RETURN jsonb_build_object('id',v_delivery.id,'email',v_delivery.email,'appOrigin',v_delivery."appOrigin",'confirmed',false);
END;
$function$;

COMMIT;
