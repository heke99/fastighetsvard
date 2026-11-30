BEGIN;
-- Guest intake is a service-only invoker command, so its two catalog reads
-- require explicit grants even on clean databases without default table ACLs.
GRANT SELECT ON TABLE public."Brand", public.published_listing_catalog TO service_role;
COMMIT;
