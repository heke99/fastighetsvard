# Resident, applicant and contractor UI/UX completion evidence

## Status and scope

All **87 assigned original finding titles** have been reviewed and mapped. **All73 resident-owned rows are accepted for the verified release scope**; the14 supporting/joint rows have complete resident evidence and remain under their named primary owners for canonical acceptance. Final build `yLF6IgLUin5vo6TEfqSBy` passes the affected calendar and shared navigation reruns, while exact source manifests justify inheriting unchanged functional and route evidence from build261. The contrast review is complete. Root owns the canonical280-row matrix and production deployment. The machine-readable companion is `.agent-memory/uiux-final-resident.json`.

Branch: `completion/uiux-final-20261128`. Baseline: `42d47e49c4fda4ad676d66bebb3aa9a31bd08b1f`. Original labels come from the recovered `.agent-memory/uiux-completion-matrix.json`. No unavailable long-form acceptance detail is invented. The concrete acceptance statements below are the implemented interpretation of each recovered short title, preserving the canonical domain rules.

**Ownership:** resident owns the portal changes; admin owns staff communications, shared work-report actions and admin signing231–232; runtime owns private contractor photos208 and execution of the consolidated production build/browser suite. Joint rows explicitly name those boundaries in the JSON. Staff viewing attendees095 are admin-owned and are not falsely satisfied by resident booking changes.

Canonical owner reconciliation: UX064 remains resident-owned with the accepted root profile/settings contribution; UX207 remains admin-owned with complete resident contractor-detail evidence. The73/14 totals are unchanged.
## Final accepted scope

Build261 (`XMM1wM9PbOHsIvK4TvGrh`) executed all11 portal functional scenarios successfully in job265. Its full82-route audit266 passed81 routes and correctly found one calendar target-width defect. Final build277 (`yLF6IgLUin5vo6TEfqSBy`) differs in exactly four app files: portal navigation semantics, admin layout semantics, pagination semantics and the corrected contractor calendar. Schema and renderer are identical; no app/schema/gate file changed during the build. Portal actions/repositories/signing/invoice source and the exact portal11 module are unchanged. Their evidence is inherited on that explicit basis, not reported as a second full execution.

Job281 reran the real calendar workflow successfully on the final build: scoped today count, Swedish-midnight boundary, keyboard day selection, actual selected-day agenda, status groups and supplier exclusion. Job282 passed all five affected role/route checks across320,375,390,768,900,1024 and1440px, plus200% root text and keyboard checks, with no small targets, page overflow, axe violations, remaining aria incompletes or JavaScript errors. The original82-route corpus is completely accepted through its unchanged-source results and these targeted replacements; all82 routes were not rerun on build277.

Jobs283/284 and independent review close every original contrast-incomplete group. The44 measured cases cover142 audited nodes:44 directly measured,84 additional nodes sharing those exact styles and14 redundant decorative arrows. All meaningful text has a verified ratio above its threshold, and all12 representative screenshots independently reviewed by this agent show readable text. Six badge hit-test differences are the intended same-card transparent link layer; actual computed `::after` has transparent background, no image/filter/shadow, normal blending and opacity1. No axe rule was disabled.

UX188 acceptance covers ZIP selection/receipt/error retention, real ownership/private-URL negative API checks and independent production ZIP construction tests. The positive browser ZIP download mocks the HTTP boundary. **Real external PDF-provider transport is still unverified** because isolated DNS returned EAI_AGAIN. Emergency numbers remain configuration-dependent; contact/fallback behavior is accepted without claiming an actual on-call number was configured or called. Signatures used isolated local OTP transport; external email and Resend DNS remain deferred. Mobile camera availability remains device-dependent. These limits remain explicit in the accepted source/UI status.

Key artifacts are `runtime/uiux-functional-265-full.json`, `runtime/uiux-audit-266-full.json`, `runtime/uiux-final-build-source-accepted-261.json`, `runtime/uiux-final-build-source.json`, `runtime/uiux-final-functional-portal-contractor-today-groups-calendar-keyboard-and-scope.json`, `runtime/uiux-audit-focused-final.json`, `runtime/uiux-contrast-review.json`, `runtime/uiux-badge-overlay-review.json`, and `runtime/uiux-contrast-review-verdict.json`. The JSON contains exact build/module hashes, row-specific acceptance checks, route bindings and actual result details. This is grouped evidence plus source/behavioral review; it is not a claim of280 separately executed end-to-end cases. Production deployment and live verification remain root-owned.

## What was completed

- Added atomic saved-search editing/rename, complete criteria descriptions, preserved flags/creation time, optimistic conflicts and correct idempotent retry after an uncertain response.
- Added scoped inbox body/title search, complete case-conversation paging, important notices, authorized contextual links, unread navigation counts and a real voluntary in-app preference consumed by staff preview/dispatch.
- Added invoice paid/unpaid and year/month filters, actual payment-update time, credit/source links and an owned all-or-nothing PDF ZIP flow with retained selections after failure.
- Added document grouping by authorized home/contract, latest-version ordering and helpful private file-failure pages while preserving canonical document visibility.
- Added viewing meeting details, private UTC calendar downloads and explicit cancellation confirmation/focus, keeping internal staff notes private.
- Added the contractor today preview, status groups and Swedish-time month/day calendar with exact counts and bounded pages.
- Fixed real native-reset defects in profile, maintenance, coapplicant and termination/signing forms; added session recovery and unsaved-navigation handling without storing personal drafts in browser storage. Added maintenance telephone prefill, thumbnails, file states, room suggestions and receipts.
- Completed original-title review corrections: existing terms now precede signing controls; relevant consent/pets labels have44px targets; both current tenants and applicants have a fixed mobile bar with safe-area padding.

## Executed verification and historical checkpoints

The Node22 executable used is `/workspace/scratch/b3d7c0837d31/runtime/node_modules/node/bin/node`.

| Evidence | Executed result | What it establishes |
|---|---|---|
| Targeted 13-file Vitest batch, 2026-11-28 22:23:48 UTC |113 tests PASS | Portal repositories/actions/rendering, API validation, real quota-return interpretation, ZIP/ICS/date helpers and inherited recovery contracts. |
| Full TypeScript check in that batch |PASS | Types at that source checkpoint; the final aggregate build must cover subsequent small layout changes. |
| Focused 6-file batch, 2026-11-28 22:34:38 UTC |64 tests PASS | Resident helpers/API/repositories, completion actions, rendering and signing recovery after terms/consent corrections. |
| Applicant/tenant mobile navigation regression, 2026-11-28 22:46:43 UTC |1 test PASS | Both roles retain the fixed mobile navigation and former-tenant history access. |
| UTC rendering/helpers batch, 2026-11-28 23:02:02 UTC |3 files / 25 tests PASS | Naive UTC database instants render on the correct Swedish day, without changing business-date semantics. |
| Durable signing receipt rendering, 2026-11-28 23:10:53 UTC |1 file / 15 tests PASS | A fresh server render displays only the current person's persisted signature, with distinct remaining-party, completed-signing and active-agreement next steps. |
| `node --check scripts/e2e-uiux-portal.mjs` |PASS | Syntax of the initial eleven independent browser scenarios; this is not browser execution. |
| `supabase/tests/verify_uiux_portal_completion.sql` |PASS on the isolated real PostgreSQL runtime | Actor/organization scope, canonical edits, read-only privilege boundaries, exact filtering/paging, private viewing details, version ordering and supplier/day/month rules. |
| `supabase/tests/verify_staff_communications.sql` |PASS, admin/runtime-owned | Real dispatcher optional/important preference semantics and audited in-app communication. |

Local SQL receipt: `runtime/uiux-portal-staff-sql.json` in the sibling runtime directory. Migration231000 was applied with SHA256 `ed27682439939a6f57adb44d76d01f1965335abc0261bb3101e6b4ff2f7619e1`; the migration definition has not changed since that pass.

