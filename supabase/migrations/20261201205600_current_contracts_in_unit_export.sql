BEGIN;

CREATE OR REPLACE VIEW public.admin_unit_report_export WITH (security_invoker=true) AS
SELECT u.id,
    u."organizationId",
    u."unitNumber",
    u.type,
    u.address,
    u.city,
    u.status,
    u.rent,
    p.name AS "propertyName",
    contract."contractNumber",
    tenant."firstName",
    tenant."lastName"
   FROM ((("Unit" u
     LEFT JOIN "Property" p ON (((p.id = u."propertyId") AND (p."organizationId" = u."organizationId"))))
     LEFT JOIN LATERAL ( SELECT c.id,
            c."contractNumber"
           FROM "Contract" c
          LEFT JOIN LATERAL (
            SELECT min(t."effectiveEndDate") AS end_at
            FROM public."Termination" t
            WHERE t."contractId" = c.id AND t."organizationId" = c."organizationId"
              AND t.status IN ('CONFIRMED', 'INSPECTION_BOOKED', 'COMPLETED')
          ) confirmed_end ON true
          WHERE c."unitId" = u.id AND c."organizationId" = u."organizationId" AND c.status = 'ACTIVE'
            AND public.rental_period_is_current(c."startDate", c."endDate", confirmed_end.end_at)
          ORDER BY c."startDate" DESC, c.id
         LIMIT 1) contract ON (true))
     LEFT JOIN LATERAL ( SELECT CASE WHEN person."protectedIdentity" THEN 'Skyddad'::text ELSE person."firstName" END AS "firstName",
            CASE WHEN person."protectedIdentity" THEN 'person'::text ELSE person."lastName" END AS "lastName"
           FROM ("ContractParty" party
             JOIN "Person" person ON (((person.id = party."personId") AND (person."organizationId" = u."organizationId"))))
          WHERE ((party."contractId" = contract.id) AND (party.role = 'TENANT'::"ContractPartyRole"))
          ORDER BY party.id
         LIMIT 1) tenant ON (true));
REVOKE ALL ON public.admin_unit_report_export FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.admin_unit_report_export TO service_role;

COMMIT;
