BEGIN;
DO $$
DECLARE
  org text := gen_random_uuid()::text;
  person text := gen_random_uuid()::text;
  building text := gen_random_uuid()::text;
  apartment text := gen_random_uuid()::text;
BEGIN
  INSERT INTO public."Organization" (id,name,"legalName") VALUES(org,'Test','Test AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(org,'Test','b-'||org,'Test AB',true);
  INSERT INTO public."Person" (id,"organizationId","firstName","lastName") VALUES(person,org,'Test','Test');
  INSERT INTO public."Property" (id,"organizationId",name,address,city) VALUES(building,org,'A','Test 1','Boxholm');
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city,rent)
    VALUES(apartment,org,building,'1','APARTMENT',' Test 1 ',E'\tboxholm ',5000);
  IF NOT EXISTS(SELECT FROM public."Unit" WHERE id=apartment AND address='Test 1' AND city='boxholm' AND city ~* '^[[:space:]]*Boxholm[[:space:]]*$') THEN
    RAISE EXCEPTION 'location_not_normalized';
  END IF;
  BEGIN
    UPDATE public."Unit" SET city=E' \t ' WHERE id=apartment;
    RAISE EXCEPTION 'blank_city_accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO public."Invoice" ("organizationId","personId","invoiceNumber",status,"invoiceDate","dueDate","totalAmount","paidAmount",currency,"isCreditNote")
  SELECT org,person,'TEST-'||n,'SENT',now(),now()+interval '10 days',1200,
    CASE WHEN n<=50 THEN 0 WHEN n=51 THEN 1200 ELSE 200 END,
    CASE WHEN n=103 THEN 'EUR' ELSE 'SEK' END,n<=50
  FROM generate_series(1,103) n;
  IF (SELECT count(*) FROM public."Invoice" WHERE "personId"=person AND "hasOpenDebit" AND status='SENT')<>52
    OR (SELECT count(*) FROM (SELECT id FROM public."Invoice" WHERE "personId"=person AND "hasOpenDebit" ORDER BY id OFFSET 50) s)<>2
    OR (SELECT sum("totalAmount"-"paidAmount") FROM public."Invoice" WHERE "personId"=person AND "hasOpenDebit" AND currency='EUR') IS DISTINCT FROM 1000::numeric THEN
    RAISE EXCEPTION 'invalid_open_debit_projection';
  END IF;
END $$;
ROLLBACK;
