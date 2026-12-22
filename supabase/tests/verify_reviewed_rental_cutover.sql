BEGIN;

\ir ../release/retire-unreviewed-rental-commands.sql

DO $$
BEGIN
  IF has_function_privilege('authenticated', 'public.change_listing_status(text,public."ListingStatus",public."ListingStatus")', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.send_rental_offer(text,timestamp without time zone,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'legacy_rental_write_still_accessible';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.change_listing_status_versioned(text,public."ListingStatus",public."ListingStatus",timestamp without time zone)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.send_reviewed_rental_offer(text,timestamp,integer,numeric,timestamp)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.submit_application_supplement(text,text)', 'EXECUTE')
    OR NOT has_function_privilege('authenticated', 'public.send_reviewed_rental_offer(text,timestamp,integer,numeric,timestamp,numeric,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'reviewed_rental_write_not_accessible';
  END IF;
END $$;

ROLLBACK;
