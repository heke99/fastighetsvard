# FAD follow-up batch 4 — 2026-11-30

15 independent previously reported findings. Main base 5e69eb9. This work adds actual defensive changes and focused regression tests; not a declaration of full acceptance.

| ID | Change and evidence | Remaining |
|---|---|---|
| 002 | Exact 15 MiB listing and 10 MiB maintenance metadata boundaries, staging ticket tests. | Real maximum-sized hosted upload. |
| 005 | Cleanup continues after an individual acknowledgement transport error; regression of fencing. | Real storage failure/retry E2E. |
| 017 | Shared strict active-offer predicate, person scope, exact expiry and terminal status render tests. | Full browser workflow. |
| 030 | Rollback-only SQL export fixture >1200 invoices, messages, notifications with other-person isolation. | Verify all original data categories. |
| 031 | Effective catalog rent filter/order projection and existing SQL fallback/override suite. | Public UI journey. |
| 035 | Real server page render with PostgREST timestamp string and version-bound activation action. | Authenticated activation acceptance. |
| 040 | Avoid potentially broken public link in editor; scoped preview and unauthorized render test. | Actual draft preview/browser. |
| 044 | HMAC preview tampering regression. | PR53 import recovery acceptance. |
| 045 | Quoted multiline CSV and malformed rent regression. | Actual imported representative data. |
| 046 | Payment review remains open on canonical review result. | Real provider/DB workflow. |
| 049 | Explicitly explain manual publication for legacy SCHEDULED, no new transition. | Verify existing scheduled records with owner. |
| 057 | Additional partial payment cannot replace authoritative invoice paid snapshot. | Reverse-order provider integration. |
| 060 | Trim phone fallbacks; guest receipt regression. | Real external mail intentionally disabled. |
| 071 | SQL excludes cancelled notices and doesn't count contract starts as completed move-in. | Completed move-in date boundary acceptance. |
| 072 | Real report page render confirms export permission and existing API/SQL denial. | Browser acceptance. |

No new migrations or production data edits. All new tests must pass before any status upgrade.