The113-test batch contains `uiux-resident-helpers`, `uiux-resident-api`, `uiux-resident-repositories`, `ux-portal-completion`, `ux-portal-rendering`, `portal-history-pagination`, `saved-search`, `ux-maintenance-portal-recovery`, `account-signing-recovery`, `portal-document-files`, `portal-former-tenant-nav`, `work-order-time` and `ux-portal-stage-a`.

Vitest prints the runner's local Europe/Stockholm time (UTC+01:00 on these dates). The times above and in the JSON are normalized to UTC; earlier report labels that incorrectly called the local times UTC have been corrected.

Baseline real-browser defects were reproduced by runtime before the fix: profile validation discarded typed phone/address without a Person write; a real returned termination validation error unchecked consent without creating a Termination. See `runtime/uiux-baseline-scan.json`, `runtime/uiux-retention-probe.json` and `profile-error-baseline.png`. These are baseline failures, not final acceptance passes.

## Candidate browser scenarios ready for runtime

`scripts/e2e-uiux-portal.mjs` exports `runUiuxPortalScenarios(ctx)` and never starts services or a browser itself. `scripts/e2e-uiux-final.mjs` owns local-only guards, authenticated sessions, build identity and execution. Each scenario is independent so a failure does not hide later results.

| Scenario | Concrete browser and backend checks |
|---|---|
| `portal-saved-search-rename-stale-criteria-replay` | Actual public-search save button, POST/PATCH, stale-tab409 and retained draft, atomic criteria identity change, old-row disappearance, unchanged creation/alert fields, replay, foreign-person404. |
| `portal-inbox-literal-search-paging-context-read-isolation` |55 real messages,50+5 pages, literal SQL-wildcard search, important overview, full-case link, only-opened read receipt, authorized maintenance deep link, foreign-content denial. |
| `portal-notification-preference-persist-and-restore` | Real preference action, DB readback, reload, exact restoration and truthful channel/importance explanation. |
| `portal-viewing-details-calendar-cancel-confirm-promotion` | Actual listing booking and full-capacity waitlist action; real ICS browser download with exact UTC instants, no internal note leak, tentative waitlist export, foreign404, focus/keep/cancel behavior and actual atomic waitlist promotion. |
| `portal-invoice-period-status-and-private-download-failure` | Real year/month/status filtering,875 remaining from1000−125, private/non-HTTPS PDF rejection, mixed foreign selection404 before fetch, duplicate422, missing-PDF404 and retained selection. |
| `portal-invoice-download-receipt-mock-http-boundary` | **Explicitly mock-backed UI evidence only:** selected IDs, actual browser ZIP file download, exact bytes and success receipt. It does not exercise the real provider or server downloader. |
| `portal-documents-group-version-download-and-failure-help` | Actual authorized home group, version2 before a newer-created version1, real private Storage download, missing-storage help page, foreign404 and search/type no-match behavior. |
| `portal-contractor-today-groups-calendar-keyboard-and-scope` | Exact supplier today count, month/day agenda, Swedish midnight boundary, keyboard day navigation, supplier exclusion, focused detail link and new/completed status groups. |

Runtime also owns native-reset/transport tests for maintenance/profile/signing/termination, work photos/reporting, all-role viewport/keyboard/a11y checks and final source/build identity. It was explicitly asked to verify terms-before-signing and both roles’ fixed mobile bar. All those candidate results remain pending until recorded by the runtime owner.

## Canonical database and access boundaries

The forward migration `supabase/migrations/20261128231000_uiux_portal_completion.sql` adds nullable, paired context fields and an importance flag to Message/Notification, plus `Person.optionalNotificationsEnabled`. Authenticated users can still mark only their own authorized records read, but now receive only `UPDATE(readAt)` rather than table-wide UPDATE; the real SQL tests prove they cannot rewrite body, importance or context. No read policy was broadened.

Actor-derived authenticated RPCs are:

- `set_my_optional_notifications(boolean)` →boolean.
- `update_my_saved_search(text,text,text,jsonb,timestamp without time zone)` →jsonb.
- `current_person_application_catalog_page(ApplicationStatus[],integer,integer)` →jsonb.
- `current_person_viewing_booking_details(text,integer)` →table.
- `current_person_inbox_page(text,integer,integer,boolean,text,text,text,boolean)` →jsonb.
- `current_person_inbox_context(text,text)` →jsonb.
- `current_contractor_work_order_calendar(date,date,integer,integer)` →jsonb.

The existing service-only maintenance-reply command keeps its original effects and gains only canonical request context on its notification. The canonical document catalog keeps its access predicate and adds safe grouping metadata/version order. There is no new caller-selected organization/person/supplier authority. Root owns central signature/type/grant integration.

Saved criteria changes atomically update the existing canonical hash identity instead of creating duplicate parallel searches. ICS excludes internal Viewing.notes because the published catalog intentionally keeps them private. Calendar month counts are computed before paging and Swedish-time boundaries include daylight-saving transitions. Profile email identity remains root-owned through supported verified Auth; this work never writes Person.email directly.

## Original finding mapping

All73 resident-owned rows below are **accepted with the verification scope recorded in the JSON**. The14 supporting/joint rows have complete resident evidence and retain primary-owner acceptance. The JSON distinguishes actual final-build checks from inherited build261 evidence; historical checkpoint sections retain earlier failures and follow-up work. `inherited` means existing behavior was inspected and retained, `changed` means this completion changed the implementation, and `joint` includes another named owner. Test codes refer to executed files listed after the table; absence of a test code means source review only at this checkpoint, with source review supplemented by the matching route audit. A test-file reference is not a claim of a separately executed transactional scenario for every original title.

### Portal overview and maintenance

