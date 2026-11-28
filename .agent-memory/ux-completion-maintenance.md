# Maintenance and contractor UX completion — 2026-11-28

## Scope and boundaries

This checkpoint covers grouped E/K UX work on the existing `ux/portal-foundation-stage-a` branch. It does not claim closure of individual UX-001–280 IDs: the authoritative detailed numbered list was unavailable. No commit, push, remote CI, deployment, production data write, schema change or permission expansion was performed by this work unit. Shared build/browser/database verification is coordinated by the parent agent.

Canonical status machines, services and RPC mutations remain the source of truth. All new private reads enforce the current organization; contractor reads derive supplier identity from the authenticated account, never a query/form parameter.

## Implemented

- Admin maintenance list retains server-side title/# search, priority, category, property/object/person and open/closed filters, with an exact canonical status filter `lage`. Empty states distinguish no records and no matching filters. Person filtering retains existing authorization.
- Focused maintenance detail exposes current state, actual updated time, related work orders, allowed next transitions, tenant-visible communication, staff-only notes, and separately paged communication/history/notes (50 rows each).
- Status form requires an explicit expected status, uses the canonical transition list, validates comment length and required explanation cases, confirms closing/rejecting, and preserves input on ordinary and transport errors.
- Private image attachments use the existing authorized document route with a 60-second signed preview only for JPEG/PNG/WebP/AVIF. Organization, person/request linkage, storage prefix, protected-person exclusion and private/no-store headers remain enforced. Image dialogs are keyboard-operable; file download remains available.
- Admin and contractor work-order queues now use dedicated scoped, paged repositories, focused details, actual location/booking/access/report data, and canonical transition forms. Filters: `status`, `q`, `prio` (`prioritet` accepted), `entreprenor` (staff only), `tid`, `sort`, `sida`.
- Detail URL is `/admin/arbetsorder?order=<id>` or `/entreprenor?order=<id>`. Query context is retained on return links.
- `status=active` exactly matches dashboard urgent counting: CREATED, OFFERED, ACCEPTED, REJECTED, BOOKED, IN_PROGRESS. DONE (ready for control), APPROVED, INVOICED and CANCELLED are separately selectable. No extra SLA deadline is invented. Overdue labels use an actual past scheduled time and unfinished scheduled statuses only.
- Assignment choices show current organization suppliers; offering a job permits active suppliers only. Booking uses existing Stockholm date/time parsing. Completion reports validate time against numeric(8,2): 0–999999.99, at most two decimals. Existing cost maximum and optional-field semantics remain unchanged. Material and note fields are bounded to 4000 characters in the server parser as well as the UI.
- Contractor action requires a contractor role and session supplier, submits expectedStatus, and forwards only canonical contractor target states. No internal notes or additional tenant file access are granted.
- Supplier administration separates list, create and detail, adds server search/status/paging, scoped order counts, portal-account visibility and the existing canonical invitation flow.
- Out-of-range work-order/supplier pages recover to the first page. When PostgREST returns PGRST103, exact totals are recovered with one row under the same filtered query.

## Resolved schema mismatch

Review found that User has no firstName/lastName columns; Person owns names. The new `readWorkspaceUserLabels(organizationId,userIds,allowEmailFallback=false)` reads the organization-scoped User→Person relation. Protected or unverifiable linked people are masked. Email fallback is disabled by default. Work-order assignees and paged notes use this helper. With parent authorization, the same narrow correction was applied to both existing shared notes APIs, preserving their signatures and passing explicit organization scope.

## Verification executed by this work unit

At the final local verification on 2026-11-28:

- `npm run typecheck`: clean.
- Nine selected Vitest files: **68/68 passed**. This includes maintenance workspace (14), maintenance actions (9), private attachments (4), work-report parser (9), Stockholm work-order time (5), previous stage B–F (8), settings workspace (11), public completion (6), and existing admin person relations (2).
- `npm run lint`: passed; static checks observed 114 canonical migrations and function grants 66 static RPC names / 49 authenticated / 63 service-only / 0 anon. Migration changes belong to parallel work, not this unit.
- Regression cases cover session supplier/org isolation; protected/missing phone masking; scoped assignee names; scoped note author hydration; active-status/dashboard parity; server filters/paging and out-of-range counts; canonical action/concurrency failures; comment/report validation; private attachment authorization and MIME preview restrictions.

Native browser + real PostgREST/database smoke is delegated to the runtime verification agent. The runtime fixture was requested to include an internal assignee and an authored internal note. Check the shared final verification report for its final result; do not infer a production or CI pass from these local unit checks.

## Remaining integration notes

- Shared admin `changeWorkOrderStatusAction` still accepts optional expectedStatus for compatibility; all new UI forms send it. Same-status rebooking is limited by the existing RPC's status-based concurrency semantics. No new concurrency contract or schema was introduced here.
- Any full-suite/build/schema/RLS/security/browser gate failure belongs to the parent agent's final integration pass. No remote CI was started, in accordance with the user request to defer it.

## Final integration checkpoint

Parent reported source-freeze acceptance after all six new SQL suites and the photo-claim race 5/5 passed. The collected unit suite passed 516 tests, with clean types and lint/grants. This unit is frozen; the parent/runtime agent owns the remaining local CORS/browser upload acceptance and final release verdict. See listing-media-cleanup-claims.md for the additional D cleanup concurrency and mixed-version ACL correction performed after this UX work.

## Final E follow-up and database verification

The peer UX work subsequently completed personal unread communication receipts and explicit nullable service dates in migration 230000. These dates are manually chosen calendar targets and remain separate from work-order booking lateness; no priority-derived SLA hours were introduced. An independent real-role SQL regression verifies personal isolation, exact displayed snapshots, protected-person access/audits, service-date concurrency, bounded filtering/paging and raw-receipt denial. The final clean gate passed 118/118 canonical migrations and 38/38 SQL suites. See maintenance-staff-state-sql-verification.md for the complete evidence; the parent owns the updated aggregate browser/build report.
