BEGIN;

CREATE TABLE public."InvitationDelivery" (
  id uuid PRIMARY KEY,
  "organizationId" text NOT NULL REFERENCES public."Organization"(id) ON DELETE CASCADE,
  "personId" text NOT NULL REFERENCES public."Person"(id) ON DELETE CASCADE,
  "actorUserId" text REFERENCES public."User"(id) ON DELETE SET NULL,
  email text NOT NULL,
  "appOrigin" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" timestamptz,
  "invitationId" text REFERENCES public."Invitation"(id) ON DELETE CASCADE
);
ALTER TABLE public."InvitationDelivery" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."InvitationDelivery" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public."InvitationDelivery" TO service_role;
CREATE UNIQUE INDEX "InvitationDelivery_open_per_person" ON public."InvitationDelivery" ("organizationId","personId")
  WHERE "closedAt" IS NULL;
CREATE INDEX "InvitationDelivery_personId_idx" ON public."InvitationDelivery" ("personId");
CREATE INDEX "InvitationDelivery_actorUserId_idx" ON public."InvitationDelivery" ("actorUserId");
CREATE INDEX "InvitationDelivery_invitationId_idx" ON public."InvitationDelivery" ("invitationId");

CREATE FUNCTION public.prepare_person_invitation_delivery(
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
      RETURN jsonb_build_object('id',v_delivery.id,'email',v_delivery.email,'appOrigin',v_delivery."appOrigin",'confirmed',true);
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

CREATE FUNCTION public.confirm_person_invitation_delivery(
  p_organization_id text, p_person_id text, p_delivery_id uuid, p_token_hash text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $function$
DECLARE
  v_email text;
  v_delivery public."InvitationDelivery"%ROWTYPE;
  v_invitation jsonb;
BEGIN
  PERFORM public.assert_service_role();
  SELECT lower(nullif(btrim(email), '')) INTO v_email FROM public."Person"
  WHERE id=p_person_id AND "organizationId"=p_organization_id FOR UPDATE;
  SELECT * INTO v_delivery FROM public."InvitationDelivery"
  WHERE id=p_delivery_id AND "organizationId"=p_organization_id AND "personId"=p_person_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'invitation_delivery_not_found' USING ERRCODE='P0002'; END IF;
  IF v_delivery."invitationId" IS NOT NULL THEN RETURN jsonb_build_object('confirmed',true); END IF;
  IF v_email IS NULL OR v_email<>v_delivery.email OR v_delivery."closedAt" IS NOT NULL
    OR v_delivery."createdAt" <= CURRENT_TIMESTAMP - interval '23 hours' THEN
    RAISE EXCEPTION 'invitation_delivery_expired' USING ERRCODE='PT409';
  END IF;
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid_invitation_token_hash' USING ERRCODE='22023';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE raw_app_meta_data->>'faddebo_invitation_person_id'=p_person_id
    AND raw_app_meta_data->>'faddebo_invitation_org_id'=p_organization_id AND lower(btrim(email))=v_email) THEN
    RAISE EXCEPTION 'person_already_has_account' USING ERRCODE='PT409';
  END IF;

  v_invitation := public.create_person_invitation(p_organization_id,p_person_id,p_token_hash,
    (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + interval '14 days',v_delivery."actorUserId");
  UPDATE public."InvitationDelivery" SET "closedAt"=CURRENT_TIMESTAMP,"invitationId"=v_invitation->>'id'
  WHERE id=p_delivery_id;
  RETURN jsonb_build_object('confirmed',true);
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_person_invitation_delivery(text,text,text,uuid,text),
  public.confirm_person_invitation_delivery(text,text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_person_invitation_delivery(text,text,text,uuid,text),
  public.confirm_person_invitation_delivery(text,text,uuid,text) TO service_role;
COMMIT;