| Original ID and title | Concrete acceptance | Source / disposition | Executed verification files |
|---|---|---|---|
| UX-053 — Separat startsida för hyresgäster och bostadssökande | Current active tenancy selects the resident overview; applicants get profile/search/application next steps. Former residents retain historical access. | OV, NAV; inherited; resident | NAV |
| UX-054 — Visa nästa hyra och förfallodatum direkt | The earliest unpaid invoice is directly visible with its actual remaining amount, currency, due date and payment-detail link. | OV, INVOICE; inherited; resident | Source reviewed; matching route audit PASS; scope below |
| UX-055 — Placera Gör en felanmälan högst upp | The resident overview presents Gör felanmälan in its first common-actions section before summary cards. | OV; inherited; resident | NAV |
| UX-056 — Inför en fast bottenmeny på mobilen | Both tenants and applicants have a fixed four-item mobile menu; destinations follow the role and safe-area padding prevents content obstruction. | NAV; changed; resident | NAV |
| UX-057 — Samla bostadssökning under ett eget menyalternativ | Search, applications, viewings, favorites and saved searches form a clearly labeled Sök bostad group in the account navigation. | NAV; inherited; resident | NAV |
| UX-058 — Visa olästa meddelanden i navigationen | Navigation shows a scoped combined unread count for messages and notifications on desktop and mobile; reading a list does not reduce it. | NAV, INBOX, SQL; changed; resident | INBOX, SQL; functional PASS265; final scoped acceptance below |
| UX-059 — Visa aktuell status för pågående felanmälningar | The overview shows the latest active maintenance requests with their actual status and direct detail links, alongside the complete-list path. | OV; changed; resident | Source reviewed; matching route audit PASS; scope below |
| UX-060 — Visa kontaktuppgifter till fastighetsvärden | The portal overview exposes the configured landlord contact details and contact page; no fictional organization contact is introduced. | OV, CONTACT; changed; resident | Source reviewed; matching route audit PASS; scope below |
| UX-061 — Gör akutnummer lättillgängligt | Emergency contact is visible on the resident overview and reporting entry; telephone links use configured branding. Missing configuration has a clear fallback. | OV, CONTACT, MAINT; changed; resident | Source reviewed; matching route audit PASS; scope below |
| UX-062 — Gör hyresavier och avtal enklare att öppna | Overview shortcuts, invoice cards and contract cards open the exact authorized record; records remain reachable after tenancy ends. | OV, INVOICE, SIGN, NAV; inherited; resident | NAV, RENDER |
| UX-063 — Ersätt fakturatabeller med mobilanpassade kort | InvoiceTable.module.css uses a relative named container and a container query to turn rows into complete labeled cards at available content width≤56rem, retaining balances, status and opening actions without clipping or page overflow at narrow viewports and enlarged root text. | INVOICE; changed; resident | RENDER |
| UX-064 — Lägg inställningar och profil i en samlad vy | Personal contact details, verified-email entry, exports and voluntary in-app preferences are available from the unified profile/settings page. | PROFILE, PREF; changed; resident with root contribution | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-065 — Visa felkategorier som tydliga valbara kort | Maintenance categories are labeled selectable radio cards with visible selection, keyboard behavior and adequate target size. | MAINT; inherited; resident | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-066 — Förvälj bostaden när hyresgästen endast har ett objekt | Exactly one available rental unit is preselected; explicit authorized unit selection remains possible where more exist. | MAINT; inherited; resident | Source reviewed; matching route audit PASS; scope below |
| UX-067 — Förifyll telefonnummer från profilen | The new-maintenance page loads the current person profile and pre-fills the telephone field; the user can edit it. | MAINT, PROFILE; changed; resident | RENDER; functional PASS265; final scoped acceptance below |
| UX-068 — Skapa automatisk rubrik utifrån valt problem när möjligt | Choosing a defined problem fills an empty or previous automatic title without overwriting an independently edited title. | MAINT; inherited; resident | Source reviewed; matching route audit PASS; scope below |
| UX-069 — Använd de underkategorier som redan definierats i koden | Selecting a category exposes its existing defined problem choices; changing categories resets the obsolete problem selection. | MAINT; inherited; resident | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-070 — Förenkla val av rum och plats | Room/location accepts common datalist suggestions as well as a free-text value, supporting private and shared areas. | MAINT; changed; resident | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-071 — Gör det enkelt att fotografera felet direkt | On mobile an image input offers the rear camera; normal multi-file selection remains available. Actual capture is device-dependent. | MAINT; inherited; resident | Source reviewed; matching route audit PASS; scope below |
| UX-072 — Visa miniatyrbilder och möjlighet att ta bort bilagor | Selected JPG/PNG/WebP files show object-URL thumbnails and individual remove actions; URLs are revoked; PDF files are clearly identified. | MAINT, RECOVERY; changed; resident | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-073 — Visa uppladdningsstatus och vilka bilagor som eventuellt misslyckats | Per-file upload status and partial failures remain visible. Failed slots can retry without recreating the saved case or duplicating confirmed files. | MAINT, RECOVERY; changed; resident | RECOVERY; functional PASS265; final scoped acceptance below |
| UX-074 — Visa akut kontaktväg vid exempelvis vattenläcka | Emergency guidance and configured contact appear before reporting. Marking urgency explains that digital submission does not replace an urgent call. | MAINT, CONTACT; inherited; resident | Source reviewed; matching route audit PASS; scope below |
| UX-075 — Spara formulärets innehåll vid valideringsfel | Native React form reset is prevented. Controlled values, consent and files survive returned validation and transport errors; retry retains operation identity. | MAINT, RECOVERY; changed; resident | RECOVERY; functional PASS265; final scoped acceptance below |
| UX-076 — Visa tydlig sammanfattning efter inskick | Successful reporting shows the submitted title, place, category/problem and emergency selection, plus the saved-case link. | MAINT; changed; resident | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-077 — Visa ärendenummer och vad som händer härnäst | The canonical response includes the request number; the receipt explains where status and replies can be followed, including partial attachment recovery. | MAINT, RECOVERY; changed; resident | RECOVERY; functional PASS265; final scoped acceptance below |
| UX-078 — Förenkla tillträdesval och information om huvudnyckel | Main-key access and pets belong to the access section, with independent clear choices and at least44px labels. Urgency is separate. | MAINT; changed; resident | Source reviewed; functional PASS265; final scoped acceptance below |

### Public-to-portal booking and saved search

| Original ID and title | Concrete acceptance | Source / disposition | Verification |
|---|---|---|---|
| UX-125 — Förenkla bokning av bostadsvisningar | An authenticated user books the published listing’s visible viewing directly; full capacity creates an explicit waitlist state, while the account view supplies details/calendar and confirmed cancellation. Canonical booking/promotion semantics remain unchanged. | VIEW; public listing booking; changed | Existing API/repository/SQL tests passed; portal-viewing-details-calendar-cancel-confirm-promotion now includes the actual initial public-page save/booking action; actual initial-action case PASS265; functional PASS265; final scoped acceptance below |
| UX-126 — Förenkla sparade sökningar och bevakningar | One clear save action persists the actual normalized search criteria, shows a receipt and opens a complete saved list with edit/rename. Existing alerts flags are preserved but an inactive email sender is never described as active. | SAVED; ListingSearch/SaveSearchButton; changed | Existing API/repository/SQL tests passed; portal-saved-search-rename-stale-criteria-replay now includes the actual initial public-page save/booking action; actual initial-action case PASS265; functional PASS265; final scoped acceptance below |

### Specific portal findings

| Original ID and title | Concrete acceptance | Source / disposition | Executed verification files |
|---|---|---|---|
| UX-161 — Hårdkodat akutnummer | Configured contact is implemented, not a claim that a real on-call telephone is configured or verified. Emergency phone comes from branding. Missing configuration tells the resident to use property-specific on-call details and distinguishes immediate danger112. | CONTACT, MAINT, OV; inherited; resident | Source reviewed; matching route audit PASS; scope below |
| UX-162 — Alla meddelanden markeras lästa vid inkorgsladdning | Only the explicitly opened message/notification gains readAt. List queries never mark records read, and recipients cannot rewrite message content. | INBOX, SQL; changed; resident | INBOX, SQL; functional PASS265; final scoped acceptance below |
| UX-163 — Dokumenttabell minst 560 px | Documents render in responsive cards grouped by authorized home/contract; no minimum560px document table remains. | DOC; changed; resident | DOC; functional PASS265; final scoped acceptance below |
| UX-164 — Dokumentlänkar liten text/begränsad klickyta | Open and download use full-size buttons; opening a new tab is announced in the accessible label, and missing files have an explanation. | DOC; changed; resident | DOC; functional PASS265; final scoped acceptance below |
| UX-165 — Profilfel saknar fältspecifik återkoppling | Profile validation trims/checks individual fields and exposes field-specific Swedish errors with aria-invalid/description links; failed values and focus are retained. | PROFILE; changed; joint | RENDER; functional PASS265; final scoped acceptance below |
| UX-173 — Huvudnyckel, husdjur och akutärende ligger i samma formulärsektion | Urgency is its own first fieldset. Main-key access and pets remain together under Tillträde, separate from emergency classification. | MAINT; inherited; resident | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-174 — Akutmarkering finns längst ner i felanmälningsformuläret | The emergency question appears at the top of the report form, with immediate configured contact guidance. | MAINT, CONTACT; inherited; resident | Source reviewed; functional PASS265; final scoped acceptance below |

### Invoices and documents

