# Test- och releasegrind

Grinden körs på den slutliga sammanhållna revisionen. Använd projektets låsta
Node 22.16.0/npm 10.9.2, installerade låsta beroenden och en isolerad riktig
PostgreSQL/Supabase Auth/Storage-miljö. CI använder Docker och Supabase CLI;
en likvärdig dokumenterad lokal tjänstestack kan användas för lokal acceptans.
Syntetiska mutationstester får inte riktas mot produktion.

```bash
npm ci
npm run lint
npm run verify:accounts
npm run verify:login-dashboard
npm run verify:consistency
npm run typecheck
npm run test:unit
supabase start
npm run db:reset
npm run db:verify
npm run test:rls
npm run test:concurrency
npm run build
npm run start
npm run test:e2e
```

Därutöver kör CI samtliga `supabase/tests/*.sql` med `ON_ERROR_STOP=1` efter en
ren reset samt `scripts/e2e-auth.mjs` efter den publika E2E-kontrollen.
`test:concurrency` är en statisk kontroll; den ersätter inte verkliga
överlappande databassessioner. Kräv riktiga samtidighetstester för ansökan,
visningskapacitet, erbjudandeacceptans, avtalsaktivering, versionsskapande,
workerclaim och idempotens när dessa gränser berörs. Mediaadoption och
rensning behöver motsvarande lås-/lease-tester. Kör om berörda scenarier vid
en ändring, inte orelaterade breda sviter utan ett konkret kvarvarande behov.

## Verifiering av användarflöden

Verifiera berörda flöden i en renderad webbläsare från inloggning och synlig
åtgärd till API/databas/Storage och slutligt gränssnitt. En HTTP 200 eller en
kodsträng räcker inte. Kontrollera relevanta negativa behörighetsgränser,
fel/återförsök, exakt antal bestående poster, mobil layout och att användarens
osparade inmatning bevaras. Testharnessen måste vägra okända eller tomma
scenarioval och icke-lokala databasmål.

UX-harnessen och körda scenarier är dokumenterade i
[runtimejournalen](../.agent-memory/ux-runtime-verification.md). O:s riktade
signerings- och statusacceptans ligger i `scripts/e2e-stage-o.mjs`. Lokalt fångad
lokal e-post visar applikationsbeteende; faktisk providerleverans kräver eget
bevis. Den vanliga CI-smoken ska inte beskrivas som att alla lokala
webbläsarscenarier körs där.

## Hostad release

Kräv gröna verify-, database-, security- och e2e-jobb för slutlig PR-revision.
Kontrollera huvudgrenens exakta SHA efter merge och dess CI. En Vercel-build
måste vara READY på rätt merge-SHA och därefter knuten till de avsedda
produktionsaliasen. Bekräfta faktisk publik åtkomst, relevanta negativa
åtkomstkontroller och ordinarie workerdrift. En skapad deployment eller ett
grönt lokalt test är inte ett produktionsbevis.

Databasändringar görs endast som granskade framåtmigrationer. Jämför
versionshistorik och berörda ACL/RLS/invarianter före och efter en sådan
rollout. Kör inte om seed i produktion för att bevisa lokala seed-tester.
Avvikelser och uttryckliga användarbeslut dokumenteras med exakt omfattning.

### Skrivskyddad kontroll av releasekandidaten

Exportera bara version och namn från rätt produktionsprojekt med en redan
konfigurerad skrivskyddad databasanslutning. Spara sedan GitHub-resultatet för
kandidatens körning och kontrollera det från repots rot.

```bash
psql -XqAt -F $'\t' -v ON_ERROR_STOP=1 > "$ledger_file" <<'SQL'
BEGIN READ ONLY;
SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version;
COMMIT;
SQL
gh api "repos/heke99/fastighetsvard/actions/runs/$ci_run" > "$run_file"
gh api "repos/heke99/fastighetsvard/actions/runs/$ci_run/jobs?filter=latest" > "$jobs_file"
node scripts/verify-release-candidate.mjs "$candidate_sha" preview "$run_file" "$jobs_file" "$ledger_file"
```

