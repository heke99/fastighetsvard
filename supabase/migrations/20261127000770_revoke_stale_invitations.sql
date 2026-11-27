-- Tenant invitations belong to the person's current normalized email.
-- Keep history and allow at most one pending invitation at a time.
BEGIN;

ALTER TABLE public."Invitation" ADD COLUMN "revokedAt" timestamp(3);

WITH ranked AS (
  SELECT i.id, row_number() OVER (
    PARTITION BY i."organizationId", i."personId" ORDER BY i."createdAt" DESC, i.id DESC
  ) AS rank,
  lower(nullif(btrim(p.email), '')) IS DISTINCT FROM lower(nullif(btrim(i.email), '')) AS address_changed
  FROM public."Invitation" i
  LEFT JOIN public."Person" p ON p.id = i."personId" AND p."organizationId" = i."organizationId"
)
UPDATE public."Invitation" i
SET "revokedAt" = CURRENT_TIMESTAMP
FROM ranked
WHERE i.id = ranked.id AND i."acceptedAt" IS NULL
  AND (ranked.rank > 1 OR ranked.address_changed);

CREATE UNIQUE INDEX "Invitation_one_pending_per_person"
ON public."Invitation" ("organizationId", "personId")
WHERE "acceptedAt" IS NULL AND "revokedAt" IS NULL;

CREATE FUNCTION public.revoke_invitations_on_email_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF lower(nullif(btrim(OLD.email), '')) IS DISTINCT FROM lower(nullif(btrim(NEW.email), '')) THEN
    UPDATE public."Invitation"
    SET "revokedAt" = CURRENT_TIMESTAMP
    WHERE "personId" = NEW.id AND "organizationId" = NEW."organizationId"
      AND "acceptedAt" IS NULL AND "revokedAt" IS NULL;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.revoke_invitations_on_email_change() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER "Person_revoke_invitations_on_email_change"
AFTER UPDATE OF email ON public."Person"
FOR EACH ROW EXECUTE FUNCTION public.revoke_invitations_on_email_change();