| Original ID and title | Concrete acceptance | Source / disposition | Executed verification files |
|---|---|---|---|
| UX-177 — Kopieringsknapp för OCR-nummer | An OCR copy control copies the exact number and reports clipboard success or failure accessibly. | INVOICE; inherited; resident | NAV; functional PASS265; final scoped acceptance below |
| UX-178 — Kopieringsknapp för bankgiro och belopp | Bankgiro and the actual positive unpaid remainder have independent copy controls; currency and amount formatting are explicit. | INVOICE; inherited; resident | RENDER; functional PASS265; final scoped acceptance below |
| UX-179 — Separera obetalda och betalda hyresavier | All, unpaid and paid invoice tabs filter on the server before count/paging and preserve the chosen period. | INVOICE; changed; resident | INVOICE; functional PASS265; final scoped acceptance below |
| UX-180 — Visa tydlig betalningsstatus och återstående belopp | Each invoice shows canonical status, original total, actual paid amount and calculated remainder; credit signs/currencies are retained. | INVOICE; inherited; resident | INVOICE; functional PASS265; final scoped acceptance below |
| UX-181 — Visa när betalningsinformationen senast uppdaterades | Detail shows the latest actual payment allocation/status-event time. Invoice updatedAt is only a clearly labeled fallback when no separate event exists. | INVOICE; changed; resident | RENDER; functional PASS265; final scoped acceptance below |
| UX-182 — Filtrera fakturor efter år och månad | Validated invoice year/month produce an inclusive start/exclusive next-period boundary before paging; malformed values safely normalize. | INVOICE; changed; resident | INVOICE; functional PASS265; final scoped acceptance below |
| UX-183 — Gör dokument sökbara efter namn och typ | Document title/contract-number search and document-type filter run in the canonical authorized catalog before counting/paging. | DOC, SQL; changed; resident | DOC, SQL; functional PASS265; final scoped acceptance below |
| UX-184 — Gruppera dokument per bostad och avtal | Cards group under the authorized home address and contract number; personally owned/unlinked documents have a separate label. Foreign contract metadata is excluded. | DOC, SQL; changed; resident | DOC, SQL; functional PASS265; final scoped acceptance below |
| UX-185 — Visa senaste dokumentversionen först | Within a contract/title/type document series, higher version comes first even when its createdAt is earlier. Group continuation across pages is explained. | DOC, SQL; changed; resident | SQL; functional PASS265; final scoped acceptance below |
| UX-186 — Förklara varför ett dokument eventuellt inte kan öppnas | Unavailable, unauthorized and storage-failure document routes return understandable private HTML with return/contact paths, without exposing provider errors. | DOC; changed; resident | DOC; functional PASS265; final scoped acceptance below |
| UX-187 — Visa kreditfakturor tillsammans med ursprungsfakturan | An invoice lists its credit notes, while a credit links back to its source invoice through the normal authorized detail route. | INVOICE; changed; resident | RENDER; functional PASS265; final scoped acceptance below |
| UX-188 — Möjliggör nedladdning av flera hyresavier samtidigt | The user can select1–10 owned PDF invoices for an all-or-nothing ZIP; batch ownership precedes guarded HTTPS fetching, and failure retains selection. | ZIP, INVOICE; changed; resident | INVOICE; functional PASS265; final scoped acceptance below |

### Contractor workflow

| Original ID and title | Concrete acceptance | Source / disposition | Executed verification files |
|---|---|---|---|
| UX-201 — Visa dagens arbetsorder direkt på startsidan | Contractor home shows today’s exact supplier-scoped count and first three booked entries, with access to the complete day agenda. | CAL, SQL; changed; resident | HELPERS, REPOS, SQL; functional PASS265; final scoped acceptance below |
| UX-202 — Separera nya, bokade, pågående och avslutade uppdrag | Explicit new, booked, in-progress and completed groups use canonical statuses and preserve supplier scope; all/active remain available. | CAL, WORK; changed; resident | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-203 — Lägg till kalenderöversikt | A Swedish-time month/day calendar provides counts, keyboard day links, month/today navigation and a paged agenda without the old50-row truncation. | CAL, SQL; changed; resident | HELPERS, REPOS, SQL; functional PASS265; final scoped acceptance below |
| UX-204 — Visa uppdragsadress med vägbeskrivningslänk | Assigned work order address has an encoded directions link; only authorized assigned address data is used. | WORK; joint; admin | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-205 — Gör kontakt med hyresgästen till en tydlig snabbåtgärd | Authorized tenant contact is exposed as an actionable telephone link in work-order detail; protected/person visibility rules remain authoritative. | WORK; joint; admin | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-206 — Lyft fram information om huvudnyckel, tillträde och husdjur | Work-order detail highlights access instructions, main-key consent and pets from the canonical request/order. | WORK; joint; admin | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-207 — Skapa en separat arbetsorderdetaljsida | Opening a contractor work order switches to a focused order detail with summary, current next steps and return-to-list path. | CAL, WORK; joint; admin | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-208 — Möjliggör bilder före och efter utfört arbete | Assigned contractors can add before/after photos through bounded signed private storage claims, with preview, retry and supplier/order authorization. | PHOTO; joint; runtime | PHOTO-OWNER; functional PASS265; final scoped acceptance below |
| UX-209 — Förenkla rapportering av arbetstid och material | Work reporting provides explicit time, material and cost fields and preserves them while submitting or retrying a failed response. | WORK; joint; admin | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-210 — Visa sammanfattning innan arbetsorder färdigmarkeras | A completion report summary and explicit reviewed checkbox appear before marking DONE; changing report content invalidates the review confirmation. | WORK; joint; admin | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-211 — Säkert tillfälligt sparande vid dålig internetanslutning | The current tab retains report values/consent through transport failure and blocks accidental departure. Server replay semantics are unchanged; private drafts are not persisted in browser storage. | WORK, RECOVERY; joint; admin | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-212 — Tydlig bekräftelse när arbetsrapport skickats | Successful reporting displays a saved-report receipt and makes the subsequent management-review state clear. | WORK; joint; admin | Source reviewed; functional PASS265; final scoped acceptance below |

### Signing and termination

| Original ID and title | Concrete acceptance | Source / disposition | Executed verification files |
|---|---|---|---|
| UX-223 — Gör signeringen till ett tydligt stegvis flöde | Signing shows read-documents, request-code and consent/sign steps with an explicit current step. | SIGN; inherited; resident | SIGN; functional PASS265; final scoped acceptance below |
| UX-224 — Visa de viktigaste avtalsvillkoren före signering | Existing rent, term, dates, notice period and deposit summary now appears before signing files and actionable code controls. | SIGN; changed; resident | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-225 — Visa maskerad e-postadress dit signeringskoden skickats | A successfully delivered challenge shows only its masked destination; failed delivery does not replace an already delivered usable challenge. | SIGN; inherited; resident | SIGN; functional PASS265; final scoped acceptance below |
| UX-226 — Visa signeringskodens återstående giltighetstid | The code countdown uses the returned authoritative expiry; expired-code guidance does not fabricate successful verification. | SIGN; inherited; resident | SIGN; functional PASS265; final scoped acceptance below |
| UX-227 — Visa när en ny signeringskod kan begäras | Resend availability comes from the existing5-per600-second quota resetAt. A quota denial disables resend until that real instant without disabling an existing code’s verification. | QUOTA, SIGN; changed; resident | QUOTA, SIGN; functional PASS265; final scoped acceptance below |
| UX-228 — Optimera kodinmatningen för mobilens numeriska tangentbord | The code field is six-digit bounded, numeric inputMode and one-time-code autocomplete; non-digits are filtered. | SIGN; inherited; resident | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-229 — Visa tydlig skillnad mellan egen signering och fullständigt signerat avtal | The person’s signedAt and overall contract status are presented distinctly; own success explicitly says other parties may still need to sign. | SIGN; inherited; resident | SIGN; functional PASS265; final scoped acceptance below |
| UX-230 — Visa tydlig bekräftelse efter signering | The server renders a persistent receipt only from the current person's recorded signedAt, with the correct next step for remaining parties, completed signing or an active agreement. It remains after revalidation/reload; a different party's signature cannot grant the receipt. | SIGN; changed; resident | SIGN, RENDER; functional PASS265; final scoped acceptance below |
| UX-231 — Gör delvis signerade avtal enklare att administrera | Admin party signing display uses authoritative party signatures against the current signing source, showing missing parties and partial completion. | ADMIN-SIGN; joint; admin | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-232 — Förklara konsekvenserna innan signeringsprocessen avbryts | Admin abort-signing flow explains the effect and requires explicit confirmation before canonical cancellation. | ADMIN-SIGN; joint; admin | Source reviewed; matching route audit PASS; scope below |
| UX-233 — Visa uppsägningsdatum och beräknat tidigaste avtalsavslut tydligt | The current tenant sees the actual notice period, calculated earliest end date and bounded date field; malformed rollover dates are rejected. | SIGN; inherited; resident | SIGN; functional PASS265; final scoped acceptance below |
| UX-234 — Visa en sammanfattning innan uppsägning skickas | Before submission, termination displays selected move-out date and earliest end date with explicit acknowledgment that the request is reviewed and the agreement continues. | SIGN; inherited; resident | SIGN; functional PASS265; final scoped acceptance below |
| UX-235 — Visa tydlig status för inlämnad uppsägning | Submitted termination displays canonical status and distinguishes proposed from confirmed end date; successful submission has a receipt. | SIGN; inherited; resident | SIGN; functional PASS265; final scoped acceptance below |

