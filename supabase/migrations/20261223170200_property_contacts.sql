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
), links as (
  select "organizationId", "personId", "propertyId", 'contract'::text as source
  from parties where active
  union all
  select e."organizationId", e."personId", min(pr.id), 'billing'
  from public."ExternalReference" e
  join public."Property" pr on pr.id = e.metadata->>'billingAddressPropertyId'
    and pr."organizationId" = e."organizationId"
  join public."ImportJob" j on j.id = e.metadata->>'importJobId'
    and j."organizationId" = e."organizationId" and j.status = 'COMPLETED'
  where e."entityType" = 'customer' and e."externalSystem" = 'Kundregister CSV'
    and not exists (select from parties t where t."personId" = e."personId" and t."organizationId" = e."organizationId")
  group by e."organizationId", e."personId" having count(distinct pr.id) = 1
)
select p.id, p."organizationId", p."firstName", p."lastName", p.email, p.phone,
  p."protectedIdentity", p."createdAt", public.customer_search(p) as customer_search,
  l."propertyId", l.source
from public."Person" p
left join links l on l."personId" = p.id and l."organizationId" = p."organizationId"
where not p."protectedIdentity" and (l."propertyId" is not null or exists (
  select from public."ExternalReference" e where e."personId" = p.id
    and e."organizationId" = p."organizationId" and e."entityType" = 'customer'
    and e."externalSystem" = 'Kundregister CSV'
));
revoke all on public.admin_property_contacts from public, anon, authenticated;
grant select on public.admin_property_contacts to service_role;
notify pgrst, 'reload schema';
COMMIT;
