# Eleventh FAD batch — 2026-11-30

Base: main a011e55d249cc7db811cf57236aa11e8ca9b1b4b, PR65. Main CI 46491262166: verify, database, security, e2e succeeded. Production deployment dpl_8Biu5FSf9UcQQkRwVeoQYiEbzvXf read back on all three aliases; exact migration set 139/139. No new migration in this batch; one rollback-only database test is extended.

15 distinct IDs — implementation and targeted regressions, not blanket original acceptance:

| FAD | Change / targeted evidence | Remaining original acceptance |
|---|---|---|
| 075 | Tenant listing retains scoped exact count for empty out-of-range pages; strict positive safe API paging with capped size. | Authenticated high-volume provider API journey. |
| 142 | Invalid/unsafe monetary values no longer silently become zero; exact minor-unit aggregation and currency separation preserved; trailing zero scale supported. | Provider-specific currency/rounding reconciliation. |
| 197 | Unknown and conflicting external contract references enter pending review; insert-ignore plus conditional unbound adoption prevents reassignment. Review receipt must identify exact scoped pending row. | Live provider duplicate/concurrency acceptance. |
| 198 | Active contract fallback filters by billing period before limiting to two candidates; ambiguous matches remain unlinked. | Historical provider fixtures and full lifecycle matching. |
| 200 | Import batch rows identify external system + ID, and response explicitly exposes retryability. Existing atomic idempotency retained. | External client retry acceptance. |
| 205 | Existing credit origin remains bound; conflicting origin requires review. | Accounting provider reconciliation and concurrent changes. |
| 207 | Contract review explains reference rules without person selection; reject irrelevant person ID, validate review ID/note. | Real authenticated provider-review journey. |
| 208 | Contact sync refreshes scoped identity telemetry without overwriting metadata or reassigning customer; failure becomes pending review. | Cross-command contact/mapping atomicity and source order are still open; do not claim completed provider acceptance. |
| 212 | Booking/cancellation cannot acknowledge success without verifiable RPC receipt. | Full authenticated browser journey. |
| 213 | Closed listings do not promote waitlist; SQL fixture extends closed-listing cancellation/rebooking proof and portal explains outcome. | Real notification delivery remains deferred. |
| 214 | Application detail renders main/co-applicant role and accepted count, including zero and unknown. | Both real authenticated parties and invite lifecycle. |
| 215 | Shared explicit termination lifecycle labels for admin and resident. | Real lifecycle acceptance. |
| 216 | Cancellation requires exact termination ID and CANCELLED receipt in addition to existing optimistic version/confirmation. | Authenticated withdrawal/replay lifecycle. |
| 235 | Media deletion requires explicit server confirmation before scoped delete; UI passes it only through confirmation form. | Browser destructive-confirmation journey. |
| 238 | Public application server enforces known enums, real date, bounded answers/income, and drops irrelevant conditional values; field errors displayed. | Direct DB command invariants and all authenticated input variants. |

Decisions: no production mutations beyond prior approved deploy; no real email, external provider calls, migration replay or reduced gate. Invalid pagination is an explicit 400 rather than silent normalization. New limits are 500/4000 characters and 999999999.99 income. No user-data cleanup. Source tests are identified as such; CI results must be read back at exact PR and main SHA before release.
