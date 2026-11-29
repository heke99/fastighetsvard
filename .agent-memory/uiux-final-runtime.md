# UI/UX final local runtime acceptance

## Current verdict

**PASS for the recorded local release source. No unresolved product defect remains in this runtime acceptance scope.** This report records local evidence; the parent owns the 280-row completion matrix and production release. Remote CI, Resend DNS and external email delivery were deliberately deferred.

Final production-mode build: `yLF6IgLUin5vo6TEfqSBy` (job 277), based on Git integration `1df1bccec2150197fd55cb4beba37e0caa06980a`. Exact application/dependency SHA256: `6ea585b6d2628dfacd9c11a3ee0ba94384a3834ed68888e272d1c685f0713db2`. Canonical schema SHA256: `f63c90cc4cbb5a3260ace456b74ffa316a65763516aa23d7f322ca022592c70c`. Both source sets were stable throughout the build. The old Next process was proved stopped; one newly started owned process serves this exact build ID.

Complete machine-readable evidence, named scenarios, route patterns, execution hashes, source lineage and limitations are in `.agent-memory/uiux-final-runtime.json`. Private raw logs, screenshots and synthetic credentials remain outside the repository.

| Gate | Accepted result | Evidence and scope |
|---|---:|---|
| Independent functional scenarios | 34 / 34 | 6 runtime, 7 shared/public, 10 admin, 11 portal/contractor; real browser and domain readback, with the ZIP mock explicitly identified |
| Targeted existing regressions | 8 / 8 | Autosave, media, gallery/menu, search, organization/property scope and three maintenance workflows |
| Role/route layout coverage | 82 / 82 | 77 inherited from the accepted full build; 5 retested on the final build |
| Accepted layout observations | 574 | Seven widths: 320, 375, 390, 768, 900, 1024 and 1440 px; 609 executed including the final repeat |
| Accepted axe scans | 164 | 174 executed including the final repeat; zero violations, reviewed incomplete groups |
| Fresh canonical migrations | 126 / 126 | Separate template0 local DB, plus Auth 60 and Storage 39 platform migrations and seed |
| SQL verification suites | 47 / 47 | Every executed migration and suite SHA still matches final source |
| Real overlapping concurrency cases | 11 / 11 | Observer confirmed transaction blocking before release and exact committed domain/audit/outbox state |
| Existing CI scripts, run locally | 2 / 2 | `e2e-smoke.mjs` and `e2e-auth.mjs`; no hosted CI triggered |

## Evidence lineage and final closure

The broad functional, route and performance run used build `XMM1wM9PbOHsIvK4TvGrh` (job 261), application SHA256 `963b4f21c356d723b2758278015cd6ae3fca7da62b8338bedf8080765828821c`. The final build differs in exactly four application files:

| File | Final change | Direct final-build verification |
|---|---|---|
| `src/app/entreprenor/kalender/page.tsx` | Two calendar columns below sm with full weekday/date; seven columns above; day targets at least 44 × 56 px; real navigation semantics | Actual calendar scenario 281, seven widths, keyboard, 200% text resize and axe |
| `src/app/(portal)/mina-sidor/PortalNav.tsx` | Named generic div becomes a navigation landmark | Tenant and applicant overview routes, all seven widths and axe |
| `src/app/admin/layout.tsx` | Named role list gets legitimate group semantics | Owner overview and property list, all seven widths and axe |
| `src/components/admin/AdminPagination.tsx` | Named page-size list gets legitimate group semantics | Owner property list, all seven widths and axe |

All other application inputs, the complete schema and all ten patched renderer inputs are identical. The final five role/route pairs are owner `/admin`, owner `/admin/fastigheter`, tenant `/mina-sidor`, applicant `/mina-sidor`, contractor `/entreprenor/kalender`. This report does not claim that all 82 routes or all 34 scenarios were repeated on the final build.

## Shared navigation regression and reproducible renderer

