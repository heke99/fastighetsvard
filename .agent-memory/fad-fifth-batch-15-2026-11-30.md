# FAD follow-up batch 5 — 2026-11-30

15 independent previously reported findings. Main base 0269df2. Actual defensive changes and targeted regression work; no claim of full acceptance.

| ID | Change / evidence | Outstanding |
|---|---|---|
| 018 | Deduplicate claimed IDs and in-process delivery lock; overlapping-worker regression. | Cross-instance lease expiry and receiver idempotency acceptance. |
| 019 | Reject retired/missing/non-deliverable subscription before transport. | Actual provider disable race. |
| 020 | Safe exact listing login destination with valid fallback. | Browser login journey. |
| 021 | Shared failure feedback and retry across favorite cards. | Browser network error. |
| 022 | Explicit recoverable DELETE result, validate response, idempotent absence. | Browser failure/retry. |
| 025 | Bounded scrollable mobile portal menu; existing keyboard and visibility checks. | Actual small viewport. |
| 026 | Single guest login action in all result states, preserves criteria. | Full login and saved-search journey. |
| 029 | Accurate document dates across UTC/Stockholm boundary; existing scoped file access. | Hosted file access acceptance. |
| 033 | Accessible reply error and empty-text guard; existing SQL reply deduplication. | Two-actor browser thread. |
| 037 | Mixed area sort label and commercial filter regression. | Mobile/desktop browser sizing. |
| 038 | Historical invalid deadline fallback and leap-day end boundary. | Historical data cleanup if necessary. |
| 039 | Stockholm month rollover/leap-year regression. | SQL comparison across boundary. |
| 042 | Reverse normalized conflicting identity SQL fixture; no writes. | Actual import browser. |
| 050 | Prevent overlapping read receipts and retain exact opened ID; existing actor-scoped tests. | Concurrent incoming message browser journey. |
| 052 | Open resend on expired confirmation, preserve input and allow another request. | Real email delivery deferred. |

No schema migration or production data writes. New tests must pass before any status upgrade.