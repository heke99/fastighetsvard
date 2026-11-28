# Maintenance personal reading and manual service date — 2026-11-28

## Scope and semantics

Root explicitly authorized the two remaining E items recorded in the older UX A–F checkpoint: staff unread communication and an optional service target. This implements those concrete behaviors; it does not reconstruct the unavailable UX-001–280 register or define phase O. No CI, commit, push, hosted migration or production write was performed by this work unit.

- Reading is **personal per active staff user**, never shared across the team. The original resident-linked request and new explicitly resident-authored comments have separate receipts. Exact displayed comment IDs are acknowledged; there is no timestamp watermark that could include an unseen concurrent reply or an unvisited history page.
- The original request receipt includes the displayed title/description/category/creation content hash. An altered initial snapshot rejects with PT409. A duplicate receipt is harmless. Browser/server caller parameters cannot choose another reader or organization.
- A mounted client observer acknowledges only items actually intersecting the viewport while the document is visible. Server rendering and prefetch never acknowledge. Detail links disable prefetch; the observer remounts for each request/content/message snapshot and uses a zero intersection threshold for long text on mobile. Failed acknowledgement offers explicit retry; a changed initial snapshot offers reload.
- Queue badges and `olasta=1` mean unread **for the current staff user**. Opening one case does not acknowledge another case or another user's items. Old comments with no reliable origin remain visible but are not guessed to be resident messages from historical names or later account roles.
- The existing `add_shared_maintenance_reply` stores the canonical `p_person_id` as nullable `MaintenanceComment.authorPersonId`. The existing idempotent reply wrapper continues to call that same function. Internal/staff comments do not become resident unread items.
- `MaintenanceRequest.serviceDueDate` is an optional manually selected calendar date; existing rows retain NULL. No priority-based duration, inferred SLA, booking substitution, automatic customer deadline, status transition or customer notification is introduced. The calendar boundary is Europe/Stockholm. Labels distinguish absent, upcoming, today, passed, and an already closed request.
- Staff with existing global `maintenance:update` plus read permission can set/remove the date. The date has its own integer version, row lock and atomic audit record. A stale version returns PT409 without replacing another user's edit. Invalid dates such as February 30 are rejected. Inputs survive ordinary/transport errors and removal is deliberately confirmed by saving the cleared date.
- A final review found that an unrelated read-receipt refresh could update the deadline heading while leaving a pristine form on an older version. The form now adopts a higher server version only while pristine and not pending. In-progress input remains unchanged and is still protected by the version conflict.
- The queue retains the existing canonical `listAdminMaintenance` relation hydration. Its scoped SQL page applies search/status/category/priority/property/unit/person/oldest/unread/date filters before pagination and returns exact totals even on an empty page. Existing person-filter permission, same-org, protected identity/system-superadmin and access-audit boundaries also apply to direct RPC callers.
- Review of the touched history found an existing protected-name leak through stored `authorName`. History no longer selects that field; authors are hydrated through the canonical organization-scoped User→Person label helper. Protected, missing and foreign linked identities receive safe labels without email fallback.

## Files and forward schema

- `src/app/admin/felanmalan/page.tsx`, `state-actions.ts`
- `src/components/admin/MaintenanceReadObserver.tsx`, `MaintenanceServiceDueForm.tsx`
- `src/lib/maintenance-staff-state.ts`, `src/lib/repositories/maintenance-staff-state.ts`
- Narrow authorized change to `listAdminMaintenance` in `src/lib/repositories/admin-records.ts`; scoped author hydration in `maintenance-workspace.ts`
- `supabase/migrations/20261128230000_maintenance_staff_read_and_due_date.sql`

The Supabase CLI created `20261128185932_maintenance_staff_read_and_due_date.sql`; its process then reported the known PostHog shutdown timeout. Before any apply, root explicitly authorized moving this new file to version 230000 so it follows the independent 220000 conflict-code migration. No previously applied migration was renamed or replayed.

The migration adds only the optional date/version, explicit comment origin and an RLS-enabled personal receipt table. Direct table access to receipts is revoked from browser and service roles. Three session-derived RPCs grant EXECUTE only to authenticated, with no PUBLIC/anon/service_role grant:

