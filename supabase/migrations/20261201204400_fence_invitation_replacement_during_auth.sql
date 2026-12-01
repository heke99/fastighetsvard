BEGIN;

ALTER TABLE public."Invitation" ADD COLUMN "authStartedAt" timestamptz;

CREATE FUNCTION public.reserve_invitation_auth_creation(p_token_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $function$
DECLARE
  v_person text;
  v_org text;
  v_email text;
BEGIN
  PERFORM public.assert_service_role();
  SELECT "personId", "organizationId" INTO v_person,v_org
  FROM public."Invitation" WHERE "tokenHash"=p_token_hash;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT lower(nullif(btrim(email),'')) INTO v_email FROM public."Person"
  WHERE id=v_person AND "organizationId"=v_org FOR UPDATE;
  IF v_email IS NULL THEN RETURN false; END IF;

  UPDATE public."Invitation" SET "authStartedAt"=CASE
    WHEN "authStartedAt" > CURRENT_TIMESTAMP-interval '10 minutes' THEN "authStartedAt" ELSE CURRENT_TIMESTAMP END
  WHERE "tokenHash"=p_token_hash AND "personId"=v_person AND "organizationId"=v_org
    AND lower(btrim(email))=v_email AND "acceptedAt" IS NULL AND "revokedAt" IS NULL AND "lockedAt" IS NULL
    AND "claimAttempts"<8 AND "expiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC');
  RETURN FOUND;
END;
$function$;
REVOKE ALL ON FUNCTION public.reserve_invitation_auth_creation(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_invitation_auth_creation(text) TO service_role;

CREATE FUNCTION public.guard_invitation_delivery_replacement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $function$
BEGIN
  IF NEW."invitationId" IS NOT NULL AND OLD."invitationId" IS NULL AND EXISTS (
    SELECT 1 FROM public."Invitation" i
    WHERE i."personId"=NEW."personId" AND i."organizationId"=NEW."organizationId" AND i.email=NEW.email
      AND i."acceptedAt" IS NULL AND i."authStartedAt" > CURRENT_TIMESTAMP-interval '10 minutes'
  ) THEN
    RAISE EXCEPTION 'invitation_activation_in_progress' USING ERRCODE='PT409';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_invitation_delivery_replacement() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.guard_invitation_delivery_replacement() TO service_role;
CREATE TRIGGER invitation_delivery_replacement_fence BEFORE UPDATE OF "invitationId" ON public."InvitationDelivery"
FOR EACH ROW EXECUTE FUNCTION public.guard_invitation_delivery_replacement();

COMMIT;