### Inbox and preferences

| Original ID and title | Concrete acceptance | Source / disposition | Executed verification files |
|---|---|---|---|
| UX-253 — Samla konversationer i en gemensam inkorg | One inbox entry point provides scoped message and notification lists, focused reading, search and case-group navigation. | INBOX, SQL; changed; resident | INBOX, SQL; functional PASS265; final scoped acceptance below |
| UX-254 — Separera meddelanden från automatiska systemnotiser | Messages and automatic notices are distinct tabs with clearly labeled detail type; unread handling is correct for each table. | INBOX, SQL; inherited; resident | INBOX, SQL; functional PASS265; final scoped acceptance below |
| UX-255 — Visa tydligt vilka meddelanden som är olästa | Unread badges and an unread-only filter reflect readAt; opening one item leaves other items unread. Navigation count includes both item types. | INBOX, NAV, SQL; changed; resident | INBOX, SQL; functional PASS265; final scoped acceptance below |
| UX-256 — Lägg till sökning bland meddelanden | Title/body search treats SQL wildcard characters literally, applies before pagination, and preserves search criteria in detail/back links. | INBOX, SQL; changed; resident | INBOX, SQL; functional PASS265; final scoped acceptance below |
| UX-257 — Gruppera konversationer per ärende | Context-bearing messages group by canonical entity type/id; full-conversation links filter the complete history, while historical unlinked items are honestly labeled. | INBOX, SQL; changed; resident | INBOX, SQL; functional PASS265; final scoped acceptance below |
| UX-262 — Lägg till inställningar för frivilliga notifieringar | A real actor-derived preference controls voluntary in-app messages. Staff preview and dispatch use the same exclusion; important messages remain deliverable. Email automation remains explicitly inactive. | PREF, SQL; joint; joint | API, SQL, STAFF-SQL; functional PASS265; final scoped acceptance below |
| UX-263 — Visa viktiga driftmeddelanden på hyresgästens startsida | Unread important information appears on the portal overview before routine actions; staff can mark an actual in-app notice important. | OV, INBOX, PREF, SQL; joint; joint | INBOX, SQL, STAFF-SQL; functional PASS265; final scoped acceptance below |
| UX-264 — Visa direkta länkar från meddelanden till berörda ärenden och avtal | A canonical context resolver checks the current person’s actual access before returning an exact case/contract/application/home/booking link; unavailable context is explained. | INBOX, SQL; changed; resident | INBOX, SQL; functional PASS265; final scoped acceptance below |

### Viewings and saved searches

| Original ID and title | Concrete acceptance | Source / disposition | Executed verification files |
|---|---|---|---|
| UX-274 — Visa bokade visningar med adress, tid och praktisk information | Booked/waitlisted viewing details show address, both times, current status and canonical meeting location. Internal staff notes never become public practical information. | VIEW, SQL; changed; resident | API, SQL; functional PASS265; final scoped acceptance below |
| UX-275 — Möjliggör kalenderexport av bokade visningar | Each owned booking exports a private UTC ICS with escaped/folded text and stable UID; waitlist entries are tentative and foreign bookings are denied. | VIEW, SQL; changed; resident | HELPERS, API, SQL; functional PASS265; final scoped acceptance below |
| UX-276 — Visa bekräftelse innan en visning avbokas | Cancellation first asks for confirmation; keep-booking does no write, focus moves to confirmation and returns on dismissal, and confirmed cancellation uses the atomic canonical workflow. | VIEW; changed; resident | Source reviewed; functional PASS265; final scoped acceptance below |
| UX-277 — Gör sparade sökningar redigerbara | Saved-search editing covers the normalized applicable filters; updates are ownership-scoped and atomic, with stale-tab conflicts and draft retention. | SAVED, SQL; changed; resident | SAVED, SQL; functional PASS265; final scoped acceptance below |
| UX-278 — Gör det möjligt att döpa om sparade sökningar | Renaming preserves criteria, original creation time and alert flags; it uses the same optimistic concurrency and truthful save receipt. | SAVED, SQL; changed; resident | SAVED, SQL; functional PASS265; final scoped acceptance below |
| UX-279 — Visa hela filterbeskrivningen istället för avkortad text | The complete normalized criteria description wraps in list/editor instead of being clipped, and the open-search link uses those exact normalized criteria. | SAVED; changed; resident | SAVED; functional PASS265; final scoped acceptance below |
| UX-280 — Skilj mellan sparad sökning och aktiv e-postbevakning | Saved filters are explicitly named Sparad sökning and state automatic email is inactive; editing does not pretend to activate a sender. | SAVED; changed; resident | SAVED; functional PASS265; final scoped acceptance below |

## Cross-cutting original findings135–160

These are resident contributions to globally owned findings, not duplicate claims that the complete system audit is done.

| IDs | Resident contribution and remaining verification owner |
|---|---|
|135–137 | Wrapping document/invoice cards, bounded filter/search controls and paging. Runtime found a27px document search input at320px on the baseline; root is correcting shared QueryForm/search width. Final viewport check belongs to runtime. |
|138–144 | Confirm viewing cancellation; Swedish action errors; field errors in profile/maintenance; native-reset/transport retention; pending locks; actual success receipts. Source/unit/backend behavior is covered as above; browser interaction remains pending. |
|145 | Honest empty states and complete-history/first-page/contact paths for applications, invoices, documents, messages, viewings and saved searches. |
|146 | Shared UnsavedChangesGuard is integrated in costly maintenance/reply/attachment, coapplicant/supplement, saved-search, signing and termination forms. Root owns profile and admin owns the shared multi-form guard. Private form drafts/files are held only in current memory. |
|147–150 | ICS/calendar and signing reset instants preserve UTC/Stockholm semantics; currency/credit handling is unchanged. Confirmation focus,44px labels and both-role mobile navigation are implemented. Runtime owns complete links, keyboard, zoom and screen-size acceptance. |
|151–153 | Portal reads use current tenancy and domain scope; application/inbox/catalog histories are bounded and paged; focused detail routes retain their own data access. Root/admin own global dashboard/query/list-editor optimization. |
|154–155 | Maintenance image previews are local object URLs with cleanup. Photo/file loading stays on authorized detail. Public media and admin searchable unit pickers are owned by root/runtime. |
|156–158 | Root is composing the shared Next QueryForm to keep filtering as client navigation with preserved scroll. Existing loading/error boundaries remain in place; runtime must verify the integrated result. |
|159–160 | Runtime exclusively owns large-data measurement and before/after performance evidence. No performance numbers are invented in this report. |

## Explicit limitations and release handoff

**External mail:** Resend DNS and external mail delivery are deferred by the user. Saved searches/preferences do not pretend that email sending is active. Email challenge transport is not claimed as verified here; quota behavior uses real existing server semantics without bypassing the mail boundary.

**External PDF transport:** runtime’s harmless public HTTPS probe failed DNS with `EAI_AGAIN www.w3.org`; receipt is `runtime/uiux-public-pdf-probe.json`. The HTTPS/public-IP/DNS-pinning/no-redirect boundary was preserved. The pure production ZIP helper has independent Python zipfile verification, and browser/API denial/retry cases are ready. The positive browser ZIP test explicitly mocks the HTTP download response and returns `realProviderE2E:false`. A real external provider success must not be inferred from that test.

No production database write, real external message, CI run, build, push or merge was initiated by the resident agent. Runtime owns the consolidated build and genuine browser/DB/Storage acceptance. Root owns aggregate matrix closure and the already-authorized production release. If an actual candidate failure appears, fix that specific gap, rerun affected checks and update this report/JSON before changing a row to accepted.

## Source and verification legend

**OV**

- `src/app/(portal)/mina-sidor/page.tsx`
- `src/lib/repositories/portal-records.ts`

