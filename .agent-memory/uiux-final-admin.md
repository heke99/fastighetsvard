# Original UI/UX — admin local acceptance and evidence

Updated 2026-11-28 UTC. Branch `completion/uiux-final-20261128`, baseline `42d47e49c4fda4ad676d66bebb3aa9a31bd08b1f`.

## Current result and exact scope

**The 79 admin-owned original findings have completed local acceptance using the evidence classes below.** The JSON companion contains all 79 exact original IDs/titles and 13 supplementary shared rows, with no missing owned row or title mismatch. Its `verified_local` status records source review, the appropriate SQL/unit checks, current grouped browser evidence and explicitly identified inherited evidence; it does not mean that 92 separate end-to-end scripts were executed.

All ten admin scenarios now pass on local production build **XMM1wM9PbOHsIvK4TvGrh**, runtime build job261, application/dependency SHA256 `963b4f21c356d723b2758278015cd6ae3fca7da62b8338bedf8080765828821c`. This acceptance is composed: job265 passed nine admin cases and failed the comparison fixture; job275 passed that final case after test-only fixture/readback corrections. The wider same-build matrix contains **34/34 distinct functional cases with passing results**, plus **8/8 affected legacy regressions**. These are composed results, not one uninterrupted all-green execution.

The full build261 audit reports **38/38 admin route templates PASS** at 320, 375, 390, 768, 900, 1024 and 1440px; the whole product initially reported81/82, with the contractor calendar target issue. Manual axe `incomplete` review also identified role/navigation semantics. These four source deltas—`src/app/entreprenor/kalender/page.tsx`, `src/app/(portal)/mina-sidor/PortalNav.tsx`, `src/app/admin/layout.tsx` and `src/components/admin/AdminPagination.tsx`—are now incorporated into final **build277, yLF6IgLUin5vo6TEfqSBy**, application/dependency SHA256 `6ea585b6d2628dfacd9c11a3ee0ba94384a3834ed68888e272d1c685f0713db2`. Build and the actual emitted-renderer gate pass. Calendar workflow281 passes, and focused audit282 passes **five affected role/route pairs × seven widths plus200% root-font text resize**, with no axe violations/incomplete results, overflow, small targets or JavaScript errors. This is focused verification and explicit inheritance of unchanged build261 evidence; it is not a claim that the full audit or34+8 functional cases were rerun on277.

Contrast review283 captured **44/44 measurements with zero numerical contrast failures**. Its six badge hit-test observations remain under the resident agent’s visual review; those observations are not silently classified as passed. Raw receipts remain outside Git with SHA256 hashes in the JSON report. Runtime audit route references stored in this report now use neutral `[id]` patterns and `pathKind=route_pattern`; no runtime evidence was rewritten.

**Admin app and harness source remain frozen.** Hosted release and aggregate all280 approval remain the release owner's next gates. Resend DNS and real external email are explicitly deferred. No production mutation, real email, CI invocation, build or service operation was performed by this workstream.

Machine-readable row mapping and exact scenario catalog: `.agent-memory/uiux-final-admin.json`. The root-owned `.agent-memory/uiux-completion-matrix.json` is authoritative for primary ownership; the contribution field in this report also identifies shared implementations.

## Executed browser acceptance

| Admin scenario | Passing job | Actual observed result |
|---|---:|---|
| `admin-actionform-errors-pending-and-unsaved` |265|Real returned validation error; text/checkbox retained, inputs disabled while pending, unsaved-change warning works.|
| `admin-file-input-retained-after-rejection` |265|Two actual selected files survive rejection; the contract remains unchanged.|
| `admin-api-key-validation-retry-copy-and-revoke` |265|IPv4/IPv6 validation, interrupted-request retention, selected scope, one-time key copy and confirmed revocation.|
| `admin-staff-broadcast-preview-replay-and-preference` |265|Stale preview rejected with draft retained; important notices include opted-out recipients, exactly-once replay, real in-app/read receipts, no external mail.|
| `admin-staff-invitation-resend-local-auth` |265|Actual local Auth resend preserves identity and roles, stays pending and writes the expected audit.|
| `admin-unit-type-fields-address-inheritance-and-save` |265|Type-specific fields, inherited/custom address persistence, irrelevant-field exclusion, one new unit, deliberate success reset, property/unit/contract/tenant links and search.|
| `admin-structured-demo-integration-success-and-failure` |265|Installed structured demo connection, copied one-time secret, successful sync, intended demo error, failed-job filter and unchanged last-success timestamp.|
| `admin-viewing-participants-and-application-comparison` |275|Booked/cancelled counts, protected masking, non-staff denial, comparison/process step, supplement append/length/leave guard, transport retention and canonical saved request.|
| `admin-contractor-report-review-retention-and-receipt` |265|Review required before DONE, edits invalidate confirmation, interrupted fields retained, actual stored report and durable completion receipt.|
| `admin-sidebar-keyboard-and-audit-mobile` |265|Persisted collapse, Escape returns focus, actual audit-filter navigation and no mobile overflow.|

