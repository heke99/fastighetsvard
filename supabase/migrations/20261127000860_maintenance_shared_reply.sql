BEGIN;

CREATE FUNCTION public.add_shared_maintenance_reply(
  p_organization_id text, p_request_id text, p_actor_user_id text, p_person_id text,
  p_author_name text, p_body text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_request public."MaintenanceRequest"%ROWTYPE;
BEGIN
  IF NULLIF(trim(p_body), '') IS NULL OR length(p_body) > 4000 THEN
    RAISE EXCEPTION 'maintenance_reply_invalid';
  END IF;
  SELECT * INTO v_request FROM public."MaintenanceRequest"
  WHERE "organizationId" = p_organization_id AND id = p_request_id
    AND (p_person_id IS NULL OR "personId" = p_person_id)
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'maintenance_request_not_found'; END IF;

  INSERT INTO public."MaintenanceComment" ("requestId", "authorUserId", "authorName", body, "isInternal")
  VALUES (p_request_id, p_actor_user_id, p_author_name, trim(p_body), false);

  IF p_person_id IS NULL AND v_request."personId" IS NOT NULL THEN
    INSERT INTO public."Notification" ("organizationId", "personId", "eventType", title, body)
    VALUES (p_organization_id, v_request."personId", 'maintenance_reply',
            'Nytt meddelande i felanmälan #' || v_request."requestNumber",
            'Öppna felanmälan på Mina sidor för att läsa meddelandet.');
  END IF;
END
$function$;

REVOKE ALL ON FUNCTION public.add_shared_maintenance_reply(text,text,text,text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_shared_maintenance_reply(text,text,text,text,text,text)
  TO service_role;

COMMIT;
