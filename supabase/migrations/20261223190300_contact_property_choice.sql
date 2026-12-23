BEGIN;
-- A billing match never confers tenant rights or revives an expired tenancy.
create or replace view public.admin_property_contacts
with (security_invoker = true, security_barrier = true) as
with parties as (
  select distinct c."organizationId", cp."personId", u."propertyId",
    public.current_tenancy(c) as active
  from public."ContractParty" cp
  join public."Contract" c on c.id = cp."contractId"
  join public."Unit" u on u.id = c."unitId" and u."organizationId" = c."organizationId"
  where cp.role in ('TENANT','CO_TENANT')
), imported as (
  select e."organizationId", e."personId", min(e.id) as ref
  from public."ExternalReference" e
  join public."ImportJob" j on j.id=e.metadata->>'importJobId'
    and j."organizationId"=e."organizationId" and j."importType"='contacts' and j.status='COMPLETED'
  where e."entityType"='customer'
  group by e."organizationId", e."personId" having count(*)=1
), candidates as (
  select i.*, e.metadata->>'propertyChoice' as choice,
    lower(regexp_replace(regexp_replace(trim(p.address), '\s+(lgh|lägenhet)[. -]*([a-z]-)?[0-9]+$', '', 'i'),'\s+','','g')) as street,
    replace(p."postalCode",' ','') as zip, lower(trim(p.city)) as town
  from imported i join public."ExternalReference" e on e.id=i.ref
  join public."Person" p on p.id=i."personId" and p."organizationId"=i."organizationId"
  where not exists (select from parties t where t."personId"=i."personId" and t."organizationId"=i."organizationId" and t.active)
), properties as (
  select pr.id, pr."organizationId", lower(trim(pr.city)) as town, replace(pr."postalCode",' ','') as zip,
    lower(regexp_replace(trim(pr.address),'\s+','','g')) as street
  from public."Property" pr
), links as (
  select "organizationId", "personId", "propertyId", 'contract'::text as source, null::text as ref
  from parties where active
  union all
  select c."organizationId",c."personId",
    case when count(distinct pr.id)=1 then min(pr.id) end,
    case when count(distinct pr.id)=1 then case when coalesce(c.choice,'auto')='auto' then 'billing' else 'assigned' end end,
    c.ref
  from candidates c left join properties pr on pr."organizationId"=c."organizationId" and (
    (c.choice not in ('auto','none') and c.choice=pr.id)
    or (coalesce(c.choice,'auto')='auto' and c.town=pr.town and c.town<>'' and c.zip=pr.zip and c.zip ~ '^[0-9]{5}$'
      and not exists(select from parties t where t."personId"=c."personId" and t."organizationId"=c."organizationId")
      and (c.street=pr.street or
        (pr.street ~ '[0-9]$' and regexp_replace(c.street,'([0-9])[a-z]$','\1')=pr.street)
        or (pr.street ~ '^[^0-9]+[0-9]+och[0-9]+$' and regexp_replace(c.street,'([0-9])[a-z]$','\1') in (
          regexp_replace(pr.street,'och[0-9]+$',''),regexp_replace(pr.street,'[0-9]+och','')))))
  )
  group by c."organizationId",c."personId",c.choice,c.ref
)
select p.id,p."organizationId",p."firstName",p."lastName",p.email,p.phone,
 p."protectedIdentity",p."createdAt",public.customer_search(p) as customer_search,
 l."propertyId",l.source,l.ref as "referenceId",e.metadata->>'propertyRevision' as revision,
 e.metadata->>'propertyChoice' as choice
from public."Person" p join links l on l."personId"=p.id and l."organizationId"=p."organizationId"
left join public."ExternalReference" e on e.id=l.ref
where not p."protectedIdentity" and p."gdprAnonymizedAt" is null;
revoke all on public.admin_property_contacts from public, anon, authenticated;
grant select on public.admin_property_contacts to service_role;

-- Keep source validation, identity checks, locks, digest and replay in the existing command.
DO $change$
declare
  definition text := pg_get_functiondef('public.import_contacts_only(text,text,jsonb,text)'::regprocedure);
  anchor text := 'v_refs := jsonb_set(v_refs,';
