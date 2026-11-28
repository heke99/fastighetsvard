# UX runtime verification — local acceptance evidence

## Stage O — targeted local acceptance complete

Date: 2026-11-28. **All 9 affected browser areas passed: 6 existing scenarios rerun after concurrent PR #25, plus 3 new scenarios. The cumulative evidence contains 30 distinct passing scenarios: 27 prior + 3 new.** This is grouped acceptance of the explicit operational O scope. The original UX-001–280 criteria and original O definition remain unavailable; no numbered acceptance or independent FAD closure is inferred.

The final real browser signing run, job **159**, passed on the production build from job **157**, with **0 browser JavaScript errors** and no diagnostic DOM or response override. The build passed in **43.09 seconds**. Execution identity:

- Branch: `release/ux-stage-o`, integrated base commit `5250b218f255a3009731ada28fed641573579826` plus the reviewed local O changes.
- Application source SHA-256: `408b8c222c2c2e1b963981029dae5d1687ab74a062b7c2717129bd15aef079f8`.
- Next build ID: `v7tr4hfl_zlgmlJfOEVA2`.
- Final browser completion: `2026-11-28T21:16:11.672Z`.
- Manifest: `runtime/stage-o-native-final-build-source.json`; persisted index: `.agent-memory/ux-runtime-evidence.json`; scratch snapshot: `runtime/stage-o-final-verification.json`.

The earlier integrated build 148 used application hash `6913fd1816d6a11f85f0768a04c29142c7bf0a2903495bbb8f3292fccff320d6`. An exact manifest comparison proves that only the signing form and its new native reset helper changed before build 157. The eight unrelated targeted areas therefore retain their actual build-148 acceptance; the entire affected signing chain ran again on build 157. The final manifest was compared against all application inputs after acceptance and remained unchanged.

### Executed targeted matrix

| Browser scenario | Evidence job | Verified outcome |
|---|---|---|
| Contract signing: invalid code, expiry and resend — new | 159 | Actual local Auth, immutable PDF upload/publication and download, valid Stockholm countdown, wrong code and real expired challenge denied, retry state preserved, empty-field resend, fresh consent, exactly one bound signature, final UI and reload. Overview signing/source links also work. |
| Maintenance status perspectives — new | 150 | Staff list/detail/history/person card says “Väntar på hyresgäst”; resident list/detail/history says “Väntar på dig”; contractor wording remains correct. Mobile detail fits and domain status is unchanged. |
| Favorite and saved-search recovery — new | 153 | Rendered favorite pending/state, one stored favorite, portal removal, exact saved criteria, no email alerts, failed delete retained with retry, mobile feedback, cross-tab visibility refresh and canonical identity on resave. |
| Mobile navigation and overflow | 152 | Existing 390px resident/admin paths plus the affected 900px administrative lists fit their viewports. |
| Public catalog, gallery and menu | 154 | Actual filter-chip and first-page recovery clicks preserve search state, mixed `/lediga-objekt` contains rental and commercial fixtures, mobile resize closes the menu and releases scrolling, gallery/floorplan controls and real image bytes work. The suspected query-link failure did not recur. |
| Admin search/query and API keys | 152 | Real scoped filters render; active key returns 200, expired/disabled/revoked keys return 401 with correct labels. Only the active key records use. Invalid IP and tampered scope create no key. Raw keys remain private. |
| Maintenance creation/upload/private notes | 152 | Real resident submission, attachment bytes/hash, reply, private staff note and shared reply preserve owner/foreign visibility. Common-property location renders its canonical address and label. |
| Contractor lifecycle | 155 | A new order accepts, books its untouched Swedish 10:30 prefill while retaining 09:30Z, starts, stores `1,5` hours and `750,50` cost, then receives owner approval. Internal assignee remains; another supplier is denied. Mobile touch targets and overflow pass. |
| Application supplement and offer acceptance | 152 | A fresh application receives a staff supplement request, applicant response and Swedish offer deadline. Detail preview/cancel does not mutate; confirmed acceptance creates exactly one linked contract and reservation. |