**NAV**

- `src/app/(portal)/mina-sidor/PortalNav.tsx`
- `src/app/(portal)/mina-sidor/layout.tsx`

**MAINT**

- `src/app/(portal)/mina-sidor/felanmalan/ny/MaintenanceForm.tsx`
- `src/app/(portal)/mina-sidor/felanmalan/ny/page.tsx`
- `src/components/MaintenanceFilePreview.tsx`

**RECOVERY**

- `src/app/(portal)/mina-sidor/felanmalan/[id]/ReplyForm.tsx`
- `src/app/(portal)/mina-sidor/felanmalan/[id]/AttachmentForm.tsx`
- `src/lib/preserve-controlled-form.ts`
- `src/components/SessionRecoveryNotice.tsx`
- `src/components/ui/UnsavedChangesGuard.tsx`

**CONTACT**

- `src/components/EmergencyContact.tsx`
- `src/lib/branding.ts`

**PROFILE**

- `src/app/(portal)/mina-sidor/profil/forms.tsx`
- `src/app/(portal)/mina-sidor/profil/actions.ts`
- `src/app/(portal)/mina-sidor/profil/page.tsx`

**INVOICE**

- `src/app/(portal)/mina-sidor/fakturor/page.tsx`
- `src/app/(portal)/mina-sidor/fakturor/[id]/page.tsx`
- `src/lib/portal-invoice-filters.ts`
- `src/lib/repositories/portal-records.ts`
- `src/lib/invoice-money.ts`
- `src/components/ui/CopyValue.tsx`

**ZIP**

- `src/app/(portal)/mina-sidor/fakturor/InvoiceBulkDownload.tsx`
- `src/app/api/auth/invoices/download/route.ts`
- `src/lib/invoice-download.ts`

**DOC**

- `src/app/(portal)/mina-sidor/dokument/page.tsx`
- `src/app/(portal)/mina-sidor/dokument/[id]/fil/route.ts`
- `src/lib/repositories/portal-document-catalog.ts`
- `src/lib/repositories/portal-document-files.ts`

**CAL**

- `src/app/entreprenor/page.tsx`
- `src/app/entreprenor/kalender/page.tsx`
- `src/app/entreprenor/layout.tsx`
- `src/lib/contractor-calendar.ts`
- `src/lib/repositories/contractor-calendar.ts`
- `src/lib/work-order-workspace.ts`
- `src/lib/repositories/work-order-workspace.ts`

**WORK**

- `src/components/admin/WorkOrderSummary.tsx`
- `src/components/admin/WorkOrderActions.tsx`
- `src/app/entreprenor/ContractorActions.tsx`
- `src/app/entreprenor/page.tsx`

**PHOTO**

- `src/components/work-orders/WorkOrderPhotos.tsx`
- `src/app/entreprenor/photo-actions.ts`
- `src/lib/repositories/work-order-photos.ts`
- `supabase/migrations/20261128233000_uiux_work_order_photos.sql`

**SIGN**

- `src/app/(portal)/mina-sidor/avtal/[id]/page.tsx`
- `src/app/(portal)/mina-sidor/avtal/[id]/forms.tsx`
- `src/app/(portal)/mina-sidor/avtal/[id]/actions.ts`
- `src/lib/repositories/contract-signing-source.ts`
- `src/lib/services/contracts.ts`

**QUOTA**

- `src/lib/signing-code-availability.ts`
- `src/lib/repositories/rental-operations.ts`
- `src/lib/services/contracts.ts`
- `src/app/(portal)/mina-sidor/avtal/[id]/forms.tsx`
- `src/app/(portal)/mina-sidor/avtal/[id]/actions.ts`

**ADMIN-SIGN**

- `src/components/admin/ContractPartySigningStatus.tsx`
- `src/app/admin/avtal/[id]/signering/page.tsx`
- `src/lib/repositories/contract-signing-source.ts`

**INBOX**

- `src/app/(portal)/mina-sidor/meddelanden/page.tsx`
- `src/app/(portal)/mina-sidor/meddelanden/[id]/page.tsx`
- `src/app/(portal)/mina-sidor/meddelanden/InboxReadReceipt.tsx`
- `src/lib/repositories/portal-inbox.ts`

**PREF**

- `src/app/(portal)/mina-sidor/profil/OptionalNotificationsForm.tsx`
- `src/app/(portal)/mina-sidor/profil/notifications-actions.ts`
- `src/lib/repositories/staff-messages.ts`
- `supabase/migrations/20261128232000_uiux_staff_communications.sql`

**VIEW**

- `src/app/(portal)/mina-sidor/visningar/page.tsx`
- `src/components/ViewingBookingForm.tsx`
- `src/app/(portal)/mina-sidor/visningar/actions.ts`
- `src/app/api/auth/viewings/[id]/calendar/route.ts`
- `src/lib/viewing-calendar.ts`

**SAVED**

- `src/app/(portal)/mina-sidor/bevakningar/page.tsx`
- `src/app/(portal)/mina-sidor/bevakningar/SavedSearchEditor.tsx`
- `src/app/api/auth/saved-searches/route.ts`
- `src/lib/repositories/portal-records.ts`
- `src/lib/saved-search.ts`

**SQL**

- `supabase/migrations/20261128231000_uiux_portal_completion.sql`

**Tests NAV**

- `tests/portal-former-tenant-nav.test.ts`
- `tests/ux-portal-stage-a.test.ts`

**Tests RENDER**

- `tests/ux-portal-rendering.test.ts`

**Tests RECOVERY**

- `tests/ux-maintenance-portal-recovery.test.ts`
- `tests/ux-portal-completion.test.ts`

**Tests INVOICE**

- `tests/uiux-resident-helpers.test.ts`
- `tests/uiux-resident-api.test.ts`
- `tests/uiux-resident-repositories.test.ts`
- `tests/ux-portal-rendering.test.ts`

**Tests DOC**

- `tests/portal-document-files.test.ts`
- `tests/ux-portal-completion.test.ts`
- `tests/ux-portal-rendering.test.ts`

**Tests INBOX**

- `tests/ux-portal-completion.test.ts`
- `tests/ux-portal-rendering.test.ts`

**Tests SIGN**

- `tests/account-signing-recovery.test.ts`
- `tests/ux-portal-completion.test.ts`

**Tests QUOTA**

- `tests/uiux-resident-repositories.test.ts`

**Tests HELPERS**

- `tests/uiux-resident-helpers.test.ts`

**Tests API**

- `tests/uiux-resident-api.test.ts`

**Tests REPOS**

- `tests/uiux-resident-repositories.test.ts`

**Tests SAVED**

- `tests/saved-search.test.ts`
- `tests/uiux-resident-api.test.ts`
- `tests/uiux-resident-repositories.test.ts`

**Tests SQL**

- `supabase/tests/verify_uiux_portal_completion.sql`

**Tests STAFF-SQL**

- `supabase/tests/verify_staff_communications.sql`

**Tests PHOTO-OWNER**

- `tests/work-order-photos.test.ts`
- `supabase/tests/verify_work_order_photos.sql`


## Candidate audit corrections after first consolidated build

Runtime job221 audited candidate build `RWmk1WODI_H_3qd8S1hUh` and found two real resident defects in `runtime/uiux-audit-final.json`: maintenance comment timestamps had contrast2.41 on the gray background at1440/320px, and the invoice page expanded to1132px at1024px (also2020px at1440px with200% root-font resize).

The maintenance timestamp and related file-error message now use stone600. Invoice bulk selection now explicitly sets `min-width:0` on its fieldset/form: the native fieldset minimum-content sizing had expanded the container around the intentionally scrollable desktop table. These source fixes still require the next candidate audit; no acceptance pass is inferred from CSS inspection.

## First candidate portal run and added signing acceptance

Runtime job226 ran the eight original portal scenarios on build `RWmk1WODI_H_3qd8S1hUh`: **six passed, two failed, zero JavaScript errors**. Evidence: `runtime/uiux-final-functional-portal-.json`. Passed: actual public saved-search creation/edit/stale conflict/replay/foreign denial; inbox55-row search/paging/receipt/context; optional preference persistence; real invoice period/status/guard failures; explicitly mocked positive ZIP UI download; and actual authorized document grouping/version/Storage download/failure help. The JSON now attaches those exact results to the affected original IDs without promoting the complete release to accepted.

