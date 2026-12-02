-- Transfer this change to a reviewed forward migration after the release
-- owner confirms that the last legacy application and rollback target have retired.
REVOKE EXECUTE ON FUNCTION public.change_listing_status(text, public."ListingStatus", public."ListingStatus")
  FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.send_rental_offer(text, timestamp without time zone, integer)
  FROM authenticated;
