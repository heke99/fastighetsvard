# FAD follow-up batch 3 — 2026-11-30

15 independent IDs, not 15 closed findings. Actual changes and targeted tests. Main base c5482d9. No new migration or hosted data mutation.

| ID | Change or proof | Outstanding |
|---|---|---|
| 007 | Correct financial UI copy; no claim of automatic provider connection. | Real provider acceptance. |
| 012 | Source regression for public viewing and staff workspace; existing SQL and authorization suite. | Full booking/cancellation/move journey. |
| 023 | Safe same-browser recovery navigation context carried through reset and cleared. | Cross-device recovery return not supported; real email browser acceptance. |
| 024 | Guard invalid display timestamps; DST regression. | Full date inventory. |
| 027 | Existing first-contract navigation regression; keyboard escape from account menu. | Browser first-contract journey. |
| 032 | Darker property status text and consent controls; targeted token checks. | Actual contrast measurement across all states. |
| 041 | Recovery email, registration fallback focus, consent and radio error associations. | Screen-reader/keyboard browser test. |
| 048 | Preserve cents, missing amounts and currency display. | Real invoice page acceptance. |
| 054 | Stale property and unit action regression plus existing listing editor. | Full browser write/audit readback. |
| 070 | Executed OpenAPI document schema assertions for all five JSON writes. | Schema-generated client integration. |
| 078 | Currency totals regression and existing separate dashboard aggregates. | Real credit/cancellation dataset. |
| 085 | Coapplicant form accessible error and identity regression. | Actual two-account invitation journey. |
| 110 | Native reset persistence regression and accessible registration fallback. | Actual failed browser submit. |
| 123 | Strict shared API calendar/timestamp/range validation. | Authenticated HTTP acceptance. |
| 126 | Clear shared-address group explanation and identity regression. | Physical property identity is not inferred. |

CI must pass for this exact head before any closure or release.