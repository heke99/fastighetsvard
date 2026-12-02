BEGIN;

ALTER TABLE public."Offer" ADD COLUMN "withdrawalReason" text;

CREATE FUNCTION public.record_rental_offer_withdrawal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  NEW."withdrawalReason" := CASE
    WHEN OLD.status = 'ACCEPTED' THEN 'Signeringen avslutades innan avtalet aktiverades.'
    WHEN EXISTS (
      SELECT 1 FROM public."Listing" l
      WHERE l.id = OLD."listingId" AND l."organizationId" = OLD."organizationId" AND l.status = 'COMPLETED'
    ) THEN 'Objektet har hyrts ut och erbjudandet gäller inte längre.'
    WHEN EXISTS (
      SELECT 1 FROM public."Listing" l
      JOIN public."Reservation" r ON r."unitId" = l."unitId" AND r."organizationId" = l."organizationId"
      WHERE l.id = OLD."listingId" AND l."organizationId" = OLD."organizationId"
        AND r.status = 'ACTIVE' AND r."offerId" IS DISTINCT FROM OLD.id
    ) THEN 'Ett annat erbjudande för objektet accepterades. Din ansökan är kvar för handläggning.'
    ELSE 'Uthyraren tog tillbaka erbjudandet. Kontakta oss om du vill veta mer.'
  END;
  INSERT INTO public."Notification" ("organizationId", "personId", "eventType", title, body)
  SELECT OLD."organizationId", p.id, 'offer_withdrawn', 'Erbjudandet har återkallats', NEW."withdrawalReason"
  FROM public."Person" p WHERE p.id = OLD."personId" AND p."organizationId" = OLD."organizationId";
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.record_rental_offer_withdrawal() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_rental_offer_withdrawal() TO service_role;

CREATE TRIGGER rental_offer_withdrawal_notice BEFORE UPDATE OF status ON public."Offer"
FOR EACH ROW WHEN (OLD.status IN ('SENT', 'ACCEPTED') AND NEW.status = 'WITHDRAWN')
EXECUTE FUNCTION public.record_rental_offer_withdrawal();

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
    'coApplicantCount', (SELECT count(*) FROM public."ApplicationMember" m WHERE m."applicationId"=a.id AND m.role='CO_APPLICANT'),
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
    'withdrawalReason', CASE WHEN mine."role" = 'MAIN_APPLICANT' THEN (
      SELECT CASE WHEN o.status = 'WITHDRAWN' THEN o."withdrawalReason" END
      FROM public."Offer" o WHERE o."applicationId" = a.id
        AND o."organizationId" = a."organizationId" AND o."personId" = mine."personId"
      ORDER BY o.version DESC, o.id LIMIT 1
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