All selected cases have a terminal passing result and zero browser JavaScript errors. Failed earlier candidate or setup attempts remain retained and are not counted as acceptance. The index identifies each selected result and source hash; per-job result copies are kept alongside logs.

### Signing failures discovered and resolved

The original incorrect-code response performed a native form reset: the consent checkbox DOM became unchecked while React still held `checked: true`. The first JSX `onReset` patch did not prevent it. Inspection of the installed React DOM implementation showed that delegated events are disabled during the commit that calls `form.reset()`. The final fix attaches a stable native reset listener through a callback ref and removes it during cleanup. Native required validation, operation submitters, resend `formNoValidate`, pending state and deliberate challenge-change resets remain intact.

Diagnostic 151 confirmed that a native listener received a cancelable event, set `defaultPrevented`, preserved the checkbox and allowed the full recovery chain. That run used an injected DOM listener and is **excluded from acceptance**. Real run 159 verified the actual built source without such intervention.

A separate real defect returned a naive UTC expiry timestamp. The database reported 600 valid seconds while a Europe/Stockholm browser already displayed expiry. The action now normalizes the authoritative timestamp to explicit UTC ISO. Final acceptance compares the displayed countdown to the actual database expiry within three seconds.

After each wrong/expired/missing-consent attempt, the stored signature count remains zero and the party remains unsigned. Resend cancels the previous challenge and clears code/consent for the new one. Only the correct new code plus renewed consent produces exactly one signature whose authenticated person, user, contract version, document hash and challenge match the canonical rows; the party and visible signed UI agree. There is no separate persisted consent boolean, and none is claimed.

### Test setup corrections and retained boundaries

Three harness assumptions were corrected without product changes: the homepage intentionally deduplicates cards, so favorite assertions cover the controls actually rendered; commercial fixtures use the canonical `livingArea` column; and a JavaScript Date must be bound as an explicit UTC ISO string when seeding a timestamp without time zone from a Stockholm process. The contractor's initial failing assertion occurred before browser/action execution. Its later real UI round trip passed and no booking product defect was inferred.

The parent reports the final frozen-source gate: **646/646 unit tests in 91 files**, typecheck, **118-migration lint**, function-grant counts **72/52/66/0**, **17 account checks**, **10 login checks**, **28 consistency checks** and diffcheck all passed. The unit log is `/tmp/faddebo-stage-o-accepted-unit.log`. The separate new seed rollback regression passed in job 131; it reseeded twice, repaired deliberate system-role drift, preserved custom roles and IDs, and proved complete rollback in the separate clean database. O introduces no migration or browser-database reset, so the established schema/concurrency evidence below remains historical rather than being claimed as a new broad run.

**External mail and Resend DNS are explicitly deferred by the user.** Captured OTPs came only from the disabled-provider local path. No provider acceptance or delivery, DNS change, real external email, hosted mutation or CI run was performed by this runtime agent. The parent owns commit/push/CI and final production release. The task's isolated services and evidence remain available until that handoff completes; synthetic records remain only in disposable local databases.

## Historical 27-scenario baseline — completed before Stage O

Date: 2026-11-28. Owner: runtime verification agent. The user's instruction is to finish all agreed work and defer new CI until that work is complete. This agent has triggered no CI, hosted migrations, commits, pushes, real email or production mutation.

**Local gate complete:** **27/27 distinct browser scenarios PASS**, final affected E batch **3/3 PASS with 0 browser JavaScript errors**, clean **118/118 migrations and 38/38 SQL suites PASS**, and **8+5 actual concurrency scenarios PASS**. Final production build 122 passed at 2026-11-28T19:47:53.319Z. The parent owns commit/push/CI/hosted release; none was triggered by this agent. Persisted evidence index: `.agent-memory/ux-runtime-evidence.json` (scratch copy: `runtime/final-verification.json`).

## Environment and reproducibility

The disposable stack runs repository-required Node 22.16.0, PostgreSQL 17.6, Supabase Auth 2.180.0, Supabase Storage API 1.26.0 and official Chromium Headless Shell 141.0.7390.37 through Playwright 1.56.1. Native services substitute for Docker because Docker is unavailable. Supabase platform roles, JWT helpers, Auth/Storage migrations, application migrations and canonical seed were installed in isolated local databases. Every account, person, property and file used in mutation tests is synthetic.