A real same-path search-parameter navigation defect was reproduced with complete correct Flight data, finished backend work and a client transition that never applied. The reviewed minimal upstream React ping fix is guarded by exact installed versions/hashes and ten bundled renderer files. Webpack cache identity incorporates the patch manifest, and the production build verifies the actual App Router renderer emitted into browser chunks. An earlier candidate with patched installed files but stale emitted code was rejected and preserved as failed evidence.

The final emitted chunk is `static/chunks/4bd1b696-79ddb897472baad5.js`, SHA256 `7f6b41926892aa2bd04cffa85021201557c7a9acc7a741f6773638e3cac81108`. Its real emitted function passes synchronous render-phase ping, asynchronous ping and urgent-update checks. The warm final build reproduced the same patched chunk as the clean accepted build. Upstream commit and all ten installed hashes are recorded in the JSON and `.agent-memory/next-react-ping-backport.md`.

Job 280 confirms the actual report filter changes both URL and rendered period in 126 ms, with no pending requests or browser errors. Direct Flight, hard document navigation, signing page and real owner login also complete. The functional QueryForm scenario separately proves zero new document navigations, retained scroll and history Back behavior. No DOM state override, watchdog, timer workaround or GET-form replacement was used to make these checks pass.

## Functional acceptance

The 34 named results and exact loaded module hashes are retained in the JSON. The first full run passed 33 cases; the one remaining admin comparison case passed after isolated fixture identity and CRLF expectation corrections. No product behavior was weakened. The calendar case was then rerun on the four-file final source.

- Forms: real returned validation and transport errors retain text, selected files, native controls, confirmation state and OTP challenge; pending fields lock; destructive and leave confirmations behave correctly. A lost session is recovered by actual login in a separate tab, after which the same valid OTP succeeds without an earlier signature write.
- Admin: API scope/IP validation and revoke confirmation; staff in-app preview, preference rules, stale-audience rejection and exactly-once replay; local Auth invitation resend preserving identity; type-specific unit fields and inherited address; demo integration success/failure; viewing participants and protected identity; application comparison and canonical supplement request; contractor report review and durable DONE receipt.
- Portal: actual saved-search creation/edit/conflict/replay; literal inbox search and paging with isolated read receipts; notification preference persistence; real viewing booking/waitlist, calendar-file download, cancellation and promotion; invoice filters, clipboard, status timestamps, credit links and rejected unauthorized/private downloads; actual private Storage documents and versions.
- Public/shared: listing prefill, upload feedback, publish and copy; profile field/transport recovery, email identity and readable export; CSV mapping/stale preview/error download; password controls; conditional application fields and expired session; existing application state, unavailable copy, keyboard gallery and native mobile swipes in both directions.
- Work photos and reports: actual private Storage upload/download, exact bytes/hash, lost-response replay, before/after quotas and denials; actual filtered report summary/detail/export consistency, separate currencies, Swedish dates, protected masking and permission denial.

The ZIP success UI scenario is explicitly **mocked HTTP at the download boundary**, with `realProviderE2E: false`. Real authorization/URL rejection and independent archive-construction checks remain separate. Demo integrations likewise exercise the configured local demo adapter; they do not prove a real external provider.

The eight targeted inherited regressions are:

- `listing-autosave-and-conflict` — PASS.
- `property-and-organization-scope` — PASS.
- `public-catalog-gallery-and-mobile-menu` — PASS.
- `admin-search-and-query-filters` — PASS.
- `listing-media-upload-order-caption` — PASS.
- `maintenance-query-navigation` — PASS.
- `maintenance-personal-read-receipts` — PASS.
- `maintenance-service-due-conflict-and-permissions` — PASS.

The old global-search test now follows the real paged “Visa alla” link before checking its item. The media test waits for actual preview rendering and uses a unique caption in persistent synthetic fixtures. Real upload, order, caption readback, lightbox and download assertions remain intact. Earlier failing receipts are retained.

## Accessibility, layout and incomplete review