- `current_staff_maintenance_queue(jsonb,integer,integer) RETURNS jsonb`
- `acknowledge_current_staff_maintenance(text,text[],text) RETURNS integer`
- `set_current_staff_maintenance_due_date(text,date,integer) RETURNS jsonb`

Root owns the exact shared grant allowlists. `NOTIFY pgrst, 'reload schema'` precedes commit. Apply 230000 after 220000 and before the new application uses the RPCs. The existing reply function signature remains compatible with the prior application.

## Verification executed and handoff

Executed after the final source fixes:

- `npx vitest run tests/ux-maintenance-staff-state.test.ts tests/ux-maintenance-workspace.test.ts tests/ux-maintenance-actions.test.ts tests/ux-stage-b-f.test.ts tests/admin-person-relations.test.ts`: **66/66 passed**, five files. The new 33 cases cover strict date/version input, scoped session commands, permission/transport/PT409 failure, exact receipt arguments, idempotent replay, no SSR acknowledgement, filters/exact totals and historical sender privacy.
- `npm run typecheck`: **PASS**.
- `npm run lint`: **PASS**, 118 canonical migrations; 72 static RPC names, 52 authenticated, 66 service-only, zero anon.
- `git diff --check`: **PASS**.
- After the final pristine-form refresh correction, `npm run typecheck` and `npx vitest run tests/ux-maintenance-staff-state.test.ts` passed again (**33/33**). This was the sole later TSX change; parent/runtime were notified before the final build.

Parent reported the collected suite **72 files / 561 tests PASS** before that final narrow form correction. Root owns final whole-tree acceptance; the additional TSX correction has the targeted/type evidence above and an explicit runtime two-user check request.

Independent SQL review by the maintenance agent found no remaining authorization/locking blocker after explicit snapshot NOT NULL and true system-superadmin checks. Parent reviewed the observer; snapshot remounting, long-text visibility and copy corrections are included.

Application source is frozen. The maintenance agent owns `supabase/tests/verify_maintenance_staff_state.sql` and reported **PASS** on the final 230000 including the authorPersonId foreign-key index. The separate fresh database replayed all **118 migrations** successfully. The regression exercised real authenticated identities, personal/exact-snapshot receipts, staff/internal/legacy exclusion, foreign-comment denial, optional date/version behavior, filters/counts/page boundaries, protected-person auditing and a fake local owner role. Its first combined SQL run was 37/38: only the shared grant matrix needed the intentional authenticated-only exception for these three RPCs; root owns that matrix correction and final rerun. No product/function defect was found in 230000.

Runtime owns the full application build and browser cases: two-staff reading isolation, list/prefetch nonmutation, an unseen concurrent reply, mobile visibility, service-date set/remove/stale conflict and denial. Its executed final results must be recorded before calling runtime acceptance complete. No optional implementation work is planned; only concrete regression findings may reopen the source freeze.

The maintenance agent subsequently reported the complete final **118-migration replay and all 38 SQL suites PASS**, including the corrected shared grant matrix. No E product/function correction was required.

## Final harness boundary correction

A parent-requested read-only release inspection found that Node `pg` permits a connection-string `?host=` parameter to override the URL hostname. The former hostname-only checks therefore did not establish the promised local-only boundary. An in-memory Client inspection reproduced the mismatch without opening a connection. Root then authorized the narrow correction:

- `scripts/lib/local-db-url.mjs` requires `postgres:`/`postgresql:`, exactly `127.0.0.1`, and no query or fragment before any Client is constructed. Rejected/malformed URLs produce a generic error without connection credentials or the URL parser's input field.
- The three `e2e-ux-*` scripts and `verify-listing-media-claim-concurrency.mjs` use that shared guard. Application sources and SQL are unchanged by this correction.
- `/test-results/` is ignored by Git because the default fixture directory holds generated local account credentials and evidence. The current runtime uses an external private scratch directory; no checked-in credential was found.
- `tests/local-db-url.test.ts`: **12/12 PASS** for host override (including encoded key), hosted destinations, unsupported schemes, query/fragment rejection, accepted local URLs and credential-safe parse errors. Typecheck, syntax checks for all five `.mjs` files, Git ignore inspection and diff whitespace checks passed.

