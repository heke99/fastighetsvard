# FAD follow-up batch — 2026-11-30

15 separate findings, additional to PR56. Code and regression work; no claim of release or complete original acceptance until CI and deployed readback.

| FAD | Change / evidence | Remaining acceptance |
|---|---|---|
| 161 | Former tenant overdue invoice card and history links; hide current-home card if no current home. | Former tenant browser journey. |
| 164 | Featured mixed listing route, filter normalization and pagination; regression test. | Public browser journey. |
| 166 | Card projection for favorites, no detailed contact fields and only cover in mapped card; test. | DB-side cover-only projection and performance evidence. |
| 168 | Contract list differentiates missing and non-signable sources with guidance. | Browser signing journey. |
| 174 | Shared location helper preserves old unit and separates missing relation/common area. | Historical fixture readback. |
| 185 | Regression for independent webhook and integration relations beyond first page. | CI and actual DB fixture. |
| 186 | Regression for internal and contractor work-report required fields/confirmation. | Browser and persistence. |
| 223 | Submit controls min target and wrap. | Mobile interaction. |
| 224 | In-flow admin menu bounded to 60vh with scrolling. | Mobile save reachable. |
| 225 | Responsive tables constrain long links/actions. | Mobile keyboard/touch. |
| 227 | Work order form key includes canonical scheduled time; regression for snapshot. | Concurrent browser edits. |
| 228 | Contractor header and navigation flexible width, larger targets. | Mobile actual viewport. |
| 229 | Maintenance text wraps unbroken content across portal/admin. | Viewport tests. |
| 230 | Saved-search delete guard and stable independent grid/error live region. | Browser failure/refresh. |
| 231 | Shared labels distinguish object types and identically named properties. | Full picker coverage; contract view has no type projection. |

No production data modified, no new migration. Original status counts remain unchanged until evidence is verified.