The two failures were diagnosed from artifacts. The viewing fixture passed JavaScript Date to pg under a Stockholm runner timezone; pg serialized local wall time into PostgreSQL timestamp-without-zone, shifting the fixture by one hour. The shared local fixture helper now serializes Date to ISO UTC strings before SQL. The contractor failure screenshot showed the real Next loading skeleton after the URL had already changed; the test now waits for the rendered agenda. Calendar counts include existing local fixtures so affected reruns remain repeatable. These corrections preserve the production timestamp/authorization code and require a genuine rerun.

Runtime requested three additional independent scenarios, now authored and syntax-checked in the same module (eleven total):

- `portal-signing-local-otp-partial-complete-receipt`: fresh two-party contract and actual admin PDF publication; actual private source download; code captured only from disabled local mail transport; wrong-code validation retains code/consent; both real signatures transition PARTIALLY_SIGNED then SIGNED; terms precede controls and each own-signature receipt must survive server revalidation. No external email delivery is claimed.
- `portal-signing-authoritative-resend-quota`: fresh canonical source; seeds/restores only the isolated actor’s existing rate bucket; actual5/600 denial displays the database reset time, blocks another request and creates no challenge.
- `portal-termination-returned-error-retention-and-review-status`: fresh unit/active agreement; actual returned invalid-idempotency error retains date/reason/consent with zero Termination writes; a valid retry creates exactly one REQUESTED row while the agreement remains ACTIVE and the review status survives reload.

Their results remain pending runtime execution. The signing receipt is deliberately tested after actual revalidation because a conditionally unmounted signing form must not silently remove the confirmation.

## Integrated candidate 243 and durable receipt correction

After main PR27 was integrated at `e4295bf`, runtime job243 executed all eleven portal scenarios on build `OLOaozlHZ5rflhF85bASX`: **seven passed and four failed**, with no JavaScript errors in the complete functional run. Durable run log: `runtime/243-uiux-integrated-functional.log`. Saved-search, inbox, preference, explicitly mocked ZIP UI, real document Storage, authoritative OTP quota and actual termination error/retry/reload scenarios passed. The signing scenario did create both real local-OTP signatures and progress from PARTIALLY_SIGNED to SIGNED, but correctly failed the missing persistent-receipt requirement.

The four failures are tracked separately:

- Viewing UID assertion: actual downloaded ICS bytes use `SHA256(booking.id)` as the stable UID; the test incorrectly expected the raw ID. Downloaded physical lines respect the 75-octet limit. The harness now unfolds CRLF plus continuation whitespace, checks the canonical hashed UID and asserts the physical line limit. This required no app change.
- Invoice status return and contractor day navigation: the run stalled during client navigation. Shared renderer/navigation correction and the real rerun are owned by root/admin/runtime; no pass is inferred from changing waits.
- Own-signature receipt: revalidation removed the conditional client form and its success state. The page now renders a separate receipt from `myParty.signedAt`, preserving the form's interim receipt. It distinguishes awaiting other parties, SIGNED pending finalization and ACTIVE. Four additional rendering cases cover those states plus the negative case where only another party signed. The eleven-scenario harness now requires the receipt after actual server revalidation **and a full page reload** for each signer.

The UTC timestamp rendering corrections, maintenance contrast correction and invoice fieldset width correction are also in the frozen candidate source. Final browser/audit acceptance is still owned by runtime.

## Release and security review

Review after integrating PR27 found one concrete combined-flow defect: a signing code issued to the old verified email address could remain usable by the same authenticated person until expiry after a verified email change. Root authorized the narrow correction in the still-unpublished migration `20261128235000_uiux_verified_email_change.sql`. Its Auth trigger now cancels only that person/organization's unverified, uncancelled challenges after a genuine verified email change. Pending email requests do not cancel codes; historical verified/cancelled challenges and ContractSignature evidence remain untouched.

The expanded `supabase/tests/verify_uiux_email_identity.sql` uses real canonical functions to test old-code rejection and failure to reactivate a pending delivery, plus exact snapshots for historical challenges, signature evidence and other people/organizations. It retains the existing synchronization, audit, inactive-account, identity-collision and execute-privilege cases. `git diff --check` passed. Runtime jobs248 and249 subsequently passed the corrected email-identity regression and a fresh isolated chain of126 migrations plus47/47 SQL tests. Receipts: `runtime/results/248-uiux-email-identity-function-replace.json`, `runtime/249-uiux-clean-sql-final-email-invalidation.log` and `runtime/results/249-uiux-clean-sql-final-email-invalidation.json`; completion2026-11-28T23:11:16.788Z. Migration SHA256: `d24dfaa9ca83733ade31ab84ef71d0e50eb16a06d760eca17dd122c533c71c74`; test SHA256: `a1cd63e975505f6872d897b99b1e8a3629f337b6390f158718eacc4b2f371364`.

Other reviewed boundaries remain intact:

- Invoice ZIP requests verify every selected invoice against the authenticated person and organization before any outbound fetch. The downloader accepts stored URLs only, public HTTPS with pinned DNS/IP and TLS hostname verification, no redirects or ambient credentials, bounded file/archive size, two simultaneous downloads and safe filenames. The genuine successful public-provider transport remains unverified because runtime DNS is blocked; mocked UI evidence is explicitly separate.
- Inbox and calendar RPCs derive person, organization and supplier from authenticated context. Message/Notification callers can update readAt only; authenticated context/body/importance rewrites are denied by the real SQL regression. Viewing internal notes are excluded, and context links independently recheck actual entity access.
- OTP issue quota, wrong-code attempt accounting, version binding, one-use/replay behavior and delivered-versus-pending handling retain their canonical commands. Direct raw signature creation is outside the authenticated grant surface. No external mail delivery is claimed.
- The integrated canonical termination command checks current person, organization and tenant/co-tenant membership, locks the contract, uses idempotent replay, prevents parallel open requests, computes the allowed date on the server and leaves the contract ACTIVE. Job243 proved returned-error date/reason/consent retention, zero writes before valid retry, one REQUESTED row and persistent review status.
- Native reset prevention and pending locks keep failed fields/files/consent in the current tab. Recovery opens login in a separate tab. Middleware refreshes session cookies without redirecting the action; actions return authentication failures inline. No private draft content was added to browser storage.

Remaining release acceptance in this slice is the fresh candidate rerun (including the durable receipt and shared navigation repair), final responsive/a11y audit. The verified-email/OTP correction has passed the fresh SQL chain. No additional authorization bypass was identified in this source review.


## Final mapping and layout refinements

The companion JSON now supplies explicit `runtimeScenarios`, their real source modules and `acceptanceChecks` for every original row. It distinguishes **73 resident-owned rows** from14 supporting/joint rows;205 and206 correctly name admin as primary owner. Rows without a dedicated transactional scenario explicitly say so, using their documented source/rendering checks plus the matching responsive/a11y route instead of inventing a browser pass.

The same eleven portal scenarios now include exact OCR, Bankgiro and875,00 clipboard readback, truthful payment-history fallback versus an actual status-event timestamp, and credit/original invoice navigation. These177/178/181/187 checks were added after job243 and are still awaiting their first execution; prior invoice-scenario passes do not prove them.

Audit244 found the invoice checkbox label still20px wide because the shared responsive-table rule overrides `min-width` classes, and an applicant back link only19px high. The dedicated label now uses `w-11` with `min-h-11`; the back link uses a44px inline-flex target. Probe250 measured invoice document width1035 at1024px and1828 at1440px with200% root text, while body width itself fit. The visible screenshot showed the last status/action columns clipped. The invoice table now has its own relative named container and a complete labeled-card layout below56rem of actual available content width. This accounts for the sidebar and enlarged text and retains all amounts, status and actions without globally hiding overflow. These source changes are frozen and require final candidate audit confirmation.


