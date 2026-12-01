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