CREATE OR REPLACE FUNCTION public.create_person_invitation(
  p_organization_id text,
  p_person_id text,
  p_token_hash text,
  p_expires_at timestamp without time zone,
  p_actor_user_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_person public."Person"%ROWTYPE;
  v_invitation_id text := gen_random_uuid()::text;
BEGIN
  PERFORM public.assert_service_role();
  SELECT * INTO v_person
  FROM public."Person"
  WHERE id = p_person_id AND "organizationId" = p_organization_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'person_not_found'; END IF;
  IF nullif(trim(v_person.email), '') IS NULL THEN RAISE EXCEPTION 'person_email_missing'; END IF;
  IF EXISTS (
    SELECT 1 FROM public."User"
    WHERE "organizationId" = p_organization_id AND "personId" = p_person_id
  ) THEN
    RAISE EXCEPTION 'person_already_has_account';
  END IF;

  UPDATE public."Invitation"
  SET "revokedAt" = CURRENT_TIMESTAMP
  WHERE "personId" = p_person_id AND "organizationId" = p_organization_id
    AND "acceptedAt" IS NULL AND "revokedAt" IS NULL;

  INSERT INTO public."Invitation" (
    id, "organizationId", "personId", email, "tokenHash", "expiresAt"
  ) VALUES (
    v_invitation_id, p_organization_id, p_person_id, lower(btrim(v_person.email)),
    p_token_hash, p_expires_at
  );
  INSERT INTO public."AuditEvent" (
    id, "organizationId", "userId", "actorType", "actorId", action,
    "entityType", "entityId", after
  ) VALUES (
    gen_random_uuid()::text, p_organization_id, p_actor_user_id,
    CASE WHEN p_actor_user_id IS NULL THEN 'system' ELSE 'user' END,
    p_actor_user_id, 'invitation_created', 'invitation', v_invitation_id,
    jsonb_build_object('personId', p_person_id, 'email', lower(btrim(v_person.email)))
  );
  RETURN jsonb_build_object(
    'id', v_invitation_id,
    'email', lower(btrim(v_person.email)),
    'personId', p_person_id,
    'expiresAt', p_expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_person_invitation(text,text,text,timestamp without time zone,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_person_invitation(text,text,text,timestamp without time zone,text) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_invitation(
  p_token_hash text,
  p_auth_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_invitation public."Invitation"%ROWTYPE;
  v_auth auth.users%ROWTYPE;
  v_current_email text;
  v_user_id text := gen_random_uuid()::text;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service_role_required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_invitation
  FROM public."Invitation"
  WHERE "tokenHash" = p_token_hash;

  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invitation_not_found'); END IF;

  -- Issuance and email updates lock Person before changing invitations.
  -- Take the same locks in the same order and re-read after waiting.
  SELECT lower(nullif(btrim(email), '')) INTO v_current_email
  FROM public."Person"
  WHERE id = v_invitation."personId" AND "organizationId" = v_invitation."organizationId"
  FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invitation_not_found'); END IF;

  SELECT * INTO v_invitation
  FROM public."Invitation" i
  WHERE i."tokenHash" = p_token_hash
    AND i."personId" = v_invitation."personId"
    AND i."organizationId" = v_invitation."organizationId"
  FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'invitation_not_found'); END IF;
  IF v_invitation."acceptedAt" IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invitation_already_used');
  END IF;
  IF v_invitation."revokedAt" IS NOT NULL OR v_current_email IS NULL
     OR v_current_email IS DISTINCT FROM lower(nullif(btrim(v_invitation.email), '')) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invitation_revoked');
  END IF;
  IF v_invitation."expiresAt" <= CURRENT_TIMESTAMP THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invitation_expired');
  END IF;
  IF v_invitation."lockedAt" IS NOT NULL OR v_invitation."claimAttempts" >= 8 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invitation_locked');
  END IF;

  UPDATE public."Invitation"
  SET "claimAttempts" = "claimAttempts" + 1,
      "lastAttemptAt" = CURRENT_TIMESTAMP,
      "lockedAt" = CASE WHEN "claimAttempts" + 1 >= 8 THEN CURRENT_TIMESTAMP ELSE "lockedAt" END
  WHERE "id" = v_invitation."id"
  RETURNING * INTO v_invitation;

  SELECT * INTO v_auth FROM auth.users WHERE id = p_auth_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'auth_user_not_found'); END IF;
  IF v_auth.email_confirmed_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'auth_email_not_verified');
  END IF;
  IF lower(nullif(btrim(v_auth.email), '')) IS DISTINCT FROM v_current_email THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invitation_email_mismatch');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."User"
    WHERE "authUserId" = p_auth_user_id OR lower(btrim("email")) = v_current_email
      OR ("personId" = v_invitation."personId" AND "organizationId" = v_invitation."organizationId")
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_already_exists');
  END IF;
  IF v_invitation."claimAttempts" >= 8 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invitation_locked');
  END IF;

  INSERT INTO public."User" (
    "id", "authUserId", "organizationId", "personId", "email", "emailVerifiedAt", "isActive"
  ) VALUES (
    v_user_id, p_auth_user_id, v_invitation."organizationId", v_invitation."personId",
    v_current_email, v_auth.email_confirmed_at, true
  );

  UPDATE public."Invitation"
  SET "acceptedAt" = CURRENT_TIMESTAMP
  WHERE "id" = v_invitation."id" AND "acceptedAt" IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'invitation_claim_race_lost' USING ERRCODE = '40001'; END IF;

  INSERT INTO public."AuditEvent" (
    "organizationId", "userId", "actorType", "actorId", "action", "entityType", "entityId", "after"
  ) VALUES (
    v_invitation."organizationId", v_user_id, 'auth_user', p_auth_user_id::text,
    'invitation_claimed', 'invitation', v_invitation."id",
    jsonb_build_object('personId', v_invitation."personId", 'authUserId', p_auth_user_id)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'userId', v_user_id,
    'personId', v_invitation."personId",
    'organizationId', v_invitation."organizationId",
    'invitationId', v_invitation."id"
  );
END;
$$;

REVOKE ALL ON FUNCTION public.claim_invitation(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_invitation(text, uuid) TO service_role;

COMMIT;
