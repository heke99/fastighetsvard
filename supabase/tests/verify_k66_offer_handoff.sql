-- Isolated permission checks, no offer creation or sends.
BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  actor uuid := gen_random_uuid();
  uid text := org || '-actor';
  sales text;
  leasing text;
BEGIN
  SELECT id INTO STRICT sales FROM public."Role" WHERE slug='sales-manager' AND "organizationId" IS NULL AND "isSystem";
  SELECT id INTO STRICT leasing FROM public."Role" WHERE slug='leasing-agent' AND "organizationId" IS NULL AND "isSystem";
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (org,'Fixture','Fixture AB');
  INSERT INTO auth.users (id,email) VALUES (actor,org||'@example.invalid');
  INSERT INTO public."User" (id,"authUserId","organizationId",email,"isActive")
    VALUES (uid,actor,org,org||'@example.invalid',true);
  PERFORM set_config('request.jwt.claim.sub', actor::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  INSERT INTO public."UserRole" ("userId","roleId") VALUES (uid,sales);
  IF public.app_has_permission('offers:create') OR public.app_has_permission('applications:read')
    OR NOT public.app_has_permission('viewings:read') OR NOT public.app_has_permission('listings:update')
  THEN RAISE EXCEPTION 'K66 sales should manage listings and viewings only in the rental workflow'; END IF;
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary")
    VALUES (org,'Fixture','k66-fixture','Fixture AB',true);
  INSERT INTO public."Property" (id,"organizationId",name,address,city)
    VALUES (org||'-a',org,'A','Fixture 1','Test'),(org||'-b',org,'B','Fixture 2','Test');
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city,rent)
    VALUES (org||'-unit',org,org||'-a','1','APARTMENT','Fixture 1','Test',7100);
  INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,"updatedAt")
    VALUES (org||'-listing',org,org||'-unit','Test',org||'-listing','Fixture','RENTAL',now());
  INSERT INTO public."Application" (id,"organizationId","listingId",status)
    VALUES (org||'-application',org,org||'-listing','QUALIFIED');
  IF public.review_current_rental_offer(org||'-application') IS NOT NULL THEN
    RAISE EXCEPTION 'K66 sales received rental offer terms';
  END IF;
  BEGIN
    PERFORM public.send_reviewed_rental_offer(org||'-application',localtimestamp + interval '1 day',
      1,7100,current_date::timestamp,NULL,NULL);
    RAISE EXCEPTION 'K66 sales issued a rental offer';
  EXCEPTION WHEN no_data_found THEN
    IF SQLERRM <> 'application_not_found' THEN RAISE; END IF;
  END;
  INSERT INTO public."UserRole" ("userId","roleId","propertyId") VALUES (uid,leasing,org||'-a');
  IF (public.review_current_rental_offer(org||'-application')->>'rent')::numeric IS DISTINCT FROM 7100
    OR NOT public.app_has_property_permission('offers:create',org||'-a')
    OR public.app_has_property_permission('offers:create',org||'-b')
    OR public.app_has_permission('offers:create')
  THEN RAISE EXCEPTION 'K66 sales plus property-scoped leasing lost the property restriction'; END IF;
  UPDATE public."UserRole" SET "propertyId"=NULL WHERE "userId"=uid AND "roleId"=leasing;

  IF NOT public.app_has_permission('offers:create') OR NOT public.app_has_permission('applications:read')
  THEN RAISE EXCEPTION 'K66 mixed role lost explicit leasing permission'; END IF;
  DELETE FROM public."UserRole" WHERE "userId"=uid AND "roleId"=sales;
  IF NOT public.app_has_permission('offers:create') OR NOT public.app_has_permission('applications:read')
  THEN RAISE EXCEPTION 'K66 leasing agent lost offer access'; END IF;
END
$test$;
ROLLBACK;
