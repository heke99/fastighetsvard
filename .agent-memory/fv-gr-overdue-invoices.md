# Overdue invoice worklist — FV-GR-091

`20261203123170_align_admin_overdue_invoices` puts the report's overdue balance
rule in one database function. Issued invoices in an eligible source status
are overdue when a positive balance remains past the due date in Stockholm.
Credit notes, an invoice due today and invoices without a balance stay outside
the overdue worklist. The classification preserves the invoice's source
status, so a partly paid overdue invoice still reads Delbetald. The explicit
status filter continues to query the source status.

The dashboard count and Alla förfallna use the service-only
`admin_overdue_invoices` view. The report workspace and currency totals use
the same calculation with their existing date and scope. Apply the migration
before starting the new app. No invoice or payment rows are modified by this
migration.

## Local verification on 2026-12-03

- Chromium with a synthetic owner on the local candidate ran the ordinary
  admin dashboard, linked worklist and report after importing five synthetic
  invoices through the invoice sync API. Three genuine overdue invoices
  appeared in each. The date-today and zero-balance controls stayed outside
  the worklist. The report showed a partly paid outstanding balance of 5 200
  SEK. An actual tenant account could not access the admin list.
- `supabase/tests/verify_admin_overdue_invoices.sql` covers source status,
  permissions, cross-organization filtering, credit and zero-balance
  exclusions, currency isolation and the Stockholm day boundary. It passed
  with the report, external snapshot and both grants suites. Typecheck, lint
  and 23 targeted unit tests passed.

SYS-15 is a separate import concern. The effective total and paid amount can
be inspected in `persist_external_invoice` before saving, after the source
revision check and with the current row locked for updates. Inserts default
an unspecified paid amount to zero. Updates preserve it when omitted. The
invoice snapshot has no separate amount for write-off or offset, so recognized
exceptions need accounting input before changing the import rule. The API,
sync worker and locked review decision share this command.

Resume on exact revision CI and the release migration gate. This entry
records local evidence and no production deployment.
