# Property creation and editing — FV-GR-096, FV-GR-097, FV-GR-111

The owner creates properties through `PropertyCreationForm` and
`createPropertyAction`. The form retains the unconfirmed operation ID in
session storage. An exact retry after reload resolves to the same property
link. Changed data under the same ID is rejected. Clearing the operation
without a receipt requires the owner to acknowledge that they checked the
property list. Independent attempts are allowed at the same address.

Migration `20261203123090_property_creation_receipt_and_metadata` uses the
same `claim_idempotent_operation` and `complete_idempotent_operation`
protocol as listing creation. The service-only command checks the active
actor's organization and commits the property, audit event and ID receipt in
one transaction. Apply the migration before starting the new app. The older
app can still call `create_audited_admin_catalog_record` and its editor can
still omit the newer optional fields without clearing them.

Postcode, municipality, energy class and emergency number are loaded and
edited in the existing versioned command. Explicit empty optional values clear
the corresponding field. The owner can hide a property with a previously
accepted invalid identity or construction year if those invalid values match
the stored record. The original property version still applies. Correct the
fields before making the property public again.

Local verification on the combined owner candidate, 2026-12-03:

- Chromium with a synthetic owner discarded the response after the database
  committed. A changed retry after reload was rejected. An exact retry gave
  the original property link. PostgreSQL held one creation audit and one
  receipt. A separate property at the same address remained possible.
- The owner edited all four metadata fields and cleared the emergency
  number. Anonymous catalog and property pages showed the corrected energy
  class and postcode. Blank names were rejected during creation. An existing
  property with an empty name could be hidden and required a correction
  before republication.
- Two overlapping real service-role sessions issued the same operation. The
  second session waited for the first transaction, both obtained the same
  property ID, and exactly one property, audit and receipt were recorded.
- `supabase/tests/verify_property_creation_receipt.sql` and the existing
  grants, conflict-code, versioned editor and media cleanup SQL passed.
  Typecheck, lint and the targeted 92 unit tests passed.

Resume release verification on the exact candidate revision. This note
records local evidence and no production deployment.
