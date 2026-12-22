# K rental and move workflows

Base 3b5f2ae. Local work only. No external recipients or live fixture changes.

- K70 shares the applicant-facing active set across admin counts, list and portal. The individual admin status filters remain available for post-processing.
- K93–K94 enforce Stockholm days during appointment, direct end-date reduction, termination confirmation and completion. A dated historical entry on an active contract requires a reason. The actual day is saved separately from the registration timestamp. Early move-in keeps its own documented decision.
- K95 preserves the contract-start window and distinguishes appointments already passed and missing bookings. Dashboard and drill-down use the same permission-scoped filters.
- K96–K97 reject an open inspection at finalization and reject reversed or equal inspection times. Operators must explicitly resolve the booking via the audited schedule command before finalizing. Completion checks are transactional. No automated cancellation.
- K98, K99 and K107 keep server-provided fields and their version together on conflicting refresh. Inspection draft keys follow the termination and type. Unrelated inspection changes can advance the termination version without discarding the other draft. A saved operation gets a fresh token.
- K104 runs the existing FIFO helper under viewing locks on public reopening. K106 checks shared participants in overlapping groups for the same listing at reschedule and new booking. Existing receipts and cancellation remain available.
- K108–K109 link replies to exactly one status event. Historical answers display prior questions only when the association is unambiguous. No historical edits. K110 reviews deposit and notice period including null vs zero with rent and start date under existing locks. K111 labels automatic closure separately from explicit responses.
- K116 uses the selected contract's notice, fixed end and new start. Changing contracts resets confirmation.
- K65 assignment boundaries and K105 withdrawal choices remain business decisions. No inspector permissions were added. Existing linked viewing behavior remains unchanged on withdrawal.

## Evidence and release

- Initial synthetic SQL failures included missing promotion on publication, simultaneous inspections, after-end appointment, duplicate booking and missing historical question. Regressions ran in local rolled-back PostgreSQL transactions using the running Supabase stack.
- After 20261222000130–134 and 20261222000335, ten local SQL checks passed under supabase/tests/verify_*.sql covering viewing_waitlist_reopen, operational_property_scope, application_offer_lifecycle, function_grants, viewing_and_move_workflow, reletting_confirmed_end, listing_category, internal_transfers, business_conflict_codes and reviewed_rental_cutover.
- 93 focused Vitest cases passed in 11 files including k-rental, ux-dashboard-drilldown, uiux-dashboard-authorization, internal-transfers, fad-twelfth-batch-regression and application-offer-render. CHROMIUM_PATH=/usr/bin/chromium node scripts/e2e-rental-drafts.mjs passed isolated React form interactions at 320, 375, 768, 1024, 1280 and 1440. Synthetic refresh tests do not establish live authenticated journeys.
- Coordinate migrations and client rollout. 131 and 132 revoke authenticated calls to the obsolete unreviewed and incompletely reviewed offer and supplement signatures. Old clients fail closed. Keep these writes paused during application rollback. Do not restore legacy grants, delete receipts or rewrite historical responses. Use the reviewed client and a forward correction.
- Resume with authenticated staging browser checks using two independent sessions and the normal offer, cancellation, inspection and registration actions. Verify concurrent publication/booking, upgrade readback, storage, notifications and role breadth before release. CI, staging and production remain unverified here.
