# FV-GR-073 current contracts in the unit CSV

A filtered export selected the latest ACTIVE contract even when its rental
period was in the future. The ordinary property and apartment CSV on local
build 942c62f reproduced the problem with independent current and future
ACTIVE contracts on one synthetic unit. The current protected name should
have been masked, but the CSV contained the future contract and the future
tenant's name.

The service-only enrichment view now uses the canonical inclusive Stockholm
rental period and earliest confirmed termination. The protected-person mask,
organization match and deterministic order remain. PostgreSQL verified the
current masked contract and a null contract after a past confirmed termination,
with the future contract still in place. After applying the migration to the
local database, the same browser export selected the current contract, returned
`Skyddad person` and retained the filters and export permission boundary.

## FV-GR-074 concurrent changes during export

The report selection and secondary row enrichment are separate reads. A
deleted or missing unit or invoice between those reads previously produced a
CSV with unverified blank enrichment. Both readers now require each selected
ID exactly once and the route uses its existing retriable HTTP 503 response
if the second read cannot confirm the report. Legitimately absent invoice
period values on a verified invoice remain blank. Targeted tests inject
missing and duplicate rows and verify that failing exports return no CSV
attachment or successful export audit.

## FV-GR-077 property details during reporting outages

The additional occupancy query on the property detail made its editing and
related operational actions unreachable whenever the report query threw.
The property view now keeps its independently loaded details and actions and
shows a local availability message for this report. A server-render fault
test rejected the actual page before the fix, then verified property data,
editing and sanitized Swedish status after the fix.
