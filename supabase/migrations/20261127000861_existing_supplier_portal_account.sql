BEGIN;

CREATE FUNCTION public.provision_existing_supplier_portal(
  p_organization_id text, p_actor_user_id text, p_supplier_id text, p_auth_user_id uuid, p_email text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $function$
DECLARE
  v_auth auth.users%ROWTYPE;
  v_role_id text;
  v_user_id text := gen_random_uuid()::text;
BEGIN
  PERFORM public.assert_service_role();
  PERFORM 1 FROM public."Supplier"
  WHERE "id" = p_supplier_id AND "organizationId" = p_organization_id AND "isActive"
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'supplier_not_found'; END IF;

  IF EXISTS (SELECT 1 FROM public."User" WHERE "supplierId" = p_supplier_id
         AND "organizationId" = p_organization_id) THEN
    RAISE EXCEPTION 'supplier_portal_already_exists';
  END IF;

  SELECT * INTO v_auth FROM auth.users WHERE id = p_auth_user_id FOR UPDATE;
  IF NOT FOUND OR lower(v_auth.email) IS DISTINCT FROM lower(trim(p_email))
    OR coalesce(v_auth.raw_user_meta_data->>'claim_mode', '') <> 'contractor_invitation'
  THEN
    RAISE EXCEPTION 'contractor_invitation_required';
  END IF;
  SELECT id INTO v_role_id FROM public."Role"
  WHERE slug = 'contractor' AND "organizationId" IS NULL;
  IF v_role_id IS NULL THEN RAISE EXCEPTION 'contractor_role_not_found'; END IF;

  INSERT INTO public."User" (
    "id", "authUserId", "organizationId", email, "supplierId", "emailVerifiedAt", "isActive"
  ) VALUES (
    v_user_id, v_auth.id, p_organization_id, lower(v_auth.email), p_supplier_id,
    v_auth.email_confirmed_at, v_auth.email_confirmed_at IS NOT NULL
  );
  INSERT INTO public."UserRole" ("userId", "roleId") VALUES (v_user_id, v_role_id);
  PERFORM public.write_audit_event(
    p_organization_id, 'supplier_portal_provisioned', 'supplier', p_supplier_id,
    NULL, jsonb_build_object('contractorUserId', v_user_id), 'user', p_actor_user_id
  );
END
$function$;

REVOKE ALL ON FUNCTION public.provision_existing_supplier_portal(text,text,text,uuid,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provision_existing_supplier_portal(text,text,text,uuid,text)
  TO service_role;

COMMIT;
