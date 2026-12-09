# Filter navigation and contractor calendar — 2026-12-09

The published build preserved uncontrolled filter inputs across client-side
navigation while the results used new URL filters. Reproduced in listing
status, work order status and viewing period. Repeated Chromium runs also
reproduced a stale period on history navigation with keyed forms and controlled
selects. The affected searches and filter shortcuts now use standard GET
navigation so each history entry gets its own document and canonical filters.
The forms opt out of browser-restored field values. Search submission, manual
selection and browser history remain covered by the Auth Chromium scenario.

Contractor pages and their layout share the workspace check before page
data loads. This keeps redirects and session-unavailable feedback consistent
when Next renders the layout and page concurrently. The calendar repository
and database keep their authorization checks.

Resume at `scripts/e2e-auth.mjs`, `tests/contractor-calendar-access.test.ts`
and the release PR. After promotion, check the three filter flows and
confirm a fresh signed-out calendar request does not emit a runtime error.