begin
  if position(anchor in definition)=0 then raise exception 'unexpected_contact_definition'; end if;
  execute replace(definition,anchor,$extra$
    IF coalesce(v_row.item->>'propertyChoice','auto') NOT IN ('auto','none') THEN
      IF NOT EXISTS (SELECT FROM public."Property" pr WHERE pr.id=v_row.item->>'propertyChoice'
         AND pr."organizationId"=p_org FOR SHARE)
        OR NOT EXISTS (SELECT FROM public."UserRole" ur join public."Role" r on r.id=ur."roleId"
          join public."RolePermission" rp on rp."roleId"=r.id where ur."userId"=p_actor
          and ur."propertyId" is null and (r."organizationId" is null or r."organizationId"=p_org)
          and rp.permission in ('*','properties:*','properties:read')) THEN
        RAISE EXCEPTION 'invalid_contact_property';
      END IF;
    END IF;
    UPDATE public."ExternalReference" SET metadata=coalesce(metadata,'{}'::jsonb)||
      jsonb_build_object('importJobId',v_job,'propertyChoice',coalesce(v_row.item->>'propertyChoice','auto'))
    WHERE "personId"=v_person AND "organizationId"=p_org AND "entityType"='customer';
    IF nullif(v_row.item->>'address','') IS NOT NULL OR nullif(v_row.item->>'city','') IS NOT NULL
       OR nullif(v_row.item->>'postalCode','') IS NOT NULL THEN
      UPDATE public."Person" SET address=nullif(v_row.item->>'address',''),
        "postalCode"=nullif(v_row.item->>'postalCode',''),city=nullif(v_row.item->>'city','')
      WHERE id=v_person AND "organizationId"=p_org;
    END IF;
    v_refs := jsonb_set(v_refs,$extra$);
end $change$;

CREATE OR REPLACE FUNCTION public.assign_contact_property(p_org text,p_actor text,p_person text,p_revision text,p_choice text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
declare item record;
begin
  perform public.assert_service_role();
  if not exists (
    select from public."User" u join public."UserRole" ur on ur."userId"=u.id and ur."propertyId" is null
    join public."Role" r on r.id=ur."roleId" and (r."organizationId" is null or r."organizationId"=p_org)
    join public."RolePermission" rp on rp."roleId"=r.id
    where u.id=p_actor and u."organizationId"=p_org and u."isActive"
      and u."staffDeactivatedAt" is null and u."supplierId" is null
    having bool_or(rp.permission in ('*','properties:*','properties:read'))
       and bool_or(rp.permission in ('*','persons:*','persons:read'))
       and bool_or(rp.permission in ('*','persons:*','persons:update'))
  ) then raise exception 'not_authorized'; end if;
  perform 1 from public."Person" where id=p_person and "organizationId"=p_org
    and not "protectedIdentity" and "gdprAnonymizedAt" is null for update;
  if not found then return false; end if;
  select * into item from public.admin_property_contacts where id=p_person and "organizationId"=p_org
    and "referenceId" is not null and revision is not distinct from p_revision;
  if not found or p_choice is null then return false; end if;
  if p_choice not in ('auto','none') and not exists (
    select from public."Property" where id=p_choice and "organizationId"=p_org for share
  ) then return false; end if;
  update public."ExternalReference" set metadata=metadata||jsonb_build_object('propertyChoice',p_choice,
    'propertyRevision',gen_random_uuid()::text)
  where id=item."referenceId" and "personId"=p_person and "organizationId"=p_org
    and metadata->>'propertyRevision' is not distinct from p_revision;
  if not found then return false; end if;
  perform public.write_audit_event(p_org,'contact_property_changed','person',p_person,
    jsonb_build_object('choice',item.choice),jsonb_build_object('choice',p_choice),'user',p_actor,null);
  return true;
end $$;
REVOKE ALL ON FUNCTION public.assign_contact_property(text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_contact_property(text,text,text,text,text) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