The runtime owner was notified before the shared browser-file header edit. A concurrent patch of new E scenarios was lost and immediately identified by the runtime owner; its resulting **0/0 run is not evidence**. This work unit stopped all browser/fixture writes and handed those files back so runtime could restore the scenarios while preserving the guard. Final browser evidence remains runtime-owned.

## Runtime-discovered form completion correction

The source freeze was reopened only for a reproduced browser failure: a service-date command committed and returned a complete successful Flight response, while the form remained at `Sparar …`. The same problem occurred without a concurrent read acknowledgement. The runtime agent's isolated probe 115 kept the real writes and exact receipts, removed only the full-page Flight data, and observed both set and clear complete with `aria-busy=false`. This probe establishes the cause boundary; it is not final acceptance of modified application source.

The narrow correction avoids a full-page RSC transition in the date action. It returns the canonical saved date/version and the server's calendar day in Europe/Stockholm. The editable form owns its displayed date label and derives absent/today/upcoming/overdue from that receipt and the displayed case status. Read-only users keep the server-rendered label. A separate display-version guard accepts a newer server snapshot even while the input is dirty, but never replaces a confirmed newer receipt with an older response. Dirty input and its expected version retain the existing conflict behavior.

There is no automatic reload after success: that would discard an unsent reply, note, status comment or work-order form elsewhere on the detail page. The existing precise read-observer semantics and every RPC/schema remain unchanged. At this checkpoint the read action still revalidated; the follow-up below removes that final unnecessary background refresh. Root independently corrected the reproduced maintenance query navigation with document links and an opt-in on its pagination.

Changed in this correction: `state-actions.ts`, `MaintenanceServiceDueForm.tsx`, `maintenance-staff-state.ts`, the due-label connection in `admin/felanmalan/page.tsx`, and `tests/ux-maintenance-staff-state.test.ts`. Root's simultaneous navigation changes were preserved.

Executed verification:

- `npx vitest run tests/ux-maintenance-staff-state.test.ts tests/ux-stage-b-f.test.ts tests/ux-maintenance-actions.test.ts`: **52/52 PASS** (35 + 8 + 9). Two added cases verify canonical set/clear receipts without RSC revalidation, the server's Swedish day across UTC midnight, and the resulting date classifications. Existing receipt/revalidation, authorization, exact-snapshot and PT409 cases stay green.
- `npm run typecheck`: **PASS**, repeated after the final display-version guard.
- `git diff --check`: **PASS**.

Application source is frozen again and both parent and runtime were notified. Runtime owns the fresh build and final browser rerun, including set/clear feedback, an unsent staff reply surviving both commands, pristine/dirty refresh behavior, denial/conflict and document navigation. Final whole-tree/browser acceptance must come from those runs, not the isolated probe.

## Final read-acknowledgement completion correction

Runtime 120 passed native query/detail/back navigation, personal exact receipts and the date command's authoritative feedback with an unsent staff reply retained. It then reproduced the same pending RSC transition when a successful read acknowledgement tried to refresh the whole page. The receipt itself was correct in the database. Root therefore approved the same narrow response boundary for that action.

`markVisibleMaintenanceCommunication` now awaits the unchanged session-bound acknowledgement RPC and returns success without `revalidatePath`. The exact shown IDs/hash, authorization, per-user isolation, error/retry handling and observer visibility rules are unchanged. A receipt does not promise or perform automatic synchronization of a colleague's date changes or other forms. Native list/detail/back navigation reads fresh state. A concurrent date change is detected by the existing PT409 version guard, with explicit reload obtaining the current version; unsent or dirty input remains in place until that explicit choice. Existing guards for any incoming newer props remain intact.

Only `src/app/admin/felanmalan/state-actions.ts` and its assertion in `tests/ux-maintenance-staff-state.test.ts` changed. Both read acknowledgement and date commands now return action-only receipts. No RPC/schema, observer, form component or harness changed in this follow-up.

Executed after this final change: `npx vitest run tests/ux-maintenance-staff-state.test.ts` **35/35 PASS**, `npm run typecheck` **PASS**, and `git diff --check` **PASS**. Source is frozen and runtime/parent were notified immediately. The final build and agreed browser acceptance remain owned by runtime; earlier probes or partial runtime results are not a substitute for that final run.
