> Active update, 2026-12-01: FAD-196/220/237 now have integrated source and targeted tests; exact SQL/browser/release gates are recorded in `fad-completion-20261201.md` and the completion PR. FAD-237 specifically concerns the effective application flag, including explicit false, not generic transfer audit. FAD-146 has a prepared ruleset but no activated protection. The row counts below remain the dated historical evidence snapshot and must not override those newer per-domain records. No broader closure is claimed.

# FAD-001–252 — avstämt statusregister

**Avstämning:** 2026-11-30 (17-ID evidence batch; PR #53/#55 are not treated as released). **Verifierad produktionsbas:** e49c5f8c254015ab7e0b5d7f8c963f6a7399b9e2 (PR #5–19). Produktionsdatabasens 110 migrationsversioner matchar repot.

Detta är en **dokumentations- och evidensavstämning**, inte 252 nya körda acceptansprov. Statusen V innebär ett riktat test eller konkret verifiering av den observerade bristen; den innebär inte att hela den ursprungliga användarresan har slutgodkänts. Status U innebär ingen dokumenterad rättning i hämtat underlag, inte ett säkert reproducerat produktionsfel. Status D inkluderar sju berörda sena ID:n där full ursprunglig acceptans saknas. Prioritet och originalstatus för FAD-001–196 kommer från den samlade granskningsrapporten den 28 november; huvudplanen har nu verifierats innehålla titel och avslutskrav för samtliga FAD-197–252. Äldre radnoteringar om saknat underlag avser tidigare avstämning. De räknas inte som stängda på gissning. Råa reproduktionsunderlag och privata detaljer publiceras inte i detta register.

## Antal

| Status | Antal |
|---|---:|
| V – Riktat verifierat | 75 |
| K – Kodrättat, acceptans kvar | 82 |
| D – Delvis rättat / mer underlag krävs | 57 |
| O – Tidigare rättning, omverifiering kvar | 28 |
| U – Ingen dokumenterad rättning | 9 |
| P – Pausat | 1 |
| **Totalt** | **252** |

**66 kod-/utredningspunkter:** D + U. **110 rättade/rapporterat rättade punkter behöver acceptans eller omverifiering:** K + O. **75 riktat verifierade**, inte automatiskt slutstängda. **1 pausad.** Totalt 176 poster utanför V/P; bredare originalacceptans kan fortfarande krävas.

### Bevis och fortsatt arbetssätt

- Etapp A: PR #5, `.agent-memory/remediation-2026-11-28-stage-a.md`; etapp B: PR #6; etapp C: PR #7, `.agent-memory/remediation-2026-11-28-stage-c.md`; etapp D: PR #8, `.agent-memory/remediation-2026-11-28-stage-d.md`. Äldre genomförandelogg `.agent-memory/remediation-2026-11-27.md`.
- CI 46158596463 verify: 267/267 enhetstester i 48 filer, lint, typecheck, build, statisk concurrency; security passerade. Föregående D-databasjobb (46158087307) passerade med samma migrationskedja; den sista ändringen var en explicit TypeScript-returtyp. Preview på exakt D-head READY och 6/6 HTTP/sida/redirect-kontroller passerade. Full CI på D-slutrevision var inte färdig vid merge; inte en all-grön CI-claim. Tidigare C-databasjobb: 30/30 SQL-sviter. Authentiserad E2E, faktisk e-post/extern webhook-leverans och breda belastningstester återstår.
- Prioritera U med känd originalbeskrivning, sedan D med reproducerad rest, därefter O och K med individuellt acceptansprov. FAD-146 (releasegrind), 141 (betalningsordning), 143 (identitet), 147/148/185 (test-/listtäckning) och 156/160 (verklig leverans/återställning) behöver särskilt följas upp. FAD-01 fortsatt pausat. Ingen DNS-ändring.
- Uppdatera status per ID med commit, testnamn/utfall och faktisk produktionsstatus; räkna aldrig testfall eller commits som nya fynd. Saknade originaltitlar/acceptanskriterier ska hämtas från ursprungliga granskningschattar innan definitiv stängning.

## Register per ID

| ID | Prioritet enligt tillgängligt underlag | Status | Källspår / nästa kontroll |
|---|---|---|---|
| FAD-001 | Pausad | P – Pausat | Historisk rapport: Pausat. |
| FAD-002 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-003 | P1 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-004 | P1 | V – Riktat verifierat | Strict HTTP 200 smoke gate; E2E passed in CI 46156456491. |
| FAD-005 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-006 | P2 | D – Delvis/underlag krävs | Upload supported; actual property photographs remain. |
| FAD-007 | P2 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-008 | P1 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-009 | P1 | V – Riktat verifierat | admin-unit-report-export.test.ts: all 1,201 rows and contracts retained. |
| FAD-010 | P2 | V – Riktat verifierat | auth-return-report-csv.test.ts: delimiters, quoting and multiline fields. |
| FAD-011 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-012 | P1 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-013 | P1 | V – Riktat verifierat | verify_inbound_accounting_retry.sql: claim/backoff/expired worker. |
| FAD-014 | P1 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-015 | P1 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-016 | P1 | V – Riktat verifierat | verify_application_offer_lifecycle.sql: expired offer. |
| FAD-017 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-018 | P1 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-019 | P1 | V – Riktat verifierat | webhook-worker.test.ts: inactive subscriptions not sent. |
| FAD-020 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-021 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-022 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-023 | P2 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-024 | P2 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-025 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-026 | P3 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-027 | P1 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-028 | P1 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-029 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-030 | P2 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-031 | P2 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-032 | P2 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. PR6. |
| FAD-033 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-034 | P1 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-035 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-036 | P1 | D – Delvis/underlag krävs | Extension/controlled closure implemented; reservation edge cases and real acceptance remain. |
| FAD-037 | P2 | V – Riktat verifierat | public-listing-ui.test.ts: commercial filters. |
| FAD-038 | P1 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-039 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-040 | P2 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-041 | P2 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. PR6. |
| FAD-042 | P1 | V – Riktat verifierat | verify_tenant_import_identity.sql: conflicting identity rejected. |
| FAD-043 | P1 | V – Riktat verifierat | account-signing-recovery.test.ts: successful claim survives failed login. |
| FAD-044 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-045 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-046 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-047 | P1 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-048 | P1 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-049 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-050 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-051 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-052 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-053 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-054 | P2 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. PR6. |
| FAD-055 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-056 | P1 | V – Riktat verifierat | verify_payment_currency.sql: mismatch rejected. |
| FAD-057 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-058 | P2 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-059 | P1 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-060 | P2 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-061 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-062 | P1 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-063 | P1 | V – Riktat verifierat | verify_work_order_assignment.sql: atomic assignment. |
| FAD-064 | P1 | V – Riktat verifierat | verify_work_order_lifecycle.sql: booking, sibling and completion states. |
| FAD-065 | P2 | V – Riktat verifierat | verify_work_order_lifecycle.sql: supplier and scheduled time required. |
| FAD-066 | P1 | D – Delvis/underlag krävs | Uncertain outcome/lease safeguards; controlled reconciliation still missing. PR6. |
| FAD-067 | P1 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-068 | P2 | V – Riktat verifierat | verify_listing_media.sql: media ordering and cover. |
| FAD-069 | P2 | V – Riktat verifierat | api-request.test.ts: malformed JSON maps to client error. |
| FAD-070 | P2 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. PR6. |
| FAD-071 | P2 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-072 | P2 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-073 | P2 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-074 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-075 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-076 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-077 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-078 | P1 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-079 | P1 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-080 | P1 | V – Riktat verifierat | verify_invitation_revocation.sql: replacement, old email and reuse. |
| FAD-081 | P2 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-082 | P1 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-083 | P1 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-084 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-085 | P2 | D – Delvis/underlag krävs | Digital code exists; signed-in journey/acceptance remains. |
| FAD-086 | P2 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-087 | P1 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-088 | P2 | D – Delvis/underlag krävs | Controlled attachment and webhook retention; other categories remain. |
| FAD-089 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-090 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-091 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-092 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-093 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-094 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-095 | P1 | V – Riktat verifierat | verify_application_offer_lifecycle.sql: frozen offer terms. |
| FAD-096 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-097 | P2 | V – Riktat verifierat | Production and GitHub migration versions compared: 108/108, exact set match. |
| FAD-098 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-099 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-100 | P2 | V – Riktat verifierat | verify_listing_media.sql: private bucket and policy; actual object access still needs acceptance. |
| FAD-101 | P2 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-102 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-103 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-104 | P2 | V – Riktat verifierat | verify_co_tenant_access.sql: role and date period. |
| FAD-105 | P1 | V – Riktat verifierat | verify_listing_opening.sql: catalog and application conditions. |
| FAD-106 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-107 | P2 | V – Riktat verifierat | verify_application_offer_lifecycle.sql: person/unit duplicate rejected. |
| FAD-108 | P2 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-109 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-110 | P1 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. PR6. |
| FAD-111 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-112 | P2 | V – Riktat verifierat | public-listing-ui.test.ts: bounded pagination window. |
| FAD-113 | P1 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-114 | P1 | V – Riktat verifierat | account-signing-recovery.test.ts: previous code survives email failure. |
| FAD-115 | P2 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-116 | P2 | V – Riktat verifierat | public-listing-ui.test.ts: whole selected date included. |
| FAD-117 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-118 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-119 | P1 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-120 | P2 | V – Riktat verifierat | external-api-invoice-lines.test.ts: complete pages, 1,201 invoice lines and references. |
| FAD-121 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-122 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-123 | P2 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-124 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-125 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-126 | P2 | D – Delvis/underlag krävs | Historisk rapport: Delvis åtgärdat. |
| FAD-127 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-128 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-129 | P2 | V – Riktat verifierat | verify_application_offer_lifecycle.sql: repeated move-in preserves checklist. |
| FAD-130 | P1 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-131 | P1 | O – Tidigare rättning, omverifiering kvar | Historisk rapport: Ej omverifierat. Individuellt omprov krävs. |
| FAD-132 | P2 | V – Riktat verifierat | verify_listing_media.sql: new property defaults internal. |
| FAD-133 | P1 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-134 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kodrättat; full acceptans återstår. Acceptansprov krävs. |
| FAD-135 | P1, föreslagen | V – Riktat verifierat | verify_system_role_identity.sql: custom role cannot acquire reserved privileges. |
| FAD-136 | P1 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. PR5. Acceptansprov krävs. |
| FAD-137 | P1 | V – Riktat verifierat | PR #51 verify_contract_signing_source.sql: preserves signatures, releases reservation and restores public catalog, retains manual BLOCKED. Main CI 46419795492 green. |
| FAD-138 | P1 | V – Riktat verifierat | PR #6 rättade avtalsövergångarna. PR #43 provar att den generella funktionen kräver specialiserade kommandon för signering, aktivering, uppsägning och avslut. Provet kontrollerar också att ett hävt avtal kan arkiveras med statushistorik. |
| FAD-139 | P1 | V – Riktat verifierat | verify_tenant_import_identity.sql and verify_external_financial_snapshots.sql: reference conflict. PR5. |
| FAD-140 | P1 | V – Riktat verifierat | verify_external_financial_snapshots.sql: rejected state transition leaves snapshot intact. PR5. |
| FAD-141 | P1 | V – Riktat verifierat | PR #12 reproducerade 200 → 250 → sen 200 i testmiljön före rättningen; SQL-regression och produktionsmigration verifierade. |
| FAD-142 | P1 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. main-kodkontroll. Acceptansprov krävs. |
| FAD-143 | P1 | D – Delvis/underlag krävs | PR #52 customer review and merged PR #54 direct audit snapshots; PR #55 work-order relations pending. Other free-text/linked entity disclosures still require review. |
| FAD-144 | P1 | V – Riktat verifierat | PR #13 och #15. Produktionsauditen för release f1e6bca innehöll noll fynd. |
| FAD-145 | P1 | V – Riktat verifierat | CI 46156456491: database reset and 30 SQL suites passed. PR5. |
| FAD-146 | P1 | D – Delvis/underlag krävs | PR #11 och #14 isolerar CI-köer och Supabase-portar. Grenskydd och obligatoriska checkar kräver GitHub-administration. |
| FAD-147 | P2 | D – Delvis/underlag krävs | PR #15 verifierade sökande, ägare, rollseparation och utloggning i CI. Fulla hyresgäst-, signerings-, e-post- och lastprov återstår. |
| FAD-148 | P2 | D – Delvis/underlag krävs | Portal history pagination and admin relation tests green on main; PR #53 adds 1,201-row details. Original >201 admin workflow acceptance remains. |
| FAD-149 | P2 | V – Riktat verifierat | Autentiserat CI-prov mot lokal Supabase verifierar sista sidan av 501 prenumerationer och exakt leveransantal. Tidigare repositoryprov verifierar fast antal tabellanrop per sida. Ursprungligt latensmål saknas. |
| FAD-150 | P2 | U – Ingen dokumenterad rättning | PR #53 bounded WebP variants, authorization on cached reads, mobile/desktop acceptance. SQL/unit green on prior head; browser release pending. |
| FAD-151 | P2 | V – Riktat verifierat | Existing property-photo queue, atomic adoption and fencing; verify_listing_editor_and_order.sql and verify_listing_media_cleanup_claims.sql green on main CI 46419795492. PR #55 adds whole-property deletion acceptance; actual Storage path remains separately checked. |
| FAD-152 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. PR6. Acceptansprov krävs. |
| FAD-153 | P2 | V – Riktat verifierat | PR #17 jämförde två förhandsversioner och produktionen verifierades i Dublin. Längre uppföljning av svarstider återstår. |
| FAD-154 | P2 | U – Ingen dokumenterad rättning | PR #53 durable 50-row import batches and 500-row interrupted replay test; database passed on prior head. Merge/release pending. |
| FAD-155 | P2 | V – Riktat verifierat | PR #51 permissions.test.ts and verify_system_role_identity.sql: wildcard denial, delegation bounds, allowed role; main CI 46419795492 green. |
| FAD-156 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. PR7. Acceptansprov krävs. |
| FAD-157 | P2 | U – Ingen dokumenterad rättning | Historisk rapport: Kvarstående. Ny reproduktion/rättning behövs. |
| FAD-158 | P1 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. main-kodkontroll. Acceptansprov krävs. |
| FAD-159 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. main-kodkontroll. Acceptansprov krävs. |
| FAD-160 | P1 | K – Kodrättat, acceptans kvar | PR #46 och main-CI 46408887643 verifierar lokalt kontobindning vid återställning och att en använd länk nekas. Verklig extern e-post och full återställningsresa återstår. |
| FAD-161 | P1 | D – Delvis/underlag krävs | PR8 restores accessible historical pages; authenticated post-tenancy acceptance remains. PR8, main-kodkontroll. |
| FAD-162 | P2 | K – Kodrättat, acceptans kvar | Existing shared favorite events on main; this PR replaces them with per-listing coordinator, including late subscribers and failed operations; browser acceptance pending. |
| FAD-163 | P2 | K – Kodrättat, acceptans kvar | Main public-catalog detail retains all viewings; this PR adds 12-viewing regression incl sixth. Actual booking of sixth pending. |
| FAD-164 | P2 | D – Delvis/underlag krävs | Separate local category link; featured-filter parity still needs verification. main-kodkontroll. |
| FAD-165 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. main-kodkontroll. Acceptansprov krävs. |
| FAD-166 | P2 | D – Delvis/underlag krävs | Projection reduction; full efficiency acceptance pending. PR6. |
| FAD-167 | P3 | V – Riktat verifierat | Production sitemap returned four property links; two distinct pages HTTP 200 with distinct titles and canonical. main-kodkontroll. |
| FAD-168 | P2 | D – Delvis/underlag krävs | canSign used in list/detail; all surfaces and expiry explanation need acceptance. main-kodkontroll. |
| FAD-169 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. main-kodkontroll. Acceptansprov krävs. |
| FAD-170 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. main-kodkontroll. Acceptansprov krävs. |
| FAD-171 | P2 | V – Riktat verifierat | ux-maintenance-portal-recovery.test.ts verifies exact request/owner, retry slot, byte hash, no duplicate case/document, response loss; main CI 46419795492 green. Browser acceptance separate. |
| FAD-172 | P3 | K – Kodrättat, acceptans kvar | Swedish labels already implemented; this PR formats amounts in kr and areas in m² and tests active filters/sort. Mobile acceptance pending. |
| FAD-173 | P3 | U – Ingen dokumenterad rättning | Historisk rapport: Kvarstående. Ny reproduktion/rättning behövs. |
| FAD-174 | P2 | D – Delvis/underlag krävs | Historical unit distinguished; full historical address acceptance pending. main-kodkontroll. |
| FAD-175 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. main-kodkontroll. Acceptansprov krävs. |
| FAD-176 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. main-kodkontroll. Acceptansprov krävs. |
| FAD-177 | P2 | V – Riktat verifierat | NotesPanel rendered outside update gate on main; listing-notes-access.test.ts checks read/write variants; main CI 46419795492 green. Full user journey remains separate. |
| FAD-178 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. PR6. Acceptansprov krävs. |
| FAD-179 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. main-kodkontroll. Acceptansprov krävs. |
| FAD-180 | P3 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. main-kodkontroll. Acceptansprov krävs. |
| FAD-181 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. PR5. Acceptansprov krävs. |
| FAD-182 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. main-kodkontroll. Acceptansprov krävs. |
| FAD-183 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. main-kodkontroll. Acceptansprov krävs. |
| FAD-184 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. main-kodkontroll. Acceptansprov krävs. |
| FAD-185 | P2 | D – Delvis/underlag krävs | PR #9 och #11 samt riktade prov för personroller, rolltilldelningar, rollbehörigheter, ansökningsmedlemmar, avtalsparter, objektens hyresgäster och personlistans personalroller och aktiva avtalsparter. Annonsmedier hämtas också med paginering och bibehållen visningsordning. Andra relationer återstår. |
| FAD-186 | P2 | D – Delvis/underlag krävs | Internal report fields and parsing exist; complete workflow acceptance pending. main-kodkontroll. |
| FAD-187 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. PR6. Acceptansprov krävs. |
| FAD-188 | P2 | K – Kodrättat, acceptans kvar | Historisk rapport: Kvarstående. PR6. Acceptansprov krävs. |
| FAD-189 | P2 | D – Delvis/underlag krävs | Main listing-media-finalization.test.ts preserves uncertain committed object. PR #53 adds file readback and durable adoption/cleanup; release pending. |
| FAD-190 | P2 | V – Riktat verifierat | remediation-stage-a.test.ts: text formulas neutralized. PR5. |
| FAD-191 | P2 | V – Riktat verifierat | Autentiserade avtal-, objekt- och annonsrutter verifierar att nollvärden bevaras och skiljs från null. Serializerproven täcker även strängnoll. |
| FAD-192 | P2 | V – Riktat verifierat | PR #5 bevarar åtkomsten för den som har signerat. Det autentiserade provet i PR #45 bekräftar att det sparade underlaget går att hämta med oförändrad kontrollsumma efter avbrott, att ny signering är stängd och att en annan användare nekas åtkomst. |
| FAD-193 | P2 | V – Riktat verifierat | Ombokning jämför den tidigare bokningstiden under radlås. CI provar samtidiga admin- och entreprenörsanrop och kräver att exakt en ändring sparas. Tidigare tidszonstest täcker förifyllning. |
| FAD-194 | P2 | V – Riktat verifierat | remediation-work-report.test.ts and verify_work_order_lifecycle.sql: invalid values rejected. main-kodkontroll. |
| FAD-195 | P2 | V – Riktat verifierat | verify_application_offer_lifecycle.sql: blocked unit offer. PR5. |
| FAD-196 | P2 | U – Ingen dokumenterad rättning | Historisk rapport: Kvarstående. Ny reproduktion/rättning behövs. |
| FAD-197 | — | D – Delvis/underlag krävs | Stage A partial contract-reference correction. PR5. |
| FAD-198 | — | K – Kodrättat, acceptans kvar | Historical contract matching; originalacceptans saknas. PR5. Acceptansprov krävs. |
| FAD-199 | — | K – Kodrättat, acceptans kvar | Invoice / contract / unit link; originalacceptans saknas. PR5. Acceptansprov krävs. |
| FAD-200 | — | K – Kodrättat, acceptans kvar | Import response state; originalacceptans saknas. PR6. Acceptansprov krävs. |
| FAD-201 | — | D – Delvis/underlag krävs | PR #53 real HTTP API workload 1/5/20 clients passed in E2E 46453320581; same-key 100 requests one actual update, strict quota and revocation. Full release pending. |
| FAD-202 | — | V – Riktat verifierat | Repositoryprov mot lokal PostgreSQL verifierar normalisering och att procent och understreck behandlas bokstavligt även när närliggande identiteter finns. |
| FAD-203 | — | V – Riktat verifierat | GitHub #10 identifierar återställning av lyckad leverans. Villkorad uppdatering kontrollerar organisation, status, försök och att lyckad leveranstid saknas. Fyra enhetsprov täcker bevarad leveranshistorik och tillåten återköning. Test med verklig kö och leverantör återstår. |
| FAD-204 | — | V – Riktat verifierat | Riktat repositoryprov verifierar samma innehåll, konflikt för typ och belopp samt åtskilda organisations-ID:n. |
| FAD-205 | — | D – Delvis/underlag krävs | Stage A partial credit/reference correction. PR5. |
| FAD-206 | — | V – Riktat verifierat | PR #32:s autentiserade CI-prov mot lokal Supabase kontrollerar ursprungs-ID och externa referenser i lista och detalj. Repositoryprovet kontrollerar även organisationsgränsen. |
| FAD-207 | — | K – Kodrättat, acceptans kvar | Issue #10 återger originalbristen. `.agent-memory/remediation-2026-11-28-payment-review.md` och aktuell ReviewMatchFields visar att betalning/avtal inte kräver personval. Autentiserat konflikt- och leverantörsprov återstår. |
| FAD-208 | — | D – Delvis/underlag krävs | PR #23 kräver bekräftad kunduppdatering före ommappning. Enhetsprov täcker lyckad och utebliven skrivning. Samtidighet, ordning och leverantörsprov återstår. |
| FAD-209 | — | V – Riktat verifierat | Workerprov verifierade HTTP 503 vid städningsfel och oförändrade resultat för lyckade deljobb. |
| FAD-210 | — | V – Riktat verifierat | Den globala kön kräver schedulerbehörighet. Prov verifierade att lokala sessioner nekas utan att starta något globalt deljobb. |
| FAD-211 | — | V – Riktat verifierat | verify_coapplicant_invites.sql: co-applicant withdrawal rejected. PR5. |
| FAD-212 | — | K – Kodrättat, acceptans kvar | Viewing booking relation; originalacceptans saknas. PR6. Acceptansprov krävs. |
| FAD-213 | — | K – Kodrättat, acceptans kvar | Waiting list after listing ends; originalacceptans saknas. PR6. Acceptansprov krävs. |
| FAD-214 | — | K – Kodrättat, acceptans kvar | Co-applicant summary; originalacceptans saknas. PR6. Acceptansprov krävs. |
| FAD-215 | — | K – Kodrättat, acceptans kvar | Termination status; originalacceptans saknas. PR5. Acceptansprov krävs. |
| FAD-216 | — | K – Kodrättat, acceptans kvar | Withdrawal of termination; originalacceptans saknas. PR6. Acceptansprov krävs. |
| FAD-217 | — | D – Delvis/underlag krävs | PR6 records touched ID; original acceptance not recovered. PR6. |
| FAD-218 | — | V – Riktat verifierat | CI provar schemalagd väg mot riktig lokal Storage. En utgången stagingfil rensas utan uppladdningstrafik medan färsk stagingfil och slutfil finns kvar. PR #18 täcker batchgräns och återförsök. |
| FAD-219 | — | V – Riktat verifierat | Autentiserat CI-prov mot riktig lokal Storage täcker utgången och förnyad länk, filens innehåll, annan användare samt borttagen läsrätt. Webbläsarbeteende i en långlivad flik ligger utanför backendprovet. |
| FAD-220 | — | D – Delvis/underlag krävs | PR6 records touched ID; original acceptance not recovered. PR6. |
| FAD-221 | — | V – Riktat verifierat | ux-public-completion.test.tsx and public-listing-ui.test.ts: active filter visibility, category filtering, sort and pagination; main CI 46419795492 green. Full original saved-search browser round trip separate. |
| FAD-222 | — | V – Riktat verifierat | remediation-enum-filter.test.ts: invalid filters rejected. PR5. |
| FAD-223 | — | D – Delvis/underlag krävs | Touch targets partially corrected. PR5, PR6. |
| FAD-224 | — | D – Delvis/underlag krävs | PR5 records navigation changes; original acceptance not recovered. PR5. |
| FAD-225 | — | D – Delvis/underlag krävs | PR6 records touched ID; original acceptance not recovered. PR6. |
| FAD-226 | — | V – Riktat verifierat | ux-dashboard-drilldown.test.ts checks exact contract, move-out, webhook and sync filter populations before paging; main CI 46419795492 green. All metric browser comparisons remain separate. |
| FAD-227 | — | D – Delvis/underlag krävs | Befintligt statusskydd kompletterat med tidskontroll vid ombokning och riktat samtidighetsprov. Övriga samtidighetsfall i originalfyndet behöver identifieras. PR6. |
| FAD-228 | — | D – Delvis/underlag krävs | PR5 records navigation changes; original acceptance not recovered. PR5. |
| FAD-229 | — | D – Delvis/underlag krävs | PR5 records message wrapping; original acceptance not recovered. PR5. |
| FAD-230 | — | U – Ingen dokumenterad rättning | Originalbeskrivning saknas i hämtat underlag. |
| FAD-231 | — | D – Delvis/underlag krävs | PR5 records unit labels; original acceptance not recovered. PR5. |
| FAD-232 | — | V – Riktat verifierat | CI mot lokal Supabase Auth och PostgreSQL täcker utgången länk, återkallelse vid omskick och exakt ett konto vid samtidiga försök. De ursprungliga acceptanskriterierna saknas. |
| FAD-233 | — | V – Riktat verifierat | remediation-stage-a.test.ts: invalid offer response rejected. PR5. |
| FAD-234 | — | V – Riktat verifierat | saved-search.test.ts canonical reordered criteria use same conflict key and explicit 201/200; main CI 46419795492 green. This PR adds numeric normalization test; parallel tabs still require browser acceptance. |
| FAD-235 | — | K – Kodrättat, acceptans kvar | Media removal confirmation; originalacceptans saknas. PR5. Acceptansprov krävs. |
| FAD-236 | — | U – Ingen dokumenterad rättning | Originalbeskrivning saknas i hämtat underlag. |
| FAD-237 | — | K – Kodrättat, acceptans kvar | Internal transfer audit; originalacceptans saknas. PR5. Acceptansprov krävs. |
| FAD-238 | — | U – Ingen dokumenterad rättning | Originalbeskrivning saknas i hämtat underlag. |
| FAD-239 | — | V – Riktat verifierat | SQL-prov i isolerad miljö avvisade tidigare tid för både admin- och entreprenörsvägen utan statusändring. Framtida bokning fungerade. |
| FAD-240 | — | V – Riktat verifierat | PR #18 och isolerat SQL-prov verifierade återöppning, ny avslutningstid och bevarade statushändelser. |
| FAD-241 | — | V – Riktat verifierat | integration-review-protection.test.ts: failed review does not remap identity. PR7. |
| FAD-242 | — | V – Riktat verifierat | Autentiserad fakturaimport verifierar att dubbla referensfält på samma avtal ger samma avtals- och objektkoppling och att tvetydighet eller fel avtalspart går till granskning utan fakturaskrivning. |
| FAD-243 | — | V – Riktat verifierat | Autentiserad fakturaimport verifierar att en korrekt kredit behåller ursprungsfakturans ID. Saknat ursprung, fel kund eller fel valuta går till granskning utan fakturaskrivning. |
| FAD-244 | — | V – Riktat verifierat | Alla dokumenterade eventtyper provade. Workerprov verifierar permanent avvisning och återförsök vid temporärt fel. |
| FAD-245 | — | V – Riktat verifierat | Repositoryprov mot lokal PostgreSQL verifierar att lyckad synk flyttar fram synktiden, att misslyckad eller delvis lyckad synk bevarar den och att en äldre slutförandetid inte skriver över en nyare. |
| FAD-246 | — | U – Ingen dokumenterad rättning | Originalbeskrivning saknas i hämtat underlag. |
| FAD-247 | — | D – Delvis/underlag krävs | Signeringsunderlag och bilagor kontrolleras för PDF-version och avslutande EOF innan lagring. Riktade prov för avklippta och felmärkta filer. Originalacceptans och eventuell validering av dokumentets interna struktur återstår. |
| FAD-248 | — | D – Delvis/underlag krävs | Source hash/version checks improved; full attachment/signing journey remains. PR5. |
| FAD-249 | — | V – Riktat verifierat | Autentiserat CI-prov ignorerar första signeringssvaret och gör två samtidiga omförsök. Båda returnerar samma sparade signatur-ID. PR #30 verifierade beständig kvittens vid omladdning. Transportavbrott i webbläsare ligger utanför backendprovet. |
| FAD-250 | — | V – Riktat verifierat | PostgreSQL 17 släppte igenom exakt fem av tolv samtidiga uttag. SQL-provet verifierar separat personkvot och återställning efter fönstret. Formulärets användaråterkoppling ligger utanför backendprovet. |
| FAD-251 | — | V – Riktat verifierat | Stage A active-provider uniqueness migration and production introspection. PR5. |
| FAD-252 | — | V – Riktat verifierat | verify_portal_export_and_maintenance_mail.sql: retry deduplication and payload guard. PR5. |

## ID-listor för arbetskö

**V – Riktat verifierat (75):** FAD-004, FAD-009, FAD-010, FAD-013, FAD-016, FAD-019, FAD-037, FAD-042, FAD-043, FAD-056, FAD-063, FAD-064, FAD-065, FAD-068, FAD-069, FAD-080, FAD-095, FAD-097, FAD-100, FAD-104, FAD-105, FAD-107, FAD-112, FAD-114, FAD-116, FAD-120, FAD-129, FAD-132, FAD-135, FAD-137, FAD-138, FAD-139, FAD-140, FAD-141, FAD-144, FAD-145, FAD-149, FAD-151, FAD-153, FAD-155, FAD-167, FAD-171, FAD-177, FAD-190, FAD-191, FAD-192, FAD-193, FAD-194, FAD-195, FAD-202, FAD-203, FAD-204, FAD-206, FAD-209, FAD-210, FAD-211, FAD-218, FAD-219, FAD-221, FAD-222, FAD-226, FAD-232, FAD-233, FAD-234, FAD-239, FAD-240, FAD-241, FAD-242, FAD-243, FAD-244, FAD-245, FAD-249, FAD-250, FAD-251, FAD-252.

**K – Kodrättat, acceptans kvar (82):** FAD-003, FAD-008, FAD-011, FAD-018, FAD-020, FAD-021, FAD-022, FAD-025, FAD-026, FAD-028, FAD-029, FAD-033, FAD-034, FAD-038, FAD-039, FAD-050, FAD-051, FAD-052, FAD-053, FAD-055, FAD-059, FAD-061, FAD-075, FAD-076, FAD-077, FAD-079, FAD-082, FAD-084, FAD-089, FAD-093, FAD-098, FAD-102, FAD-103, FAD-106, FAD-109, FAD-111, FAD-117, FAD-118, FAD-121, FAD-122, FAD-124, FAD-125, FAD-127, FAD-128, FAD-130, FAD-133, FAD-134, FAD-136, FAD-142, FAD-152, FAD-156, FAD-158, FAD-159, FAD-160, FAD-162, FAD-163, FAD-165, FAD-169, FAD-170, FAD-172, FAD-175, FAD-176, FAD-178, FAD-179, FAD-180, FAD-181, FAD-182, FAD-183, FAD-184, FAD-187, FAD-188, FAD-198, FAD-199, FAD-200, FAD-207, FAD-212, FAD-213, FAD-214, FAD-215, FAD-216, FAD-235, FAD-237.

**D – Delvis/underlag krävs (57):** FAD-006, FAD-007, FAD-012, FAD-014, FAD-015, FAD-023, FAD-024, FAD-027, FAD-032, FAD-036, FAD-041, FAD-047, FAD-048, FAD-054, FAD-058, FAD-062, FAD-066, FAD-067, FAD-070, FAD-078, FAD-083, FAD-085, FAD-087, FAD-088, FAD-110, FAD-113, FAD-115, FAD-119, FAD-123, FAD-126, FAD-143, FAD-146, FAD-147, FAD-148, FAD-161, FAD-164, FAD-166, FAD-168, FAD-174, FAD-185, FAD-186, FAD-189, FAD-197, FAD-201, FAD-205, FAD-208, FAD-217, FAD-220, FAD-223, FAD-224, FAD-225, FAD-227, FAD-228, FAD-229, FAD-231, FAD-247, FAD-248.

**O – Tidigare rättning, omverifiering kvar (28):** FAD-002, FAD-005, FAD-017, FAD-030, FAD-031, FAD-035, FAD-040, FAD-044, FAD-045, FAD-046, FAD-049, FAD-057, FAD-060, FAD-071, FAD-072, FAD-073, FAD-074, FAD-081, FAD-086, FAD-090, FAD-091, FAD-092, FAD-094, FAD-096, FAD-099, FAD-101, FAD-108, FAD-131.

**U – Ingen dokumenterad rättning (9):** FAD-150, FAD-154, FAD-157, FAD-173, FAD-196, FAD-230, FAD-236, FAD-238, FAD-246.

**P – Pausat (1):** FAD-001.
