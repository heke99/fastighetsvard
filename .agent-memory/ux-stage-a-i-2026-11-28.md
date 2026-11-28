# UX continuation A–I
PR #20; branch ux/portal-foundation-stage-a. Synced main e49c5f8c254015ab7e0b5d7f8c963f6a7399b9e2 via merge fad8b4132ab40a2434f613faae9047dad88cded7; retained the concurrent FAD emergency contact, cleanup, staff relation pagination, and config changes. No new migrations or production deployment.

## Implemented in this continuation (not all acceptance-verified)
- B/C: property chooser and exact per-property counts (units, rented, published listings and open maintenance) gated independently by canonical permissions. Organization-wide figures clearly labeled separately. No new write permissions.
- D: focused property and unit overview, existing edit/delete forms retained in detail, links to scoped listings and maintenance, server-side object number/address search across the permitted inventory, exact preselected unit, listing filters by property/unit.
- E: exact property/unit/person maintenance filters; protected person filter requires persons:read, current organization, superadmin for protected records and audit. Canonical status transitions unchanged.
- F: radio category tiles, subcategory-based title suggestions, mobile camera input, prior controlled values and file validation preserved.
- G: person card with permission-gated contracts, invoices, maintenance and paginated application history; targeted list links and contact actions. Protected identity rules retained.
- H: focused application detail with existing status transitions and offer actions, listing filter/back navigation and offer expiry. Explicit detail revalidation after canonical mutation.
- I: signing code expiry returned by existing service; advisory countdown; signing steps, distinction between own signature and whole contract, controlled termination date/reason/confirmation and summary. Existing OTP verification and consent unchanged.
- Tests: tests/ux-person-workflow.test.ts adds actual mocked protected-person authorization cases and source invariants.

## Verification and remaining work
Earlier revision b4aa4fcefef68cee7a5c5e39db788c130392f05e passed verify (lint/types/unit/concurrency/build), database and security; E2E cancelled by newer pushes. Merged revision fad8b4132ab40a2434f613faae9047dad88cded7 failed typecheck (nullable user closure, conditional PostgREST select parser). Corrected in 31206c36fa32ce86734a5a48484725005f593afb and 9dfdce39f7441f2b50d39e05f2e826df2133d130; new full CI required. Do not merge or mark ready until exact-head CI, authenticated browser tests and permission-denial checks pass.

A–F not fully closed: remaining UX items include global search, full role-specific shell, autosave and listing image preview/reorder, large-result pagination, full detail workflows, maintenance assignment/SLA/communication/media, additional mobile/accessibility verification and all individual UX acceptance reconciliation. G–I initiated, not complete. J–O not yet implemented as complete phases. Keep original UX IDs; do not inflate closure counts. Next: fix any new CI findings, confirm branch against latest main, use disposable accounts for authenticated desktop/mobile and real end-to-end flows, then reconcile remaining UX work in small verified batches.