## Signing session recovery and shared staff evidence

Final source review found a separate concrete UX222 retention defect: the early unauthenticated signing-action return dropped the prior challenge ID. The client interpreted that as a new challenge and cleared code/consent even though it displayed session-recovery guidance. Root authorized the narrow correction to preserve prior challenge state while returning the authentication error. The regression verifies unchanged challenge identity, expiry and resend context with no source, issue, verify or revalidation call. The focused two-file batch passed41/41 tests at2026-11-28 23:19:49 UTC.

The existing eleven-scenario module now removes the real local auth cookies before verification, requires an actual authentication error with retained code/consent/challenge and unchanged attempt count/zero signatures, then logs in through the real form in a separate tab and retries the original signing challenge. OTP values are masked in the evidence screenshot; credentials/cookies are not written to reports. This browser extension is awaiting the new final build.

At admin's request, the same two-signature scenario also reads the staff signing page after each actual signature. It checks both actual party names and individual Signerade/Väntar på signatur states, the partial-signing next step after the first signer and the countersigning action after the second. This supplies current candidate evidence for shared UX098/231 once executed; it does not reclassify inherited close/extend SQL behavior as newly browser-tested.


## Candidate3 invoice acceptance and expanded target audit

Runtime verified the invoice layout on candidate`vCdoHy8IjnywHaTOTkXOX`: document width is exactly1024 at viewport1024 and exactly1440 at viewport1440 with200% root text. Both screenshots visibly retain every labeled field, status and opening action inside the cards. Evidence: `runtime/uiux-invoice-layout-diagnosis.json` and `runtime/uiux-final-evidence/invoice-layout-1024-1.png` / `invoice-layout-1440-2.png`. This closes the concrete invoice overflow correction; the final consolidated audit still follows the subsequent authentication/target changes.

The expanded82-route target scan includes standalone main links that the earlier button-focused detector omitted. It identified dashboard Visa alla/Meddelanden, maintenance Öppna bilaga, contract-list Signeringsunderlag and application-title links at20–22px high. These now have44px minimum targets. The same correction was applied to equivalent standalone controls in actual alternate states: signing-source/download/receipt links, credit-list links, unread-empty return and submitted-application anchor. Genuine inline links inside explanatory paragraphs are retained as documented exceptions. Contractor routes had no small-target findings. Evidence: `runtime/uiux-expanded-targets-candidate3.json`; final target rerun remains pending. All resident app source is frozen for the shared final build.


## Current final candidate functional acceptance — job265

Build `XMM1wM9PbOHsIvK4TvGrh` completed all **11/11 portal scenarios with zero failures**. The whole functional run recorded zero browser JavaScript errors. Evidence was read directly from `runtime/uiux-final-functional.json` (2026-11-28T23:31:02.077Z). The exact loaded portal module SHA256 is `df17847eebac24c4c0cb61224c7d3f44d0208d45b65d0ad92503b02cf63c80d4`, loaded2026-11-28T23:30:10.950Z, and matches the current module file.

This is current evidence for every newly added check, including actual expired-session action failure, retained code/consent/challenge with no attempt-count/signature change, actual separate-tab login, both canonical signatures, staff per-party state, and both own-signature receipts surviving revalidation and full reload. Viewing booking/calendar/cancellation/waitlist promotion and contractor day/calendar/keyboard/supplier boundaries now pass. Exact invoice clipboard values, real status timestamp versus honest fallback, credit/source links, period/status filters and private-download failure guards all pass.

The positive ZIP browser receipt still explicitly mocks only its HTTP boundary; it remains separate from the unverified external provider transport. Signatures use the isolated local mail transport and do not claim external email delivery. The full combined run is33/34 because of an admin fixture-only failure handled by admin/runtime, which does not affect the11 passing portal scenarios.

The JSON now attaches the exact current scenario result/details and loaded module hash to each relevant original finding, retaining previous failed-candidate evidence as history. Rows without a dedicated transactional test continue to state that boundary. **No all-row acceptance is declared until job266 completes the final82-route, seven-width, keyboard, contrast and all-link target audit.** No app or test changes were made for this evidence update.


## Audit266 calendar correction and incomplete contrast review

Audit266 finished all82 routes on build `XMM1wM9PbOHsIvK4TvGrh`: **81 routes passed and one contractor-calendar route failed**, with zero JavaScript errors and no recorded axe violations. The actual day targets were34px wide at320 and41.8–41.9px at375. They were56px high, so the previous height-only visual impression did not establish usable width. The all-link detector correctly retained this failure.

The only resident app change after that build is `src/app/entreprenor/kalender/page.tsx` (SHA256 `d74a71728212d5f0b7269db3831bded8c605837b10c93c649b9b49efefbee14f`). It now shows two-column date cards below sm, with the full Swedish weekday, day number and explicit order count. At sm and above it retains the conventional seven-column calendar, weekday header and alignment spacers. Date targets have minimum44px width and56px height. A named `nav` replaces unsupported `aria-label` on the generic grid div; this does not introduce a keyboard-grid role. Existing accessible date labels, hrefs, selected-day state, filters, backend counts and supplier isolation are unchanged. The source is frozen for a targeted rebuilt-calendar function/keyboard/seven-width/axe run. Existing portal action/rendering41 and helper9 checks passed at2026-11-28 23:36 UTC; they do not substitute for actual layout acceptance.

Axe's separate incomplete contrast results remain under review. The read-only diagnostic `runtime/uiux-contrast-review.mjs` captures the exact remaining textarea, signature-link, fixed mobile navigation, hero-gradient and image-overlay elements, computed text/placeholder/background styles, interior/text/corner hit tests before and after scrolling, representative screenshots and conservative contrast bounds. It leaves unsupported paint/effects and possible obscuration explicit. Runtime alone executes it; no axe rule is suppressed and no result is inferred from authoring or syntax-checking the probe.


## Final contrast classification — jobs283 and284

The final verdict is `PASS` on build `yLF6IgLUin5vo6TEfqSBy`, with zero unresolved groups and no observed text/interior interaction obstruction. `runtime/uiux-contrast-review-verdict.json` records the measured artifacts and SHA256 hashes. The conclusion follows actual computed styles, interior/text hit tests, the targeted transparent-layer follow-up and independent review of12 screenshots.

| Audited group | Coverage | Verified contrast and resolution |
|---|---:|---|
| Hero gradient, heading/body and navigation pills |10 measured /10 covered | Heading≥10.8837; body≥8.7168; pills≥8.102 default and≥6.0245 on actual hover. Opaque gradient extrema and actual translucent layers give conservative bounds. |
| Category badges on photos/gradient fallbacks |6 measured /88 covered | Universal image-independent lower bound9.1959. Every six-case hit goes to the same article’s intentional transparent link; all six screenshots show the complete label. Computed pseudo-element paint confirms no covering fill or effect. |
| Gallery image action labels |4 measured /6 covered | Universal85%-dark overlay lower bound11.0424. This image-independent bound is used instead of inferring a background through the image. |
| Native textareas and placeholders |20 measured /20 covered | Text17.4883 and placeholder7.6293 on white. All180 interior samples are owned by the textarea. Three2px rounded-corner samples hit an enclosing form/div without text obstruction; normal native resize UI is visible. The exact internal axe sampling cause is not asserted. |
| Contract Signeringsunderlag links |2 measured /2 covered |8.6166;44px-high target and all interior/text hits clear after ordinary scrolling. |
| Applicant fixed mobile active menu |2 measured /2 covered |8.7168;73×48px target with complete visible label at320px, and all interior/text points on the intended link. |
| Redundant settings-link arrows |0 measured /14 covered | Explicitly aria-hidden decorative symbols inside fully named textual links; no separate informational contrast requirement. Meaningful link text remains subject to the normal audit. |

There is no remaining resident implementation or acceptance blocker in this verified scope. The73 primary rows are accepted in the companion JSON, while14 supporting rows are handed back to their primary/joint owners. Historical checkpoint paragraphs retain their original pending/failure wording only to document how each real issue was found and resolved; the status and final accepted scope sections supersede them.