Job265 loaded admin harness SHA256 `0c419c543bd1def5a35721fe52ae5c545b79857d69e200bab374130fda5771dc`. Job275 loaded SHA256 `15610ec505910cfa862d4129d37d28964073c135564524c08357459e452511eb`, completed at `2026-11-28T23:37:56.498Z`, and used the same application build/hash. Both runs recorded zero browser JavaScript errors. Receipts are `../runtime/uiux-final-functional.json`, `../runtime/uiux-final-functional-admin-viewing-participants-and-application-comparison.json` and their `uiux-execution-265-final-functional.json` / `uiux-execution-275-admin-final-readback.json` execution manifests.

The comparison reruns did not weaken application constraints or assertions. The first fixture reused an already active applicant/listing pair and was correctly rejected by the canonical unique index. It now creates an isolated Person and canonical APPLICANT PersonRole. A subsequent stale `Person.isApplicant` fixture field was removed. The final saved-text readback normalizes only browser LF versus native FormData CRLF, preserving the entire exact content comparison, transport-retention assertions and database checks. Jobs265/271/273 remain recorded as failed attempts; job275 is the actual passing replacement.

The three affected maintenance cases all passed in job267: `maintenance-query-navigation`, `maintenance-personal-read-receipts`, and `maintenance-service-due-conflict-and-permissions`. The complete eight-case regression set combines six job267 passes with the corrected search assertion in job272 and unique-caption media fixture in job274. Receipts are `../runtime/uiux-final-inherited-eight.json`, `../runtime/uiux-final-inherited-targeted.json` and `../runtime/uiux-final-inherited-media.json`; all retain build XMM1wM9PbOHsIvK4TvGrh and zero JavaScript errors. These current maintenance browser checks do not pretend to exercise every new search/sort permutation: fresh SQL establishes address/tenant search, ordering and bounds.

For UX098/231, job265's `portal-signing-local-otp-partial-complete-receipt` uses two real local OTP signatures, then reads the owner signing page after each. Names and signed/waiting states, partial completion and the next permitted countersign action match the database. The resident's durable receipts survive revalidation and reload. This is current staff read evidence, not merely a historical signing reference.

## SQL, concurrency and focused regressions

- **Latest fresh database replay, job249:** 126 canonical migrations and 47/47 SQL suites PASS, completed `2026-11-28T23:11:16.783Z`. Receipt `../runtime/uiux-clean-sql-results.json`; this supersedes older clean-chain receipts. It includes work-order assignment/lifecycle, staff access, signing source, move/offer lifecycle, communications and both maintenance suites.
- Staff communications migration232000 SHA256 `0d72792265439f63e1cb0b7d07bed8304e376e8b3c117964980bc3124e53efbd`; authoritative recipient resolution, scope, preference, stale preview and exact replay are tested.
- Maintenance migration235940 SHA256 `e63204ce20f447041c352fc0551d712110e5d765622686339de1923d25008f19`. Legacy `oldest:true` keeps emergency-first semantics; explicit `sort:oldest` is pure age. Tests separately prove both, an explicit sort overriding the legacy flag, allowed page size100 and rejected101.
- **Real overlapping staff-message transactions PASS**, job229: the second transaction blocks before commit and then observes exactly one Message, one audit and one completed IN_APP receipt. `../runtime/uiux-final-concurrency/uiux-concurrency-results.json`. This is transactional evidence, not only sequential replay.
- **28 targeted admin tests / five files PASS** on the relevant implementation: `admin-uiux-completion`, `admin-viewings-authorization`, `admin-input-regressions`, `admin-mobile-controls`, `preserve-controlled-form`. Tests cover calendar/DST boundaries, invalid filters, scope/IP validation, append-only templates, preview invalidation, partial-sync errors, address inheritance, type-specific fields, elapsed timestamps, process stages, audit readability and permission-before-elevated-read behavior.
- **57 renderer/cache/artifact tests / two files PASS**, last run `2026-11-28 23:24 UTC`; final own `tsc --noEmit --incremental false`, admin harness syntax and whitespace checks passed. Root owns the aggregate full-unit/lint gates.

The exact SQL file hashes and passing grouped scenario references are attached to each applicable JSON row. Tests listed as implementation regression locations are not automatically counted as independently executed by this workstream.

## Renderer, native resets and durable receipts

FAILURE-0008, FAILURE-0009 and FAILURE-0010 in `known-failures.md` are **resolved and locally verified on XMM1wM9PbOHsIvK4TvGrh**. Job227 had exposed a real generic ActionForm reset: an unstable callback ref detached the native listener during React's reset commit. The stable callback keeps returned-error text, checkboxes and files intact; actual form/file cases passed again in job265.