The final local PostgREST version is **14.2**, upgraded from 13.0.8 only after a native upstream HTTP 416-framing bug was reproduced. Parent/maintenance agents separately confirmed hosted production reports **PostgREST 14.5** through read-only `pg_stat_activity.application_name`. This is version evidence, not a production count>0/416 mutation test.

The scratch supervisor keeps PostgreSQL, Auth, Storage, PostgREST, a local Kong-equivalent gateway and Next in the same process/network namespace. Other executable cells cannot directly access that namespace's localhost. Queue requests are serialized through `runtime/requests/*.json`; result files and logs record completion. Credentials remain in mode `0600` scratch configuration and fixtures; they are not copied into this journal or git. Synthetic email uses the disabled-provider console path; there is no delivery-provider API key.

Reusable repository scripts:

- `scripts/e2e-stage-o.mjs`: focused real signing recovery, maintenance perspective and favorite/saved-search acceptance with loopback and disabled-email guards.
- `scripts/e2e-stage-o-work-order.mjs` and `scripts/e2e-stage-o-api-keys.mjs`: the fresh contractor/time/decimal and scoped API-key cases called by the affected baseline harness.
- `scripts/e2e-ux-fixtures.mjs`: eight synthetic account capacities, two organizations, property scope, applicant/rental/signing records, invoices, private documents, maintenance, assigned contractor/internal staff work orders, messages and public catalog media.
- `scripts/e2e-ux-browser.mjs`: real browser actions and canonical database read-back, with independent scenario cleanup and an explicit failure for unknown/empty requested scenario names.
- `scripts/e2e-ux-maintenance-scenarios.mjs`: final personal-read, navigation, service due date, race and read-only-permission workflows.
- `scripts/e2e-ux-concurrency.mjs` and `scripts/verify-listing-media-claim-concurrency.mjs`: real overlapping database connections and claims, owned with the parent/product agents.
- Shared `scripts/lib/local-db-url.mjs` requires postgres/postgresql, exact `127.0.0.1` and no query/fragment before constructing a client. This prevents pg's query-string host override. Default `test-results/` is git-ignored.

## Runtime-discovered defects and repairs

### Explicit service privileges

The existing CI owner `/admin` failed with `42501` because a server property selector directly queried `Property` without a SQL SELECT grant. BYPASSRLS does not grant table privileges. `20261128175523_explicit_server_repository_read_grants.sql` grants the inventoried server reads and required direct/SECURITY INVOKER writes explicitly. It does not grant browser writes. Its regression runs actual SET ROLE service_role reads and writes. Later photo-claim migrations deliberately revoke direct SELECT/UPDATE/DELETE on `ListingMediaDeletion`; INSERT remains for staging and cleanup uses fenced RPCs.

### Nonrecursive party policies

Authenticated browser traversal found `42P17` on Document reads due to Application↔ApplicationMember and Contract↔ContractParty recursive policies. `20261128182446_non_recursive_party_read_policies.sql` moves exact membership checks into boolean SECURITY DEFINER helpers, preserving the active current organization/person and existing global staff permissions. Authenticated-role SQL regression covers own and protected co-party access, unrelated users, global and scoped staff, foreign organization denial, direct documents and parent/party reads, and absence of write expansion.

### Deterministic conflicts must not use `40001`

The two-tab editor browser test exposed an issue SQL-only tests missed: intentional `optimistic_lock_conflict` SQLSTATE `40001` caused PostgREST 13.0.8 to retry indefinitely. A retained log sample had 732 identical errors from one PostgreSQL backend in 238 ms; accumulated retries eventually filled a temporary process log. No hosted data was involved.

The explicit migration `20261128220000_non_retryable_business_conflicts.sql` replaces exactly 15 intentional business-conflict raises in 13 canonical functions with PT409, preserving function metadata, owners, defaults, ACLs and genuine engine serialization failures. Both actual HTTP and UI now respond correctly: local13.0.8 returned 409/PT409 in 36 ms after the change, and local14.2 returned 409/PT409 in 32 ms. The real two-tab browser test preserves the first saved title and the stale tab's unsaved text while showing the conflict.