`preview` redovisar exakt vilka framåtmigrationer som återstår. Använd
`production` med körningen från push till `main` och en ny export efter
migration och före promotion. Då måste hela migrationsserien matcha. Läs
även tillbaka aktiva alias och verifiera det avsedda rollbackmålet mot det nya
schemat. Kontrollen avser migrationsregistret och CI, medan behörighets- och
driftproven körs separat.

### Kontrollera befintliga annonskategorier före utrullning

Kör `supabase/release/check-listing-category-rollout.sql` på den aktuella
katalogen före `20261203123080`. Rapporten räknar felkategoriserade annonser,
utkast som kan rättas, publika annonser som kommer att döljas och berörda
annonser med pågående ansökningar eller skickade erbjudanden. Om resultatet
visar publika annonser som kommer att döljas, dokumentera hur de ska hanteras
inför annonseringsstart. Befintliga ansökningar och erbjudanden ligger kvar på
ursprungsannonsen. Ägaren kan använda **Duplicera som utkast** för en ny
annons i rätt kategori.

### Kontrollera bindande avtalsperioder inför återuthyrning

Kör `supabase/release/check-reletting-binding-periods.sql` före
`20261203123160`. Utred ogiltiga perioder och överlapp. En godkänd uppsägning
daterad före avtalets start frigör ingen bindande period. Migreringen bygger om databasens
överlappsvillkor och avbryter om tabellåsen inte kan tas. Kör förkontrollen igen
inför en eventuell schemaåterställning. En träff i `legacy_overlap_pairs`
betyder att en godkänd uppsägning möjliggjort ett efterföljande avtal som
måste hanteras innan det tidigare villkoret kan återinföras. En återgång av
appversion kan behålla det nya schemat och samma anropssignaturer.

### Avveckla äldre skrivkommandon för annonser och erbjudanden

Vid utrullningen som inför granskade versioner behöver äldre appinstanser
fortfarande kunna använda sina tidigare RPC-signaturer. Efter att både
sådana instanser och det äldre rollbackmålet har avvecklats flyttar
releaseansvarig SQL från
`supabase/release/retire-unreviewed-rental-commands.sql` till en granskad
framåtmigration. Uppdatera samtidigt de exakta ACL-förväntningarna i
`scripts/verify-function-grants.mjs` och databasens grant-svit till den nya
fasen. Kör samma negativa versionsprov och vanliga publicerings- och
erbjudandeflöden före promotion.

Efter avvecklingen kräver publicering aktuell annonsversion och erbjudanden
granskad ansökningsversion, hyra och tillträde för personalens RPC-anrop.
De nya kommandona använder samma interna skrivlogik med sina egna
versionskontroller. Planera ett rollbackmål som redan anropar de nya
signaturerna.

## Aktuell evidens — 2026-11-28

Den tidigare uppgiften om 29 migrationer, 40 tester, Node 24 och avsaknad av
databas/E2E är historisk och ersatt av verkliga körningar. Den levererade
UX-basen har 577 tester i 73 filer, 118 rena migrationer, 38 SQL-sviter,
27 webbläsarscenarier samt 8 kommando- och 5 mediesamtidighetsscenarier med
godkänt resultat. Typkontroll, statiska behörighetskontroller och produktionsbuild
passerade. Produktionsbasen `13de537f444eab535ebd0f5b5f1a472938014e7b` har
grön main-CI och verifierade produktionsalias.

O:s integrerade slutkod passerade **646/646 tester i 91 filer**,
typkontroll efter slutbuild och de statiska grindarna. **30/30 distinkta
dokumenterade webbläsarscenarier** har godkända bevis, inklusive det sista
signeringsprovet utan diagnostiskt ingrepp. O:s tillägg och slutliga körningar finns i
[etapprapporten](../.agent-memory/ux-stage-o-2026-11-28.md) och runtimejournalen.
Den löpande [leveransjournalen i PR #20](https://github.com/heke99/fastighetsvard/pull/20)
är kanonisk för slutliga hostade CI-, merge- och produktionsbevis. Användaren
har uttryckligen skjutit upp Resend-DNS och extern e-postleverans; dessa får
varken påstås verifierade eller blockera den i övrigt auktoriserade O-releasen.
