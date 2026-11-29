# Original280 UI/UX findings — completed local acceptance and production delivery

## Verdict and authority

**All280 recovered original UI/UX short-title findings are implemented and locally accepted against their stated, explicitly derived criteria.** The canonical per-finding register is `uiux-completion-matrix.json`; each original ID/title is preserved and mapped to source, relevant regressions, grouped browser scenarios, rendered role/routes or explicitly bounded source evidence.

The user authorized completion, merge and production. **Every accepted finding is assigned to this production delivery.** Actual PR/main CI, production migrations, deployment and alias/live results are recorded after execution in the [canonical PR20 release journal](https://github.com/heke99/fastighetsvard/pull/20) and the new delivery PR. Read that journal for hosted status; this source record deliberately does not claim future deployment results or require another commit merely to record its own resulting SHA.

Resend DNS and actual external email are **deferred by the user**. No real recipients or customer test data were used. The separate FAD001–252 register retains its own scope and is not silently closed by this UI/UX work. The earlier operational O release remains delivered independently.

## Provenance

- Branch `completion/uiux-final-20261128` starts from main `42d47e49c4fda4ad676d66bebb3aa9a31bd08b1f` and integrates PR27 plus PR28/main `4e4e9cae4e93f62bd9474452c2861cde63921d50` through local merge `1df1bccec2150197fd55cb4beba37e0caa06980a`.
- The280 short titles were recovered from the previous UI/UX review. Their original detailed criteria were not available; derived acceptance is labeled in every row. The matrix is not a claim of280 independently executed E2E tests.
- Ownership:122 root,79 admin,73 resident,6 runtime. Shared contributions retain their canonical owner and do not increase the280 count.
- Final production-mode build277: `yLF6IgLUin5vo6TEfqSBy`; application/dependency SHA256 `6ea585b6d2628dfacd9c11a3ee0ba94384a3834ed68888e272d1c685f0713db2`; schema SHA256 `f63c90cc4cbb5a3260ace456b74ffa316a65763516aa23d7f322ca022592c70c`. No inputs changed during or after the build.
- Broad accepted build261: `XMM1wM9PbOHsIvK4TvGrh`. Only four application files changed afterward: contractor calendar, portal quick-nav semantics, admin role-group semantics and pagination-group semantics. All five affected role/routes were rechecked on277; the other77 retain exact unchanged-source evidence.

## Delivered behavior

The completed work covers role-specific administration, compact navigation and complete scoped search; property/unit/person detail views; listing creation, draft recovery, images, duplication and publication; applications, viewings, offers and participant status; portal navigation, invoices, documents, inbox, notifications and saved searches; signing recovery and durable per-party receipts; maintenance reporting, contractor calendar, private before/after photos and persisted work receipts; staff communication, integrations, API keys and readable audit history; scoped reporting/export; shared validation, input retention, pending states, focus, confirmation, mobile layouts, target sizes, contrast and scale handling.

The real browser work found and repaired lost input after returned server errors, disappearing work/signing receipts, a bundled React render-phase navigation stall, stale cached renderer emission, invoice reflow, standalone target sizes, mobile calendar width and invalid labels on generic elements. The fixes were re-exercised through their affected flows.

## Executed acceptance

| Gate | Actual result |
|---|---|
| Unit regressions |809/809 tests in107 files PASS;13 focused existing semantic/navigation tests PASS after the final markup changes |
| TypeScript/build/static |PASS;126 canonical migrations linted;55 account/login/consistency checks PASS |
| RPC boundary gate |83 referenced names,63 authenticated allowlist names,69 service-only names,0 anonymous application RPCs |
| Fresh database |126/126 canonical migrations and47/47 SQL suites PASS; exact file hashes retained |
| Real concurrency |11/11 overlapping transaction scenarios PASS, including photo quota/replay and staff-message replay |
| Grouped functional browser acceptance |34 distinct scenarios accepted through265 plus the fixture-only275 rerun;7 root,10 admin,11 portal,6 runtime |
| Complementary regressions |8 distinct scenarios accepted through267/272/274; includes autosave/conflict, media, public filters/gallery, complete scoped search, denial boundaries and three maintenance flows |
| Final affected functional check |Contractor calendar281 PASS; actual previously stalled report soft navigation280 PASS in126ms, no pending requests or JS errors |
| Rendered audit |82 effective role/route pairs at320/375/390/768/900/1024/1440 plus200% root text; full261 evidence with the five affected pairs rerun on277; no unresolved observed overflow, standalone-target or keyboard failures |
| Automated accessibility and incomplete review |Zero axe violations. All149 old semantic-label incomplete nodes map to four corrected labels, with zero incomplete rules in focused282.44 measured representatives cover142 original contrast nodes; numerical bounds, visual review and transparent card-link paint checks pass |
| Existing CI browser scripts, locally |Public smoke and real local Auth scripts PASS, including PR28 person-list behavior |
| Scale |Same isolated1201 properties/units/tenants/contracts before and after; complete last-page reachability,24 navigation measurements and18 real pagination clicks per phase |

These are compositionally documented passing outcomes. Initial failed candidates and fixture corrections remain traceable; they are not represented as one uninterrupted passing run. Owner evidence JSON/MD files specify exact build, harness hashes, row mapping, inherited historical evidence where applicable and source-review-only boundaries.

## Dependency repair

Next15.5.29's bundled React dropped a synchronous render-phase ping. A minimal reviewed upstream fix (`c0d218f0f3e02ed581f74096e56baa947213135d`) is backported to ten pinned vendored renderers. Full source hashes and exact version checks fail closed; cache identity changes with the manifest; a post-build guard executes the actual emitted App Router ping behavior.57 dedicated tests include original negative cases and compiled/minified artifacts. Build277 emitted `4bd1b696-79ddb897472baad5.js`, SHA256 `7f6b41926892aa2bd04cffa85021201557c7a9acc7a741f6773638e3cac81108`. See `next-react-ping-backport.md` for upstream provenance and removal conditions.

## Performance interpretation

Tenant-list inputs fell351→2 and DOM elements1634→899. Warm local page-ready median/p95 was124.8/137.8ms before and92.0/101.5ms after. The unit-list median increased152.1→178.0ms; property-list p95 also increased despite a lower median. Real click timings and all measurements are preserved in the runtime report. These small isolated samples are not production latency promises or Core Web Vitals INP measurements.

## Eight forward migrations

The release adds `20261128231000` portal completion, `20261128232000` staff communication, `20261128233000` private work-order photos, `20261128234000` reports, `20261128235000` verified-email identity/old-OTP synchronization, `20261128235900` complete unit choices, `20261128235930` scoped application prefill and `20261128235940` maintenance search/paging. All eight reviewed file hashes are retained in owner/runtime evidence. The pre-release production baseline was118 migrations; the target is the exact126-version/name set, with stored SQL and catalog/ACL/RLS readback after application.

## Explicit verification limits

External email delivery and Resend DNS remain user-deferred. Multi-invoice ZIP UI success uses an explicitly recorded HTTP mock; authorization, selection, error handling and archive behavior have separate regression evidence, but the actual external invoice-PDF provider transport success is unverified because local outbound DNS was unavailable. Real local private Storage document and work-photo paths were exercised.

Only the available Chromium engine was used. Viewport emulation and200% root text are not physical camera/hardware, native browser-zoom or all-engine testing. Configured contact/urgent numbers are shown only when present; no number was invented. Old unchanged business-command evidence is labeled as inherited rather than claimed freshly executed. These limits do not hide an observed unresolved UI defect.

## Release continuation

Consolidated local acceptance is complete. Commit and scan the exact final Git range; check fresh main; run the four PR CI gates; apply and verify the eight production migrations; merge with the expected head; verify four main CI gates and the exact READY deployment/three aliases/public smoke; observe the ordinary worker tick. Record actual hosted results in the canonical journal. No production customer fixtures, unsolicited messages, DNS edits or manual production-queue run are part of acceptance.