Primary references:

- https://supabase.com/kb/troubleshooting/high-cpu-and-infinite-transaction-retries-when-using-custom-error-codes-in-rpc-functions-77326b
- https://github.com/PostgREST/postgrest/issues/3673

### Recovery, cleanup and actual browser transport

Real partial upload/finalization found failed listing files retained `staged:true`, preventing retransmission. The corrected form retains the File and signed ID while resetting failed files to staged:false. Browser retry now produces one listing/audit and the intended media without duplicates. A lost create response similarly replays the same canonical operation and ID.

The native legacy Storage API returns generic HTTP 400 from HEAD exists() for an absent key, but info() returns explicit JSON statusCode 404. The worker now uses the small metadata fallback and accepts only explicit 404/NoSuchKey as absence. Unknown 400/403/500, transport failure or an existing object retain the fenced queue item. Full property-photo upload/adopt/replace/cleanup passed against actual Storage bytes; private preview allows authorized property-reading staff and denies anonymous, tenant and foreign-organization callers.

The local gateway required explicit same-origin CORS for browser signed uploads, robust aborted-request handling, and correct shared stdout/stderr log ownership. Local CSP now permits the exact loopback API origin for connect-src and img-src only under the existing strict local/non-Vercel conditions. Hosted CSP remains strict. These changes enabled actual browser upload and redirected private attachment preview without a CSP bypass.

### Public query navigation and upstream416

A real sv-SE filter-chip click received complete valid UTF-8 RSC but failed to navigate. Public query controls now use normal document anchors, consistent with the existing GET filter form. The final public browser scenario passed filter removal, page99 recovery, mobile current-page menu closure, image/floorplan dialogs, arrow keys, Escape and actual image bytes.

A separate page99 probe exposed malformed upstream PostgREST 13.0.8 HTTP 416: `Content-Length: 2` accompanied a larger PGRST103 JSON body, causing HPE_INVALID_CONSTANT/UND_ERR_SOCKET. The public repository already handled PGRST103 correctly. Official PostgREST 14.2/PR 4455 fixes this exact count=exact/out-of-range truncation. Only the local binary was upgraded. Warmed direct and gateway probes both then returned 416/PGRST103 with 147 actual bytes and `Content-Length: 147`. Hosted 14.5 is after this fix.

- https://github.com/PostgREST/postgrest/blob/main/CHANGELOG.md (14.2,2025-12-18)
- https://github.com/PostgREST/postgrest/pull/4455
- https://docs.postgrest.org/en/v14/references/errors.html

Official Supabase API privilege guidance and changelog were also reviewed during setup: https://supabase.com/docs/guides/api/securing-your-api and https://supabase.com/changelog . No hosted platform or Auth setting was changed.

## Final staff-state feedback and freshness contract

The final E browser work reproduced intermittent client transitions where a complete, valid UTF-8 Flight response and a committed mutation still left the form displaying “Sparar …”. Native response bytes, exact text-frame lengths, completed HTTP requests and fulfilled action results excluded database retry, transport truncation and encoding as the cause. An isolated action-only diagnostic settled immediately; that diagnostic itself is not counted as acceptance.

Both staff-state server actions now return their canonical result without a full RSC revalidation. The due-date form renders the exact returned date/version and server calendar day in Europe/Stockholm. Read acknowledgement updates personal receipts and feedback without refreshing other forms. This preserves dirty date input and unsent staff replies. Current colleague changes are read by explicit reload or normal document navigation; automatic real-time collaborator updates were never a requirement and are not claimed. An old version still receives PT409 and cannot overwrite a colleague's saved value. The pristine/monotonic incoming-props guards remain in the component; the final browser evidence establishes dirty-input retention, version conflicts and explicit fresh navigation, without claiming automatic collaborator refresh.

Final real-browser job 124 passed all three E scenarios after the actual product changes, without diagnostic response substitution: query navigation with 51 resident replies and real second-page/back/filter/clear clicks; personal receipt visibility/race/retry/permissions/mobile; two staff members setting/changing/removing dates, stale-write rejection, explicit fresh reload, exact overdue/upcoming/none filters, read-only mutation denial, and unsent reply preservation during acknowledgements and successful date set/clear. Screenshot evidence includes `maintenance-read-mobile.png` and `maintenance-service-due-date.png`.