Zero unresolved standalone targets below 44 px, document overflow cases, broken visible images or duplicate IDs remain in accepted observations. Target measurements allow 0.5 px browser rounding. Every accepted route also has a 200% root-font text-resize check and ten leading keyboard Tab stops; dedicated functional tests cover dialog, confirmation, gallery, calendar and navigation focus. These measurements are not native browser zoom or a blanket screen-reader/WCAG-conformance certification.

The initial full audit found 149 repeated `aria-prohibited-attr` incomplete nodes: “Dina roller” 76, “Antal rader per sida” 48, “Snabbnavigation” 23 and “Välj dag” 2. They map exactly to the four corrected source files. All ten focused final axe scans have zero incomplete rules as well as zero violations. Other routes inherit their original recorded scans with this shared-source closure explicitly documented.

All 142 original color-contrast incomplete node details are accounted for: 44 measured representative cases, 84 additional nodes with identical paint rules, and 14 decorative aria-hidden arrows. Computed foreground/background measurements and conservative sRGB bounds for gradients/image overlays pass; representative screenshots were independently inspected. Textareas have readable text and placeholders with no interior obstruction after scrolling; portal signing links and fixed navigation remain visible and usable.

Six category-badge hit-test flags were diagnosed rather than suppressed. The badge is visibly readable, with a conservative contrast bound of 9.1959:1; the hit target is the same card’s intentionally enlarged link. Job 284 proved its pseudo-element is fully transparent, has no image/filter/shadow, uses normal blending and has opacity 1. This is a shared click area, not painted obstruction. No axe rule was disabled.

The only sub-44 px anchor exceptions are actual links inside prose or a consent sentence:

| Route | Link | Reason |
|---|---|---|
| `/felanmalan` | `mailto:felanmalan@faddebo.se` | Inline email link within explanatory prose |
| `/integritetspolicy` | `mailto:info@faddebo.se` | Inline email link within explanatory prose |
| `/tillganglighet` | `mailto:info@faddebo.se` | Inline email link within explanatory prose |
| `/skapa-konto` | `/integritetspolicy` | Inline privacy-policy link within the full consent sentence |
| `/mina-sidor/meddelanden/:id` | `/mina-sidor/felanmalan` | Inline help link within explanatory inbox prose |
| `/mina-sidor/meddelanden/:id` | `/kontakt` | Inline help link within explanatory inbox prose |

## Fresh SQL, isolation and concurrency

Job 249 replayed all 126 canonical migrations into a separate fresh database, then ran all 47 SQL suites. Final report compilation independently checks every recorded SHA against current source. Browser fixtures were preserved. Coverage includes report DST boundaries/currencies/protected identity/1201-row export, photo quotas and scope, portal ownership/read receipts, atomic staff communications, verified email/OTP invalidation, and maintenance sorting/paging compatibility.

Eleven concurrency cases use genuinely overlapping transactions. Observer readback verified blocking before commit for application duplication, viewing capacity, offer acceptance, contract versions, activation replay, worker claim locking, operation idempotency, listing creation, photo quota, identical photo content and staff-message replay. Exact final domain, audit and outbox counts are asserted.

The planned production read-only catalog/ACL verification was also executed successfully against the local database. That receipt does not claim production execution. No local test sent an external email or changed Resend DNS.

## Performance and scale — measured, not inferred

The before and after runs use the same isolated organization with 1201 properties, units, tenants and active contracts. Property page 25 is reachable; list results are not silently capped. Each route has six sequential production-mode browser runs; the first is warm-up and five are measured. P95 is the nearest-rank maximum of those five values. These are local scripted timings, not production latency or Core Web Vitals INP. After measurements belong to build 261 and are inherited across the four final markup/layout changes.

