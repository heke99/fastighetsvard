# Stage B — local catalog, portal balances and reports

F01 uses literal case-insensitive, trimmed city filtering before pagination.
The new Unit trigger covers incoming inserts and location updates without a
bulk rewrite of old rows. Review any existing address cleanup separately.
F02 scopes database counts and pages to the open debit flag and payable
statuses. Both history totals and payment actions use payableInvoice.
F03/F54–56 remount filters on navigation, allow decimal floor areas, share
range validation, and block saving unapplied values. F52–53 identify the
exported period and aggregate report currency in minor units.

Local tests include 103 invoice rows with credits, two pages of open balances,
two currencies and a settled invoice in PostgreSQL 17. Browser component
checks at 390 and 1440 cover restored criteria and stale saves. Verify actual
PostgREST city filtering and Next history on a deployed test build and reconcile
with a known billing export before exposing balances. No live data changed.
