-- Aggregate only. Requires access to the existing maintenance owner function.
-- Contact counts use the same permission predicate as import_contacts_only.
SELECT (select count(*) from public."MaintenanceRequest" where "followUpRequestedAt" IS NOT NULL) pending_requests, (select count(*) from public."ImportJob" where "importType"='contacts') contact_groups, count(*) AS organizations, count(*) filter(where managers>0) as staffed, sum(managers) as managers, sum(operators) as contact_operators, sum(explicit_right) as direct_contact_right FROM (
SELECT o.id, (SELECT count(distinct m) FROM public.maintenance_follow_up_managers(o.id) m) managers,
count(distinct u.id) filter(where rp.permission in ('*','imports:contacts')) operators,
count(distinct u.id) filter(where rp.permission='imports:contacts') explicit_right
FROM public."Organization" o LEFT JOIN public."User" u on u."organizationId"=o.id and u."isActive" and u."staffDeactivatedAt" is null and u."supplierId" is null
LEFT JOIN public."UserRole" ur ON ur."userId"=u.id and ur."propertyId" is null LEFT JOIN public."Role" r on r.id=ur."roleId" and (r."organizationId" is null or r."organizationId"=o.id)
LEFT JOIN public."RolePermission" rp ON rp."roleId"=r.id GROUP BY o.id) q;
