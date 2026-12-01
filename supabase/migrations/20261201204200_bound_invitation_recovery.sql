BEGIN;

CREATE FUNCTION public.pending_invitation_auth_user(p_token_hash text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT a.id
  FROM public."Invitation" i
  JOIN public."Person" p ON p.id = i."personId" AND p."organizationId" = i."organizationId"
  JOIN auth.users a ON lower(btrim(a.email)) = lower(btrim(i.email))
    AND a.email_confirmed_at IS NOT NULL
    AND a.raw_app_meta_data->>'faddebo_invitation_id' = i.id
    AND a.raw_app_meta_data->>'faddebo_invitation_person_id' = i."personId"
    AND a.raw_app_meta_data->>'faddebo_invitation_org_id' = i."organizationId"
  WHERE COALESCE(auth.role(), '') = 'service_role'
    AND i."tokenHash" = p_token_hash
    AND i."acceptedAt" IS NULL AND i."revokedAt" IS NULL AND i."lockedAt" IS NULL
    AND i."claimAttempts" < 8 AND i."expiresAt" > CURRENT_TIMESTAMP
    AND lower(btrim(p.email)) = lower(btrim(i.email))
    AND NOT EXISTS (SELECT 1 FROM public."User" u WHERE u."authUserId" = a.id);
$function$;

CREATE FUNCTION public.claim_bound_invitation(p_token_hash text, p_auth_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service_role_required' USING ERRCODE = '42501';
  END IF;
  IF p_auth_user_id IS NULL OR public.pending_invitation_auth_user(p_token_hash) IS DISTINCT FROM p_auth_user_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invitation_email_mismatch');
  END IF;
  RETURN public.claim_invitation(p_token_hash, p_auth_user_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.pending_invitation_auth_user(text), public.claim_bound_invitation(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pending_invitation_auth_user(text), public.claim_bound_invitation(text, uuid)
  TO service_role;
COMMIT;