The merged upstream React ping-lane correction is installed through a version/full-hash guarded, idempotent postinstall covering ten bundled renderers. Candidate3 then proved installed-file checks alone were insufficient because webpack reused a stale dependency module. The deterministic manifest-based cache identity and emitted App Router artifact gate now prevent that boundary. The actual stale candidate3 fails the gate; build XMM1wM9PbOHsIvK4TvGrh passes sync/async/urgent renderer execution. Its actual report/filter/drilldown/CSV, soft navigation/history, integration feedback and audit filtering also pass. Full primary sources, negative controls and removal conditions are in `.agent-memory/next-react-ping-backport.md`.

The contractor DONE receipt now derives from canonical status even when reopening remains permitted. The resident signature receipt derives from the current party's saved signature after SignForm unmounts. Root/resident rendering assertions and the actual report/signature browser results both pass. No artificial state update, navigation timer or longer timeout substitutes for these outcomes.

## Responsive and accessibility evidence

The final admin route audit includes all main-content anchors, controls, duplicate IDs, images, keyboard focus and 200% root-font text resize. The earlier selector had missed standalone links. Nine admin pages now give list title/person links, application-count links, tenant/contact/card links, signing documents, retention back navigation and listing-preview navigation adequate targets. The single-digit count uses an actual `h-11 w-11`, which survives the responsive table's min-width override. All 38 actual admin templates pass the recorded seven-width target/overflow audit on build261.

Only actual inline prose remains an explicit exception: the selected-person explanatory paragraph's two applications links and ListingUploadForm's uncertain-creation explanation link. Standalone links are not exempted merely for having a paragraph ancestor. Breadcrumbs receive the shared 44px rule. The two generic `aria-label` containers identified in axe `incomplete` output are corrected in the final role/page-size semantics delta; focused audit282 on build277 confirms zero incomplete findings for the affected templates. Zero axe violations is still not described as exhaustive accessibility certification. Text resize is not native browser zoom, and the installed browser is Chromium.

## Preserved domain and evidence boundaries

Staff messages use the actual Message/in-app channel and authoritative current-rental/preference predicate. Preview and atomic send agree, stale recipient snapshots fail without writes, and protected people remain masked. Utskick history reports actual saved/read state. Integration forms expose the installed mock/demo provider; no uninstalled external accounting adapter or external sync acceptance is implied.

Drafts and selected files stay in current-tab memory. There is a navigation warning and a session recovery link; personal content is not copied into localStorage. Only the menu presentation preference is persisted. Save-and-leave appears only with a real save callback and safe handling of any other dirty form.

The root integrated PR27 and PR28 before build261. The review preserves main's cursor paging plus required-signature projection, canonical organization/actor-scoped webhook redelivery, narrow API auth, PDF validation, UI page sizes and verified-email status. Current staff party-state browser results and fresh domain SQL supplement that source review.

**Explicit inheritance:** UX042 attachment preview/download retains historical job095 evidence carried in the O index. UX099/100/232 use current source review and fresh domain SQL with related historical signing/termination paths, not newly executed checklist/abort commands. The historical `contract-signing-full-file-cycle` was job039 and `tenant-termination-reviewed-request` job040; neither is falsely relabeled as a build157 run. UX096 additionally retains the actual Swedish offer deadline from the O build148 rerun, job152. Current layout audits and shared form/browser regressions supplement those unchanged paths. The JSON records the exact evidence log and this scope for each inherited row.

UX003 was explicitly cross-checked and remains root-owned. Shared nav counts010, property context012, breadcrumbs013, pagination168/169, CSV241–244 and reports245–249 remain in their respective reports. Primary ownership is read from the canonical matrix, not inferred from which file contains a shared component.

## Row-level original finding mapping

All rows below are `verified_local` within their recorded contribution. **B265/B275/B267** identifies a current grouped browser case; **A266** is the current admin rendered-route audit; **SQL** means a named passing fresh database suite; **S/U** is row-specific source/targeted unit evidence; **I** is explicitly scoped historical evidence. A related grouped case supports only its actual assertions, as detailed per row in JSON. The four-source-delta integration is verified by build277 and focused checks281/282. The hosted production verdict remains separate.

