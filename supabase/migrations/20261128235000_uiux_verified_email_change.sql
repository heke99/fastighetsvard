BEGIN;

-- Auth changes email only after the provider's verification flow succeeds.
-- Keep identity, organization, roles and account activation untouched.
CREATE FUNCTION public.sync_verified_auth_email_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user public."User"%ROWTYPE;
  v_person public."Person"%ROWTYPE;
  v_email text := lower(trim(NEW.email));
BEGIN
  IF NEW.email_confirmed_at IS NULL OR v_email = '' OR lower(trim(OLD.email)) IS NOT DISTINCT FROM v_email THEN
    RETURN NEW;
  END IF;
  SELECT * INTO v_user FROM public."User" WHERE "authUserId" = NEW.id FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF v_user."personId" IS NOT NULL THEN
    SELECT * INTO v_person FROM public."Person" WHERE id = v_user."personId" AND "organizationId" = v_user."organizationId" FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'email_change_person_missing'; END IF;
    IF EXISTS (SELECT 1 FROM public."Person" WHERE "organizationId" = v_user."organizationId" AND id <> v_person.id AND lower(trim(email)) = v_email) THEN
      RAISE EXCEPTION 'email_change_conflicts_with_existing_person';
    END IF;
    UPDATE public."Person" SET email = v_email, "updatedAt" = now() WHERE id = v_person.id;
    -- The existing Person email trigger revokes outstanding invitations atomically.
    -- Codes sent to the previous verified address must not remain usable after
    -- this identity change. Keep verified challenges and signature evidence.
    UPDATE public."SigningChallenge" SET "cancelledAt" = now()
      WHERE "personId" = v_person.id AND "organizationId" = v_user."organizationId"
        AND "verifiedAt" IS NULL AND "cancelledAt" IS NULL;
  END IF;
  UPDATE public."User" SET email = v_email, "emailVerifiedAt" = NEW.email_confirmed_at, "updatedAt" = now() WHERE id = v_user.id;
  IF v_user."organizationId" IS NOT NULL THEN
    INSERT INTO public."AuditEvent" ("organizationId", "userId", action, "entityType", "entityId", "before", "after")
    VALUES (v_user."organizationId", v_user.id, 'verified_email_changed', 'person', v_user."personId", jsonb_build_object('email', v_user.email), jsonb_build_object('email', v_email));
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_verified_auth_email_change() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_verified_auth_email_change() TO service_role;
CREATE TRIGGER on_faddebo_verified_email_change
AFTER UPDATE OF email ON auth.users
FOR EACH ROW WHEN (OLD.email IS DISTINCT FROM NEW.email)
EXECUTE FUNCTION public.sync_verified_auth_email_change();

COMMIT;
