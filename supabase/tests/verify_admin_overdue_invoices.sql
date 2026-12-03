BEGIN;

DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  foreign_org text := gen_random_uuid()::text;
  actor text := gen_random_uuid()::text;
  auth_id uuid := gen_random_uuid();
  today date := (now() AT TIME ZONE 'Europe/Stockholm')::date;
  report jsonb;
  overdue_numbers text[];
  overdue_count bigint;
  overdue_balance numeric;
BEGIN
  IF has_table_privilege('authenticated', 'public.admin_overdue_invoices', 'SELECT')
    OR has_table_privilege('anon', 'public.admin_overdue_invoices', 'SELECT')
    OR NOT has_table_privilege('service_role', 'public.admin_overdue_invoices', 'SELECT') THEN
    RAISE EXCEPTION 'overdue_worklist_grants_invalid';
  END IF;

  INSERT INTO public."Organization" (id, name, "legalName") VALUES
    (org, 'Overdue invoices', 'Overdue invoices AB'),(foreign_org, 'Other organization', 'Other organization AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES
    (org,'Overdue invoices',org,'Overdue invoices AB',true),
    (foreign_org,'Other organization',foreign_org,'Other organization AB',true);
  INSERT INTO auth.users (id, email) VALUES (auth_id,actor||'@example.invalid');
  INSERT INTO public."User" (id,"authUserId","organizationId",email) VALUES (actor,auth_id,org,actor||'@example.invalid');
  INSERT INTO public."Role" (id,"organizationId",name,slug) VALUES (actor||'-role',org,'Reporting staff','reporting-staff');
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (actor||'-role','reports:read');
  INSERT INTO public."UserRole" ("userId","roleId") VALUES (actor,actor||'-role');
  INSERT INTO public."Person" (id,"organizationId","firstName","lastName") VALUES
    (org||'-person',org,'Syntetisk','Kund'),(foreign_org||'-person',foreign_org,'Separat','Kund');
  INSERT INTO public."Invoice" ("organizationId","personId","invoiceNumber",status,"invoiceDate","dueDate","totalAmount","paidAmount",currency,"isCreditNote") VALUES
    (org,org||'-person','partly','PARTIALLY_PAID',today-5,today-1,6200,1000,'SEK',false),
    (org,org||'-person','sent','SENT',today-5,today-1,3000,0,'EUR',false),
    (org,org||'-person','source-overdue','OVERDUE',today-5,today-1,4000,0,'SEK',false),
    (org,org||'-person','due-today','SENT',today-5,today,2000,0,'SEK',false),
    (org,org||'-person','credit','SENT',today-5,today-1,500,0,'SEK',true),
    (org,org||'-person','no-balance','OVERDUE',today-5,today-1,4000,4000,'SEK',false),
    (org,org||'-person','cancelled','CANCELLED',today-5,today-1,1000,0,'SEK',false),
    (org,org||'-person','future','REMINDED',today-5,today+1,1000,0,'SEK',false),
    (foreign_org,foreign_org||'-person','other-organization','SENT',today-5,today-1,9000,0,'SEK',false);

  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  SET LOCAL ROLE service_role;
  SELECT array_agg("invoiceNumber" ORDER BY "invoiceNumber") INTO overdue_numbers
  FROM public.admin_overdue_invoices WHERE "organizationId"=org;
  IF overdue_numbers IS DISTINCT FROM ARRAY['partly','sent','source-overdue'] THEN
    RAISE EXCEPTION 'overdue_worklist_missed_or_included_wrong_invoices: %',overdue_numbers;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_overdue_invoices WHERE "organizationId"=org
    AND "invoiceNumber"='partly' AND status='PARTIALLY_PAID') THEN
    RAISE EXCEPTION 'overdue_worklist_relabelled_source_invoice';
  END IF;

  SELECT "overdueCount", "overdueBalance" INTO overdue_count, overdue_balance
  FROM public.admin_invoice_currency_metrics WHERE "organizationId"=org AND currency='SEK';
  IF overdue_count IS DISTINCT FROM 2::bigint OR overdue_balance IS DISTINCT FROM 9200::numeric THEN
    RAISE EXCEPTION 'overdue_currency_totals_disagree_with_worklist';
  END IF;
  report := public.report_workspace(org,actor,today-7,today,NULL,NULL,'invoices','overdue',NULL,'current',0,50,now());
  SELECT array_agg(row->>'number' ORDER BY row->>'number') INTO overdue_numbers
  FROM jsonb_array_elements(report->'rows') row;
  IF overdue_numbers IS DISTINCT FROM ARRAY['partly','sent','source-overdue']
    OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(report->'rows') row WHERE row->>'number'='partly'
      AND row->>'status'='PARTIALLY_PAID' AND (row->>'overdue_balance')::numeric=5200) THEN
    RAISE EXCEPTION 'overdue_report_disagrees_with_worklist';
  END IF;
  report := public.report_workspace(org,actor,today-7,today,NULL,NULL,'invoices','overdue',NULL,'current',0,50,
    (today+1)::timestamp AT TIME ZONE 'Europe/Stockholm');
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(report->'rows') row WHERE row->>'number'='due-today') THEN
    RAISE EXCEPTION 'invoice_did_not_become_overdue_at_stockholm_midnight';
  END IF;
  RESET ROLE;
END;
$test$;

ROLLBACK;
