# FaddeBo · Leveransjournal 22 december 2026

[Registret](k-register.md) omfattar 119 ursprungliga fynd i 23 paket och fyra följdfynd. 102 ursprungliga och fyra nya har en riktad lokal rättning med prov. 17 ursprungliga är delvis genomförda. En version på domänerna bevisar inte alla verksamhetsutfall. Ingen komplett inloggad produktionsresa har körts. Spårens tidigare journaler beskriver läget vid delproven. Denna journal anger aktuellt släppläge.

## Kod och kontroller

- [#108](https://github.com/heke99/fastighetsvard/pull/108) huvudversion 36f3f9d och [#109](https://github.com/heke99/fastighetsvard/pull/109) 4f83eaa passerade alla fyra jobb på main. Den senare omfattar fakturor, rapporter och K121. K82 kompletterades i #110.
- [#110](https://github.com/heke99/fastighetsvard/pull/110) gav f8a9ceffecbf4bf4448f666183aecedbd5641e4b med identiskt filträd som 3ef95de. [Huvudkörning](https://github.com/heke99/fastighetsvard/actions/runs/51029365783) och scripts/verify-release-candidate.mjs godkände verify, database, security och e2e samt 250 av 250 migreringar. Vercel dpl_GTKhMG28pw1K5nXL6kuDaChMKNaS verifierades på båda domänerna kl. 10.23 UTC.
- [#111](https://github.com/heke99/fastighetsvard/pull/111) gav b0d0bec335c483d84a19fafca8aaba7d4e5384e0 med identiskt filträd som 0bdd5ab. [PR-körning](https://github.com/heke99/fastighetsvard/actions/runs/51031034585) godkänd. Se [direktlänkar](k-77.md) och [återimport](k-123.md). Ingen ny migrering.

## Lokalt och staging

Node 22.16.0 och npm 10.9.2. På den integrerade versionen före #111 passerade 1 832 Vitest-prov, tio Node-prov och 97 SQL-sviter på en tom lokal databas. Åtta miljöberoende prov kördes separat enligt [QA-journalen](k-qa.md). De inloggade lokala proven omfattade 13 standardroller, import, bilduppladdning, ansökan, godkännande, signering med simulerad leverans och avflyttning. Tre bildomgångar och 2 000 simulerade leveranser genomfördes. #111 tillför ett SQL-prov. K77 provades dessutom med en och fyra roller. 18 av 18 direktöppningar fungerade i en lokal utvecklingskopia efter rättning.

release-verification-20261127 uppgraderades på plats från 221 till 250 migreringar. Samtliga 29 nytillkomna SQL-texter stämdes av mot Git med SHA-256 i staging och produktion före villkorad synkning av versionsnumren. Namn och versioner kontrollerades därefter för hela kedjan. Inget tidigare schema återställdes. 14 SQL-sviter med syntetiska data och rollback i staging omfattade rapporter, kontaktimport, kundmatchning, registrering, importkontroller, besiktningar, visningsval, överlämning, mejlsimulering, avtalsgrupper, omprövning, erbjudanden, personalmeddelanden och återimport. Detta är databasprov. Fullständig webbinloggning i fjärrstaging återstår.

## Driftvillkor och återgång

- [K65](k-65.md) gäller tilldelade besiktningar. [K66](k-66.md) överlåter erbjudanden till uthyrare. [K105](k-105.md) ger sökanden val om visningen. [K100](k-100.md) ligger hos förvaltare. Ingen aktiv bolagsövergripande förvaltare identifierades. Aktivera inte nya begäranden förrän mottagaren finns och rollen har provats.
- [K112](k-112.md) kräver bekräftad avisering före neutralt besked. Ingen verklig Resend-leverans, inkorg eller webhookkedja har verifierats. Direkt- och gruppmejl är simulerade. Automatiska driftmejl och provutskick är skilda flöden. Inga nya utskick aktiverades.
- Delvis genomförda är K01 och K03 samt K06–K13, K15, K33–K36, K52 och K57. Kontaktimport och avtalsgrupper har inte aktiverats i produktion. Objektnummer är fortfarande unika inom bolaget. Verkligt urval, samtycke, leverans, kapacitet och kvittenser återstår för mejl. Se [import](k-import.md), [databas](k-db.md) och [mejl](k-email.md).
- Vid fel i #111 kan f8a9cef återställas på Vercel med samma schema. Det återinför bristerna i K77 och K123. Vid importproblem använd FADDEBO_CONTRACT_IMPORT_PAUSED. Pausa berörd kö, stäm av kvittenser, skicka aldrig om okända utfall och behåll befintliga jobb och kundposter. Före #110 låg 3b5f2ae på dpl_EypT962wVsj6WXQPv6F3KJXYQH8Y. Äldre anrop för erbjudanden, kompletteringar och återkallelser kan nekas efter migreringarna. Kontrollera kompatibiliteten och gör rättning framåt vid databasfel. Ingen skarp återställning provades.

## Produktion efter #111

[CI på main](https://github.com/heke99/fastighetsvard/actions/runs/51033617915) godkändes för b0d0bec335c483d84a19fafca8aaba7d4e5384e0. verify-release-candidate godkände samtliga fyra jobb och 250 migreringar med noll väntande. Vercel dpl_6pEofdGEiCV6Ek7rfh3ZUi2kiDEi var READY på faddebo.se och www.faddebo.se kl. 10.38 UTC. Båda adresserna gav HTTP 200 efter omdirigering till www. scripts/e2e-smoke.mjs passerade på både #110 och #111 med 12 publika sidor och åtta bildvarianter.

Chromium mot den publicerade webbplatsen med enbart GET kontrollerade gästens sökformulär i 320, 375, 768, 1024, 1280 och 1440 px. Inget horisontellt överflöde, ändrade och återställda filter visade rätt åtgärd. Hyrestak 6800.123 stoppades av fältet, 6800.12 godkändes. 6800, Vadstena och hiss fanns kvar i inloggningens returadress och formulär. Delbevis för K74 och K76. Ingen inloggning med befintliga konton, sparad sökning efter inloggning eller autentiserad produktionsåtgärd provades. Noll fullständigt produktionsverifierade K-flöden av 123 enligt hela kontrollistan. Kod levererad är inte lika med aktiverad funktion.

Vid avstämningen efter båda släppen var kontrollsummorna för Person, Contract, Listing, Application, Offer och Invoice oförändrade mot före migreringarna. Antalet lagrade filer var oförändrat. Inga importjobb, inga väntande, pågående eller felande utkorgsposter, inga nya portalmejl under släppet. Vercels loggfråga gav inga grupper för de kontrollerade versionerna. Det bevisar inte felfri drift. GitHub varnar om utfasad Node 20 i externa Actions. Projektet testas med Node 22.16.0.

G7 är schemalagd för skrivskyddad uppföljning efter en timme, ett dygn och sju dagar. Resultat återstår. Ansvarig för kod, prov och släpp i registret är huvudagenten tillsammans med respektive specialist. Verksamhetsbeslut och godkända mottagare följer beställarens besked. Ingen verklig massleverans ingick.
