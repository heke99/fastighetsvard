# Filter navigation and contractor calendar — 2026-12-09

The published build preserved uncontrolled filter inputs across client-side
navigation while the results used new URL filters. Reproduced in listing
status, work order status and viewing period. The affected filter forms now
key their input state by the normalized active selection. Search submission
and browser history are covered by the Auth Chromium scenario.
The first main run exposed a stale viewing period on browser back even after
the form key change. The three selects now own their current draft and the
forms opt out of native persisted field values on history navigation.

Contractor pages and their layout share the workspace check before page
data loads. This keeps redirects and session-unavailable feedback consistent
when Next renders the layout and page concurrently. The calendar repository
and database keep their authorization checks.

Resume at `scripts/e2e-auth.mjs`, `tests/contractor-calendar-access.test.ts`
and the release PR. After promotion, check the three filter flows and
confirm a fresh signed-out calendar request does not emit a runtime error.