| Original ID | Original title | Verified implementation | Evidence basis |
|---|---|---|---|
| UX-009 | Gör sidomenyn kompakt och utfällbar | Kompakt desktopmeny med sparad presentationsinställning, fullständiga tillgängliga länknamn och separat mobilmeny. Escape och viewportbyte återställer fokus. | S/U + B265 + A266 |
| UX-035 | Sök efter ärenden, adress och hyresgäst | Sökning på ärendenummer, rubrik, adress, objektsnummer, fastighet och icke-skyddad hyresgästs namn sker före paginering i den auktoriserade kön. | S/U + SQL + B267 + A266 |
| UX-036 | Filtrera efter fastighet | Fastighetsfilter gäller samma organisationsbundna kö, totalsiffra, paginering och återlänk. | S/U + SQL + B267 + A266 |
| UX-037 | Filtrera efter prioritet och kategori | Prioritet och kategori filtreras på servern och bevaras i list- och detaljlänkar. | S/U + SQL + B267 + A266 |
| UX-038 | Visa akuta ärenden överst | Standardläget Mest akuta först sorterar akuta/URGENT, därefter HIGH/NORMAL/LOW med stabil datumordning. | S/U + SQL + B267 + A266 |
| UX-039 | Skapa separat detaljsida för varje ärende | Ärendedetaljen öppnas med arende-ID och har egen rubrik, sammanhang, kommunikation, bilagor, historik och nästa åtgärd. | S/U + SQL + B267 + A266 |
| UX-040 | Samla kommunikation i en chattliknande historik | Boende och förvaltare visas i en gemensam daterad meddelandehistorik med avsändare och formulär för svar. | S/U + SQL + B267 + A266 |
| UX-041 | Skilj tydligt mellan interna och publika meddelanden | Publika boendemeddelanden och interna anteckningar ligger i separata märkta avsnitt. Interna anteckningar delas inte med boende eller entreprenör. | S/U + SQL + B267 + A266 |
| UX-042 | Visa bilder direkt i ärendet med förstoring | Behöriga ärendebilagor visas med bildförhandsvisning och förstoring; skyddade personers bilagor visas inte i den generella vyn. | S/U + SQL + I (scope in JSON) + A266 |
| UX-043 | Visa ansvarig handläggare eller entreprenör | Kopplad arbetsorder visar entreprenör i ärendet och den kan öppnas till Ansvarig i arbetsordersammanfattningen, där entreprenör eller intern handläggare visas. | S/U + SQL + B267 + A266 |
| UX-044 | Förenkla tilldelning av ärenden | Arbetsorder skapas från ärendet med tydligt val av entreprenör eller internt arbete. Giltiga nästa tilldelningssteg visas i arbetsorderns åtgärdsformulär. | S/U + SQL + B267 + A266 |
| UX-045 | Skapa arbetsorder direkt från ärendet | Skapa arbetsorder är direkt tillgängligt i öppet ärende när behörighet och befintliga order tillåter det; ärendets beskrivning och tillträdesuppgifter följer med. | S/U + SQL + B267 + A266 |
| UX-046 | Visa tid sedan ärendet skapades | Listkort och detalj visar tid sedan anmälan, jämte absoluta datum i detaljen. | S/U + SQL + B267 + A266 |
| UX-047 | Ersätt små statusknappar med tydliga åtgärder | Status hanteras i ett märkt Nästa steg-formulär med giltiga domänövergångar, pending-låsning, fel och kvittens. | S/U + SQL + B267 + A266 |
| UX-048 | Visa antal olästa svar från hyresgäster | Personliga olästräknare och Oläst för mig bygger på kanoniska individuella läskvitton; vanlig köläsning markerar inte meddelanden som lästa. | S/U + SQL + B267 + A266 |
| UX-049 | Visa bokad tid för åtgärd | Kopplade order visar faktisk bokad tid; arbetsorderdetaljen visar datum, ombokning och passerad bokning. | S/U + SQL + B267 + A266 |
| UX-050 | Visa tydlig ärendehistorik som tidslinje | Statushistorik visas som tidslinje med tidpunkt, svensk status och kommentar, med separat paginering. | S/U + SQL + B267 + A266 |
| UX-051 | Lägg till sortering efter äldsta, nyaste och mest akuta | Mest akuta, Nyast och Äldst är explicita serverstyrda sorteringar och kombineras med filter. | S/U + SQL + B267 + A266 |
| UX-052 | Behåll filtrering när användaren går tillbaka från ett ärende | Återlänkar och underlistors paginering behåller urval, sortering, sida och sidstorlek. | S/U + SQL + B267 + A266 |
| UX-079 | Skapa en sammanhållen detaljsida per fastighet | Fastighetsöversikt samlar metadata, objekt, relaterade arbetsflöden, anteckningar och behöriga redigeringsåtgärder. | S/U + B265 + A266 |
| UX-080 | Skapa en detaljsida per objekt | Objekt har egen detaljyta med adress, typ, status, tillgänglighet och behöriga arbetsåtgärder. | S/U + B265 + A266 |
| UX-081 | Samla avtal, hyresgäster, annonser och ärenden per objekt | Objektdetaljen samlar aktiva avtal och deras boende samt länkar till filtrerade annonser och felanmälningar; personlänkar kräver persons:read. | S/U + B265 + A266 |
| UX-082 | Lägg till sökning efter adress och objektsnummer | Objektsnummer och adress kan sökas separat; fastighets- och statusfilter bevaras vid paginering. | S/U + B265 + A266 |
| UX-083 | Skapa objekt direkt från en fastighet | Skapa objekt nås från fastighetsdetaljen med fastigheten förvald. | S/U + B265 + A266 |
| UX-084 | Ärva adressuppgifter från fastigheten när relevant | Nytt objekt ärver adress/postnummer/ort från vald fastighet. Ett nytt fastighetsval ändrar ärvda fält och bevarar egna ändringar. | S/U + B265 + A266 |
| UX-085 | Skapa annonser direkt från lediga objekt | Behörig användare kan skapa annons med objektet förvalt från ett relevant ledigt/kommande objekt. | S/U + B265 + A266 |
| UX-086 | Visa uthyrningsstatus och kommande tillgänglighet | Detaljen visar kanonisk uthyrningsstatus och Tillgängligt från; UI skapar ingen parallell tillgänglighetsstatus. | S/U + B265 + A266 |
| UX-087 | Anpassa formulär efter bostad, lokal, parkering och övriga objekt | Objekttyp styr bostadsrum, lägenhetsnummer, våning, hyra/försäljningspris, ytbeteckning och relevanta egenskaper. | S/U + B265 + A266 |
| UX-088 | Separera vanliga arbetsåtgärder från radering | Ordinarie redigering, anteckningar och annonsarbete separeras från radering, som använder konsekvensvarning och explicit bekräftelse. | S/U + B265 + A266 |
| UX-089 | Samla sökande per annons | Ansökningar filtreras per annons och visar annonsens namn; detaljlänken bevarar urvalet. | S/U + SQL + B275 + A266 |
| UX-090 | Visa uthyrningsprocessens olika steg visuellt | Detaljen visar fem visuella processteg och markerar det faktiska nuvarande steget utan att påstå att en överhoppad visning har genomförts. | S/U + SQL + B275 + A266 |
| UX-091 | Visa nya och ännu inte behandlade ansökningar | Statusfilter skiljer Inskickad, Mottagen, Under granskning och andra tillstånd. Nya ärenden finns även i behörighetsstyrda navräknare från root. | S/U + SQL + B275 + A266 |
| UX-092 | Förenkla jämförelse av sökande utifrån tillåtna uppgifter | Två till fyra behöriga ansökningar på aktuell sida kan jämföras på namn, annons, status, deklarerad inkomst, sysselsättning och datum; ingen automatisk rangordning eller känsliga fria fält. | S/U + SQL + B275 + A266 |
| UX-093 | Visa kompletteringar och vad som saknas | Kompletteringsbegäran och svar visas i separat daterad historik; aktuell Komplettering krävs-status visar behovet. | S/U + SQL + B275 + A266 |
| UX-094 | Använd meddelandemallar för kompletteringar | Handläggaren kan lägga till kontakt-, inkomst-, referens- eller förtydligandemall utan att ersätta egen text. Längdgräns och dirty-guard gäller. | S/U + SQL + B275 + A266 |
| UX-095 | Samla visningar och deltagare | Separat Visningar och deltagare samlar tider, adress, bokade platser och deltagare. Period och deltagarstatus filtreras före paginering. Skyddade identiteter maskeras, kontaktdata kräver persons:read och relationer verifieras mot organisation/annons. | S/U + SQL + B275 + A266 |
| UX-096 | Visa erbjudandets sista svarsdatum | Skickat erbjudandes sista svarsdatum visas i svensk tid och serveravgjort förnyelseläge bibehålls. | S/U + SQL + B275 + I (scope in JSON) + A266 |
| UX-097 | Visa nästa tillåtna åtgärd istället för alla möjliga statusknappar | Endast tillåtna statusövergångar och erbjudandeåtgärder för den aktuella rollen och domänstatusen visas; riskfyllda övergångar kräver bekräftelse. | S/U + SQL + B275 + A266 |
| UX-098 | Visa vilka avtalsparter som har signerat | Avtal och signeringsunderlag visar signerad tid per part, väntande obligatorisk signatur, valfri signatur samt hyresvärdens kanoniska kontrasignering. | S/U + SQL + B265 + A266 |
| UX-099 | Visa inflyttningschecklista tydligare | Inflyttningschecklistan har egen tydlig disclosure, minst 44 px valytor, obligatoriska punkter, pending-låsning och bevarade svar vid fel. | S/U + SQL + I (scope in JSON) + A266 |
| UX-100 | Samla utflyttning, uppsägning och återpublicering i ett flöde | Uppsägning visar bekräftelse, avflyttningschecklista och nästa annonseringssteg. Slutförd avflyttning länkar till aktuellt objekt, befintliga annonser och ett nytt annonsutkast inom användarens behörighet. | S/U + SQL + I (scope in JSON) + A266 |
| UX-101 | Separera användare och rollhantering | Användare, rollkatalog, ny personalanvändare och ny roll har separata vyer och navigation. | S/U + SQL + B265 + A266 |
| UX-102 | Visa behörigheter med begripliga svenska beskrivningar | Rollansvar och behörigheter visas med svenska resurs- och åtgärdsbeskrivningar. | S/U + SQL + B265 + A266 |
| UX-103 | Visa vilka fastigheter personalen har åtkomst till | Varje rolltilldelning visar fastighetsnamn eller att rollen gäller organisationens fastigheter; länkar till fastighetsdetalj kräver dess egen läsbehörighet. | S/U + SQL + B265 + A266 |
| UX-104 | Förenkla inbjudan av nya användare | Inbjudan har namn, e-post och rollval med förklarat ansvar och ingen lösenordsinmatning från handläggaren. | S/U + SQL + B265 + A266 |
| UX-105 | Visa om användaren är aktiv, inbjuden eller avaktiverad | Aktiv, Inbjuden – väntar på aktivering, Avstängd och Ej aktiv skiljs med verkliga kontofält. | S/U + SQL + B265 + A266 |
| UX-106 | Förenkla återsändning av inbjudningar | Superadmin kan bekräfta ny aktiveringslänk för ett verkligt väntande personalkonto. Organisation, inbjudans identitet, roller och begränsning kontrolleras; samma Auth-ID och roller bevaras och utskicket auditeras. | S/U + SQL + B265 + A266 |
| UX-107 | Skapa en separat integrationsöversikt | Integrationer har egen översikt med anslutningar, jobb och granskningskö. | S/U + B265 + A266 |
| UX-108 | Ersätt rå JSON-inmatning med leverantörsanpassade formulär | Skapandeflödet har strukturerat provider- och namnval för den faktiskt installerade demo-adaptern; fri JSON/sekretessinput har tagits bort och stödgränsen framgår. | S/U + B265 + A266 |
| UX-109 | Visa senaste lyckade synkronisering | Senast lyckade synkronisering visas med svensk datum/tid per anslutning. | S/U + B265 + A266 |
| UX-110 | Visa integrationsfel med begripliga åtgärdsförslag | Felaktig eller delvis genomförd synk visar begriplig nästa åtgärd; tekniska detaljer är sekundära och delresultat kallas inte full framgång. | S/U + B265 + A266 |
| UX-111 | Samla API-nycklar och webhooks under systeminställningar | API-nycklar och webhooks ligger i systeminställningsgruppen och dess gemensamma inställningsöversikt. | Source + A266 |
| UX-112 | Förbättra filtrering av revisionsloggen | Revisionsloggen kan filtreras med svenska områdes-/åtgärdsval, aktörstyp, post och hela svenska kalenderdagar; filter följer pagineringen. | S/U + B265 + A266 |
| UX-127 | Minst 44 × 44 px klickyta för viktiga mobila kontroller | Viktiga admin- och delade kontroller har minst 44 px hög valyta, även meny, checklistor, åtgärder och bekräftelser. | S/U + B265 + A266 |
| UX-129 | Standardisera knappar för radering och riskfyllda åtgärder | Radering, nyckelspärr och noteringsborttagning använder delad bekräftelse med uttrycklig konsekvens och pending-lås. | S/U + B265 + A266 |
| UX-135 | Eliminera oavsiktlig horisontell scroll på mobilen | Auditkort bryter långa ID/nästlade värden; objektfiltrets flexbarn/select har min-width:0 och full mobilbredd; interna minbredder i editor/media har tagits bort. | S/U + B265 + A266 |
| UX-138 | Enhetliga bekräftelsedialoger | Delad DangerActionForm ger tydlig bekräftelse, Avbryt, Escape, fokusåtergång, pending och kvittens. | S/U + B265 + A266 |
| UX-140 | Visa formulärfel direkt vid relevant fält | Zod-fel omvandlas till fältfel och kopplas till befintliga kontroller med aria-invalid och aria-describedby; sammanfattningen får fokus. | S/U + B265 + A266 |
| UX-141 | Behåll formulärdata vid misslyckade anrop | Gemensamma och specialiserade formulär bevarar text, kryssrutor och filer vid returnerade fel och avbruten transport. | S/U + B265 + A266 |
| UX-142 | Tydliga laddningsindikatorer | Pending visar pågående text, aria-busy och låsta formulärfält. | S/U + B265 + A266 |
| UX-143 | Förhindra dubbla inskick | Pågående formulär kan inte skickas igen; befintlig domänidempotens bevaras och nya fastighetsutskick har exakt-idempotent atomiskt kommando. | S/U + B265 + A266 |
| UX-144 | Visa bekräftelse efter sparade ändringar | Kvittens visas efter lyckat serversvar; osäker transport visas som osäker och utlöser ingen falsk framgång. | S/U + B265 + A266 |
| UX-145 | Tydliga tomma listor med relevanta nästa steg | Nya adminlistor för audit, visning, konton, API, meddelanden och maintenance skiljer tomt urval från tom sida och erbjuder relevant nästa steg. | S/U + B265 + A266 |
| UX-146 | Varna innan användaren lämnar osparade ändringar | Dirty-tracking skyddar osparad inmatning och filer. Den delade guarden stödjer flera samtidiga formulär, unika dialog-ID och valfritt Spara; ingen hemlig browserlagring används. | S/U + B265 + A266 |
| UX-148 | Kontrollera tangentbordsnavigation och fokus | Fokus går till fel, resultat eller återställd utlösarkontroll; Escape stänger mobilmeny och riskbekräftelse; osparad-dialogen har tydligt Stanna kvar. | S/U + B265 + A266 |
| UX-170 | Raderingsbekräftelse saknar explicit fokushantering | Riskbekräftelsen flyttar fokus till Avbryt, Escape stänger bekräftelsen och fokus återgår till utlösarknappen; fel och kvittenser får fokus. | S/U + B265 + A266 |
| UX-171 | Gemensamma adminformulär återställer inte valda filer vid fel | React-native reset förhindras vid serverfel så valda filer faktiskt ligger kvar; endast bekräftad framgång remonterar formulärfält. | S/U + B265 + A266 |
| UX-172 | Gemensamma formulär saknar inbyggd återkoppling per fält | Generiskt ActionForm har inbyggd fältfeedback från AdminFormState.fieldErrors utan att kräva egen klientkod i varje serverrenderat formulär. | S/U + B265 + A266 |
| UX-204 | Visa uppdragsadress med vägbeskrivningslänk | Arbetsorderns behöriga adress har kodad vägbeskrivningslänk som öppnar ny flik med noopener/noreferrer. | Source; related browser + SQL + B265 + A266 |
| UX-205 | Gör kontakt med hyresgästen till en tydlig snabbåtgärd | Arbetsorderdetaljen har tydlig Kontakt för tillträde med minst 44 px hög tel-länk till det behöriga kontakttelefonnumret. | Source; related browser + SQL + B265 + A266 |
| UX-206 | Lyft fram information om huvudnyckel, tillträde och husdjur | Arbetsorderdetaljen lyfter faktiska uppgifter om huvudnyckel, husdjur, önskad tid och tillträdesinformation i en läsbar märkt sammanfattning. | Source; related browser + SQL + B265 + A266 |
| UX-207 | Skapa en separat arbetsorderdetaljsida | Entreprenören öppnar separat arbetsorderdetalj via /entreprenor?order=ID med sammanfattning, rapport, foton och tillåtna nästa steg. Återlänken bevarar listans urval. | Source; related browser + SQL + B265 + A266 |
| UX-209 | Förenkla rapportering av arbetstid och material | Arbetsrapporten samlar tid, valfri kostnad, material och utfört/kvarstående arbete med svensk decimalinmatning. | S/U + SQL + B265 + A266 |
| UX-210 | Visa sammanfattning innan arbetsorder färdigmarkeras | Färdigrapportering visar sammanfattning och kräver granskning; varje ändring i rapportfält återkallar bekräftelsen. | S/U + SQL + B265 + A266 |
| UX-211 | Säkert tillfälligt sparande vid dålig internetanslutning | Pågående rapport hålls i aktuell fliks minne vid anslutningsfel, inklusive kryssruta, och lämna-varning skyddar utkastet. Ingen känslig rapport sparas i localStorage. | S/U + SQL + B265 + A266 |
| UX-212 | Tydlig bekräftelse när arbetsrapport skickats | Efter kanoniskt DONE visas mottagningskvittens och den sparade rapporten; status skiljer rapporterad från godkänd. | S/U + SQL + B265 + A266 |
| UX-231 | Gör delvis signerade avtal enklare att administrera | Delvis signerat avtal har per-partstatus, aktuell version, dokument, verklig signeringsfrist och behöriga åtgärder för förlängning eller avslut efter fristen. | S/U + SQL + B265 + A266 |
| UX-232 | Förklara konsekvenserna innan signeringsprocessen avbryts | Före avslut beskrivs avtalsavslut, stängda sessioner, bevarade filer/signaturer, reservation och eventuellt återtaget erbjudande/återgång till granskning; orsak och uttrycklig bekräftelse krävs. | S/U + SQL + I (scope in JSON) + A266 |
| UX-236 | API-behörigheter anges som kommaseparerad text. Ersätt med grupperade kryssrutor | API-scopes väljs med grupperade svenska kryssrutor som representerar exakt den kanoniska whitelistens scopes. | S/U + B265 + A266 |
| UX-237 | IP-begränsningar anges som kommaseparerad text. Visa separata validerade fält | IP-adresser har egna validerade redigerbara rader, stöd för IPv4/IPv6, tillägg/borttagning och tydliga fältfel; servervalidering kvarstår. | S/U + B265 + A266 |
| UX-238 | API-nycklar kan återkallas från en direktknapp utan synlig bekräftelsedialog i vyn. Inför konsekvensvarning | Nyckelspärr kräver en andra uttrycklig bekräftelse med konsekvensen för anslutna integrationer. | S/U + B265 + A266 |
| UX-239 | Begreppet Revokera är tekniskt. Använd exempelvis Återkalla nyckel | Tekniska Revokerad/Revokera har ersatts av Spärrad/Spärra nyckeln. | S/U + B265 + A266 |
| UX-240 | Nyskapade API-nycklar presenteras som kodtext. Lägg till säker kopiering och information om att nyckeln måste sparas | En ny nyckel visas bara en gång med kopieringsknapp, återkoppling och förklaring att den måste sparas. | S/U + B265 + A266 |
| UX-250 | Revisionsloggen kräver tekniska entitetsnamn vid filtrering | Områdesfilter använder svenska verksamhetsnamn i stället för krav på tekniska entitetsnamn. | S/U + B265 + A266 |
| UX-251 | Visa ändringshistorik som begriplig före- och efterinformation | Ändrade fält visas före/efter med svenska fältnamn, Ja/Nej och läsbar nästlad information; oförändrade fält döljs. | S/U + B265 + A266 |
| UX-252 | Visa vem som utförde ändringen, när och genom vilken funktion | Varje händelse visar behörig aktörsetikett, tidpunkt, åtgärd och verksamhetsfunktion; långa ID:n kan radbrytas. | S/U + B265 + A266 |
| UX-258 | Möjliggör meddelandemallar för personal | Personal kan lägga till redigerbara drifts-, underhålls- och informationsmallar utan att ersätta egen text; kvarvarande platshållare stoppar granskning/skickande. | S/U + SQL + B265 + A266 |
| UX-259 | Möjliggör informationsutskick till en hel fastighet | Ett behörigt atomiskt utskick når aktuella hyresgäster/medhyresgäster i vald fastighet, deduplicerade. Framtida, tidigare, borgensmän, anonymiserade och andra organisationer ingår inte. | S/U + SQL + B265 + A266 |
| UX-260 | Visa mottagare och målgrupp innan massutskick | Förhandsgranskning visar exakt målgrupp, namn utan person-ID, kontoaktivering, antal, kanal och preferensundantag. Ändrad text/målgrupp ogiltiggör preview och ändrat serverurval avvisas utan skrivning. | S/U + SQL + B265 + A266 |
| UX-261 | Visa leveransstatus där integrationen stödjer det | Utskickshistorik redovisar faktiskt sparat i Mina sidors inkorg och läsmarkeringar; kvittensen gör inget påstående om e-postleverans. | S/U + SQL + B265 + A266 |
| UX-262 | Lägg till inställningar för frivilliga notifieringar | Utskick respekterar boendes kanoniska optionalNotificationsEnabled. Endast uttryckligt viktigt driftsmeddelande undantar preferensen; preview och slutligt urval använder samma predikat. | S/U + SQL + B265 + A266 |
| UX-263 | Visa viktiga driftmeddelanden på hyresgästens startsida | Personal väljer uttryckligen viktigt driftsmeddelande; Message.isImportant och behörig property-kontext sparas för residentagentens viktiga driftmeddelanden. | S/U + SQL + B265 + A266 |

## Original FAD cross-reference

The FAD master plan and recovered UX list use different number systems. This report does not equate identically numbered rows. Related detailed FAD items are041 (field associations),054 (property/unit/listing edit UI),148 (complete maintenance queue),181 (mobile focus/keyboard),223 (touch targets),224 (in-flow navigation),225 (mobile actions),227 (optimistic concurrency retained) and229 (long-content wrapping). FAD008/098/102 list completeness and FAD185 complete relation hydration are shared with root's pagination/relationship work. Existing O/PR25 atomic commands, authorization, protected identities, read receipts and optimistic version checks were preserved.


## Release handoff

No unresolved admin implementation defect remains from these original titles. The acceptance is local and versioned; final build277 and affected checks281/282 pass. Unchanged functional and full-audit evidence is inherited with its original261 build and harness identity. Parent/root reconciles all280 owners and the outstanding visual badge observations before hosted release. DNS/real external mail remain deferred by the user's instruction.