| Route | DOM-ready before p50 / p95 ms | After p50 / p95 ms | HTML bytes before → after | Main DOM elements before → after | Controls before → after |
|---|---:|---:|---:|---:|---:|
| `/admin` | 141.4 / 183.4 | 114.8 / 120.9 | 43784 → 43954 | 1288 → 1288 | 1 → 1 |
| `/admin/fastigheter` | 144.7 / 161.2 | 62.3 / 189.2 | 34086 → 35282 | 632 → 647 | 1 → 2 |
| `/admin/hyresgaster` | 124.8 / 137.8 | 92 / 101.5 | 39912 → 37590 | 1634 → 899 | 351 → 2 |
| `/admin/objekt` | 152.1 / 180.8 | 178 / 184.1 | 68195 → 69548 | 1812 → 1828 | 4 → 5 |

| Actual next-page click | Before p50 / p95 ms | After p50 / p95 ms |
|---|---:|---:|
| `/admin/fastigheter` | 89.8 / 108.7 | 78.5 / 91.8 |
| `/admin/hyresgaster` | 156.6 / 200.8 | 120.6 / 133.9 |
| `/admin/objekt` | 121.9 / 125 | 132.8 / 137.4 |

The tenant list reduces controls from 351 to 2 and DOM elements from 1634 to 899; its measured navigation is faster in this sample. Unit-list DOM-ready and pagination measurements are slightly slower. Both directions are retained; five local samples do not establish statistical significance or a universal performance improvement.

## Runtime-owned original findings

**UX208: before/after work photos — PASS.** Canonical private Document/work-order relations, immutable organization/order/phase/content-hash keys, five images per phase, JPEG/PNG/WebP at most 10 MB, actor/supplier/assignment checks and row-locked quota/replay validation. Staff read requires the proper domain permission/scope; contractors gain no raw Storage privilege. Three real browser scenarios verify exact bytes, authorized reads, foreign/tenant/raw-Storage denial, invalid content, quota, approval state and lost-response retry. Seven focused unit tests, the SQL suite and two real concurrency cases cover the same boundaries.

Service-only RPC: `register_contractor_work_order_photo(text,text,text,text,text,text,text,integer,text)` → text. Migration `20261128233000_uiux_work_order_photos.sql`, SHA256 `99fda7f838a658ade41a48b0a9b504b7c133af5edcc466a0187d253ef50b22df`.

**UX245–249: report workspace — PASS.** Swedish statuses; inclusive Europe/Stockholm date filters; equal-length prior period; paged keyboard-accessible property choice; unit-type filter; exact same-filter drill-through and complete CSV. Current occupancy is clearly a current snapshot, and dated cohorts explain their current statuses/balances. Credits retain their sign and currencies stay separate. One canonical SQL relation backs summary/detail/export; details avoid protected identities and operational links remain permission-gated. Actual browser export/drill-through agrees on SEK 800 and EUR 500 for the controlled fixture; denied tenant export and protected-unit masking are checked.

Service-only RPC: `report_workspace(text,text,date,date,text,text,text,text,text,text,integer,integer,timestamptz)` → jsonb. Migration `20261128234000_uiux_report_workspace.sql`, SHA256 `49ce047947524e276ea6c4b4e611b03c8ec4509b50e8f49c1720e43a23050f5c`.

## Limits and retained evidence

- Chromium is the only installed browser engine. Cross-engine, assistive-technology and native browser-zoom testing are not claimed.
- External PDF-network success was unavailable; the ZIP UI success boundary is explicitly mocked. Real external integrations and Resend delivery/DNS are not claimed.
- Actual local Auth, disabled-local-email signing OTP, private Storage, canonical database mutations and concurrent transactions were exercised with synthetic accounts only.
- Full earlier candidate failures, stale emitted-renderer diagnosis, the fixture/not-found correction, form-reset defects, receipt defects and closure reruns are retained in raw evidence. They are historical findings, not current blockers.
- Remote CI and production writes were not performed by this runtime work. Local owned services remain available for the parent’s next authorized release checks; only the runtime owner stops/replaces them.

The compact JSON references the exact build/process/navigation receipts, 34 functional and eight inherited scenario results, 82 normalized route patterns, final contrast review, SQL/concurrency suite names and before/after samples. It contains no synthetic credentials, person identities, OTPs or raw private logs.