## Completed database and concurrency gates

Maintenance agent's clean replay evidence (`runtime/clean-sql-results.json`, 089-final-clean-sql-rerun.log): **118/118 migrations and 38/38 SQL suites PASS**, including a separate Auth/Storage bootstrap, canonical seed and an empty initial outbox. An earlier35/36 run in the browser-filled database failed only because a legacy outbox test assumed no synthetic browser events; the clean run resolves that test-environment mismatch.

Real concurrency passed **8 business scenarios**: duplicate application, viewing capacity, offer acceptance, contract version creation, activation replay, SKIP LOCKED worker claim, idempotency, and same-operation listing creation replay with different slug candidates. Blocking tests observe an actual Lock wait before the first connection commits. Photo cleanup passed **5 additional cases**: legacy direct-worker denial, adoption commit/rollback versus cleanup, claim-before-adoption rejection, and parallel lease reclaim/stale-token fencing. Relevant post-PT409 reruns also passed.

## Browser evidence already complete

The browser harness uses real sign-in, visible form/navigation operations, API/storage delivery and database read-back. It does not infer success from source strings or merely from HTTP200. Representative successful job logs:

- 071: 19 owner admin routes, portal routes, scoped property/organization/protected-person boundaries, 390px mobile navigation/overflow.
- 072: 50/6 document paging, filter-before-page/reset, empty search, private PDF download and foreign denial.
- 089: focused message and notification open/read isolation; applicant with no active tenancy and contact fallback.
- 095: draft autosave/stale conflict; actual administrative joins/filters and dashboard drilldown routes; property photo lifecycle plus worker; actual private image decode/download and foreign denial.
- 102: full public query/gallery/mobile acceptance after the native PostgREST correction.
- 065: lost listing-create response; partial media finalize/re-upload; order/caption/dialog; delayed save+continue with Stay/Escape and preserved subsequent edit; normal save+continue/discard; partial maintenance upload/retry; lost reply response/retry without duplicates.
- 086: tenant maintenance create/upload/hash, resident reply, private staff note and shared reply with tenant/foreign visibility boundaries.
- 074: real prepared attachment action replay by same-org wrong person and foreign tenant is denied without creating files.
- 041: contractor accept/book/start/finish, 1.5h/material/cost read-back, owner approval and wrong-supplier denial.
- 039: full contract PDF/version/OTP/consent/signature/countersign/final signed artifact cycle.
- 040: reviewed tenant termination request creates exactly one pending termination while the contract remains active.
- 049: staff supplement request, applicant response, preview cancel without writes, confirmed offer acceptance and exactly one linked contract/reservation.
- 110: personal maintenance receipts. List/SSR/prefetch do not mark read; only visible original/resident messages do; a second staff member is independent; read-only staff can acknowledge without date controls; tenant/foreign action replay is denied;390px detail has no overflow. A delayed visible-snapshot acknowledgement followed by a concurrent new resident reply and lost response/retry marks exactly the originally visible comment once, leaving the unseen reply unread.

Do not count diagnostic Flight-response substitutions, 0/0 harness runs, interrupted infrastructure batches or assertions that failed before functional execution as product acceptance. Deliberate network-loss and partial-upload fault injection remains part of the verified recovery scenarios. Earlier completed independent scenarios remain valid; affected scenarios are rerun after their fixes.

## Historical source and parent gate handoff

Tested application source aggregate SHA-256: `deff9049586e6a0f2b5d460b85e113d14a29ecd2dc8d4617245afe02a653a551`. The manifest was compared again after the final browser batch; no application input changed. Next build ID: `3nA2WF5528XJO5yjsaiUj`. The parent separately reports the final full suite at **73 files/577 tests PASS**, plus typecheck, lint/function grants, account/login/consistency gates. All final runtime code, fixture and browser-script syntax checks passed. No optional broad rerun is needed after this evidence; changes made later must rerun the affected gates.
