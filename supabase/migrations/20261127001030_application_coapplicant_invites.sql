BEGIN;

CREATE TABLE public."ApplicationCoApplicantInvite" (
  "applicationId" text NOT NULL REFERENCES public."Application"(id) ON DELETE CASCADE,
  "emailHash" text NOT NULL,
  "tokenHash" text NOT NULL UNIQUE,
  "expiresAt" timestamptz NOT NULL,
  "acceptedAt" timestamptz,
  "acceptedPersonId" text REFERENCES public."Person"(id) ON DELETE SET NULL,
  PRIMARY KEY ("applicationId", "emailHash")
);
ALTER TABLE public."ApplicationCoApplicantInvite" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."ApplicationCoApplicantInvite" FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.create_application_coapplicant_invite(p_application_id text, p_email text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_person text := public.current_app_person_id();
  v_email text := lower(btrim(p_email));
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_hash text;
BEGIN
  IF v_person IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF v_email IS NULL OR length(v_email) > 254 OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN
    RAISE EXCEPTION 'invalid_invite_email' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id = auth.uid() AND lower(btrim(email)) = v_email) THEN
    RAISE EXCEPTION 'invalid_invite_email' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public."Application" a
  WHERE a.id = p_application_id AND a."organizationId" = v_org AND a."mainApplicantPersonId" = v_person
    AND a.status IN ('SUBMITTED', 'RECEIVED', 'UNDER_REVIEW', 'NEEDS_SUPPLEMENT')
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'application_invite_unavailable' USING ERRCODE = '55000'; END IF;

  v_hash := encode(extensions.digest(v_email, 'sha256'), 'hex');
  IF (SELECT count(*) FROM public."ApplicationCoApplicantInvite"
      WHERE "applicationId" = p_application_id AND ("expiresAt" > now() OR "acceptedAt" IS NOT NULL)
        AND "emailHash" <> v_hash) >= 5 THEN
    RAISE EXCEPTION 'application_invite_limit' USING ERRCODE = '55000';
  END IF;
  INSERT INTO public."ApplicationCoApplicantInvite" ("applicationId", "emailHash", "tokenHash", "expiresAt")
  VALUES (p_application_id, v_hash, encode(extensions.digest(v_token, 'sha256'), 'hex'), now() + interval '7 days')
  ON CONFLICT ("applicationId", "emailHash") DO UPDATE SET
    "tokenHash" = EXCLUDED."tokenHash", "expiresAt" = EXCLUDED."expiresAt"
  WHERE "ApplicationCoApplicantInvite"."acceptedAt" IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'application_invite_unavailable' USING ERRCODE = '55000'; END IF;
  RETURN v_token;
END;
$function$;

CREATE FUNCTION public.accept_application_coapplicant_invite(p_token text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_person text := public.current_app_person_id();
  v_hash text;
  v_token_hash text;
  v_application text;
  v_invite public."ApplicationCoApplicantInvite"%ROWTYPE;
BEGIN
  IF v_person IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF p_token IS NULL OR p_token !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'application_invite_unavailable' USING ERRCODE = '55000';
  END IF;
  SELECT encode(extensions.digest(lower(btrim(u.email)), 'sha256'), 'hex') INTO v_hash
  FROM auth.users u
  WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL;
  IF v_hash IS NULL THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501'; END IF;

  v_token_hash := encode(extensions.digest(p_token, 'sha256'), 'hex');
  SELECT i."applicationId" INTO v_application FROM public."ApplicationCoApplicantInvite" i
  WHERE i."tokenHash" = v_token_hash AND i."emailHash" = v_hash;
  PERFORM 1 FROM public."Application" a
  WHERE a.id = v_application AND a."organizationId" = v_org AND a."mainApplicantPersonId" <> v_person
    AND a.status IN ('SUBMITTED', 'RECEIVED', 'UNDER_REVIEW', 'NEEDS_SUPPLEMENT')
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'application_invite_unavailable' USING ERRCODE = '55000'; END IF;
  SELECT i.* INTO v_invite FROM public."ApplicationCoApplicantInvite" i
  WHERE i."applicationId" = v_application AND i."tokenHash" = v_token_hash AND i."emailHash" = v_hash
  FOR UPDATE;
  IF NOT FOUND OR (v_invite."acceptedAt" IS NOT NULL AND v_invite."acceptedPersonId" IS DISTINCT FROM v_person)
    OR (v_invite."acceptedAt" IS NULL AND v_invite."expiresAt" <= now()) THEN
    RAISE EXCEPTION 'application_invite_unavailable' USING ERRCODE = '55000';
  END IF;
  IF v_invite."acceptedAt" IS NOT NULL THEN RETURN v_application; END IF;

  INSERT INTO public."ApplicationMember" ("applicationId", "personId", role)
  VALUES (v_application, v_person, 'CO_APPLICANT') ON CONFLICT DO NOTHING;
  INSERT INTO public."PersonRole" ("personId", role)
  VALUES (v_person, 'CO_APPLICANT') ON CONFLICT DO NOTHING;
  UPDATE public."ApplicationCoApplicantInvite" SET "acceptedAt" = now(), "acceptedPersonId" = v_person
  WHERE "applicationId" = v_application AND "emailHash" = v_hash;
  UPDATE public."Application" SET version = version + 1 WHERE id = v_application;
  PERFORM public.write_audit_event(v_org, 'application_coapplicant_accepted', 'application', v_application,
    NULL, jsonb_build_object('role', 'CO_APPLICANT'), 'person', v_person);
  RETURN v_application;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_application_coapplicant_invite(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_application_coapplicant_invite(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_application_coapplicant_invite(text,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.accept_application_coapplicant_invite(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.current_person_application_detail(p_application_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'id', a."id",
    'status', a."status",
    'title', COALESCE(s."snapshot" #>> '{listing,title}', l."title"),
    'submittedAt', a."submittedAt",
    'address', u."address",
    'city', u."city",
    'isMainApplicant', mine."role" = 'MAIN_APPLICANT',
    'canWithdraw', mine."role" = 'MAIN_APPLICANT' AND a."status" NOT IN ('CLOSED','WITHDRAWN','ACCEPTED','CONTRACT_SENT','CONTRACT_SIGNED')
      AND NOT EXISTS (
        SELECT 1 FROM public."Offer" o
        WHERE o."applicationId" = a."id" AND o."status" = 'SENT'
      ),
    'supplementRequest', CASE WHEN mine."role" = 'MAIN_APPLICANT' THEN (
      SELECT e."comment" FROM public."ApplicationStatusEvent" e
      WHERE e."applicationId" = a."id" AND e."toStatus" = 'NEEDS_SUPPLEMENT'
      ORDER BY e."createdAt" DESC, e."id" DESC LIMIT 1
    ) END,
    'answers', CASE WHEN mine."role" = 'MAIN_APPLICANT'
      THEN s."snapshot" -> 'submittedPayload'
      ELSE NULL END
  )
  FROM public."Application" a
  JOIN public."ApplicationMember" mine
    ON mine."applicationId" = a."id" AND mine."personId" = public.current_app_person_id()
  JOIN public."Listing" l ON l."id" = a."listingId"
  JOIN public."Unit" u ON u."id" = l."unitId"
  LEFT JOIN public."ApplicationSnapshot" s ON s."applicationId" = a."id"
  WHERE a."id" = p_application_id AND a."organizationId" = public.current_app_organization_id()
  ORDER BY CASE WHEN mine."role" = 'MAIN_APPLICANT' THEN 0 ELSE 1 END
  LIMIT 1
$function$;

COMMIT;
