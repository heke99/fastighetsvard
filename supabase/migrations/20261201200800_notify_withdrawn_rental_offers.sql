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

COMMIT;
