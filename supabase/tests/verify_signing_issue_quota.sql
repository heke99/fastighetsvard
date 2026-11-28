BEGIN;

DO $test$
DECLARE
  first_person text := gen_random_uuid()::text;
  second_person text := gen_random_uuid()::text;
  result jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);

  FOR attempt IN 1..6 LOOP
    result := public.consume_rate_limit('signing_otp_issue', first_person, 5, 600);
    IF (result->>'allowed')::boolean IS DISTINCT FROM (attempt <= 5) THEN
      RAISE EXCEPTION 'unexpected_signing_issue_quota';
    END IF;
  END LOOP;

  IF (public.consume_rate_limit('signing_otp_issue', second_person, 5, 600)->>'allowed')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'signing_quota_affected_other_person';
  END IF;

  UPDATE public."RateLimitBucket" SET "bucketStartedAt" = CURRENT_TIMESTAMP - interval '601 seconds'
  WHERE scope = 'signing_otp_issue' AND subject = first_person;
  IF (public.consume_rate_limit('signing_otp_issue', first_person, 5, 600)->>'allowed')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'signing_quota_did_not_reset';
  END IF;
END
$test$;

ROLLBACK;
