# FaddeBo · K01–K128

**Aktuell status** finns i [slutgranskningen av K01–K132](k-final-result.md) för 569d60e. Nedan följer tidigare underlag.

[Register för alla 128 fynd](k-register.md) · [K128 med lokal genomgång F1–F5](k-128.md) · [PR 113](https://github.com/heke99/fastighetsvard/pull/113) · [CI för grenen](https://github.com/heke99/fastighetsvard/actions/runs/51067723788) · [CI på main](https://github.com/heke99/fastighetsvard/actions/runs/51071179375)

119 ursprungliga fynd i 23 paket och nio följdfynd har kodändringar eller korrigerade kontroller med lokala prov. De 17 tidigare ofullständiga punkterna finns beskrivna under PR 112. Kontaktimportens aktivering och prov av inloggade flöden är fortfarande öppna. Följdfyndet K128 rättar brödsmulorna för kontaktimport och utskick. Ansvarig för denna verifiering är Codex.

## Aktiveringskontroll för K01 och K100 den 22 december 2026

[Kontroll av bemanning och importbehörighet](k-128-proofs/activation-readiness.sql) för 116c318. Ingen av de två aktiveringsflaggorna fanns i Vercels projektvariabler. Oförändrad drift och inga nya rolltilldelningar. Inga väntande begäranden om återöppning eller kvarvarande kontaktgrupper efter proven. De 24 fynden utan egna driftprov är oförändrade.

- Kontaktimport. [Hela SQL-sviten](../supabase/tests/verify_contact_only_import.sql) passerade nu både i staging och i produktion inom var sin återställd transaktion. Detta ersätter tidigare avgränsning efter timeout. Enbart avtalsimport nekades. Enbart kontakträtt gav tre lyckade försök med samma tio poster och en grupp. Felaktig bekräftelse, delad adress och osäker koppling hanterades. Inga avtal, personroller, nya konton, inbjudningar eller utkorgsposter från importen. Två aktiva användare i produktion uppfyller databasens behörighetsvillkor genom full rätt. I staging är antalet noll. Ingen har den separata kontakträtten uttryckligen.
- Återöppning. [Hela SQL-sviten](../supabase/tests/verify_maintenance_staff_state.sql) passerade i staging och produktion med återställning, inklusive avvisad obemannad kö, separat behörighet per fastighet, omförsök och hantering av begäran. Noll mottagare i båda miljöerna enligt databasens egen funktion maintenance_follow_up_managers. Den tidigare kontrollen som jämförde rollens organisations-ID med användarens missade globala systemroller. Den här kontrollen använder samma urval som tjänsten.
- Uppdatering av bemanning. Efter den första kontrollen godkände beställaren ett separat förvaltaransvar för ett befintligt ägarkonto. Tillägget i produktion registrerades i revisionsloggen. Kontroll efteråt visade bibehållen ägarroll med full behörighet, en behörig förvaltare för bolaget och noll väntande begäranden. Staging har fortsatt noll mottagare. Vanligt rollbyte kan ersätta organisationsrollerna. Vid återgång ska endast den tillagda tilldelningen hanteras och befintliga begäranden säkras.
- Staging. Vercels variabeldefinitioner för Supabase-URL, publik nyckel och servernyckel delas mellan Preview och Production utan grenspecifik konfiguration. Inga nyckelvärden hämtades. Ingen separat Vercel-miljö för staging hittades. Använd inte den ordinarie förhandsversionen för skrivande stagingprov. Stagingdatabasen saknade aktiva appkonton vid kontrollen. Verifiera isolerad databas och lagring, stopp för utgående leveranser samt godkända testroller innan webbprov. Båda aktiveringsflaggorna förblir avstängda.
- Nästa steg enligt G4. Använd separata inloggade testroller på staginggrenen release-verification-20261127 med spärrade utskick. Prova kontaktfilen med och utan kontakträtt, kontrollera grupp och sidoeffekter. Prova avslutat ärende som boende, handläggare och förvaltare, inklusive avvisning, dubbelt klick och uppdaterad kö. Vid godkända prov aktiveras en funktion åt gången. FADDEBO_CONTACT_IMPORT_ENABLED styr kontaktimport och MAINTENANCE_FOLLOW_UP_ENABLED styr nya begäranden. Vid återgång stäng av respektive flagga och driftsätt igen. Bevara importgrupper och hantera redan inkomna begäranden.

## Senaste kontrollen av K122 den 22 december 2026

101 av 128 fynd har nu avgränsade databasprov i produktion. Två har publika gästprov, ett gäller CI och 24 saknar eget produktionsprov. Tidigare siffror nedan är historik. Inga ytterligare användarresor är verifierade från början till slut i produktion.

[Lokalt integrationsprov](k-128-proofs/sync-local.test.ts.txt) på 116c318 med isolerad Supabase och 255 migreringar körde syncCustomerRecord två gånger genom appens klient och PostgREST med en ny extern referens och exakt en mejlträff. Båda anropen gav review. En enda PENDING-post sparades och ingen extern kundkoppling skapades. Lokal körning kräver den angivna engångsmiljön, med provet som scripts/sync-local.test.ts i en separat kopia av koden. Testorganisationen togs bort och instansen stängdes utan säkerhetskopia.

[Databasprovet](k-128-proofs/sync.sql) kördes lokalt, i staging och i produktion med separata tillfälliga organisationer. Vid två anrop med samma underlag gav queue_sync_review samma kvittens, en granskningspost och inga kundkopplingar eller utkorgsposter. Alla tre transaktioner återställdes. Antal och kontrollsummor för kontrollerade data var oförändrade, inga nya portalmejl och inga väntande eller fallerade utkorgsposter. Detta testar lagringen av ett redan fattat granskningsbeslut. Produktionsversionens synkjobb och externa ekonomileverantör kördes aldrig.

Som gäst på www.faddebo.se ledde /admin/hyresgaster/import, /mina-sidor/fakturor och /entreprenor/kalender till inloggning med rätt next-värde. Båda domänerna körde fortfarande 116c318. Återstående 24 kräver följande inloggade kontroller.

- K25 och K60. Mappning, rättningsfil och återinläsning i importguiden.
- K16, K18, K37, K67–69, K92 och K128. Menyer, länkar och behörigheter för respektive roll.
- K73, K81, K103 och K119. Filter, återgång till order och fokus på dagens uppdrag.
- K85 ingår i tidigare delprov. K121 kräver ett fel vid hämtning av en vald fil och kontroll av ZIP-beskedet.
- K113–115. Urval, sidbyte och jämförelse mellan namnar.
- K19, K63, K64. Personregistrets layout och återgång till vald rad.
- K20, K38 och K77. Portalmeny, tangentbord och ankarlänkar.

## Föregående omprov utan inloggning den 22 december 2026

Fördelningen i registret är 100 fynd med SQL-delprov, två publika gästprov, en CI-kontroll och 25 fynd utan eget produktionsprov. Ingen ny inloggad användarresa har slutverifierats. Samtliga 37 från föregående omgång behöver ytterligare kontroll för att bekräfta hela flödet. De 12 nya delproven beskriver enbart följande delar.

- K24, K26, K28 och K61. [Lokal CSV-körning](k-128-proofs/parse.cjs) med samma kod som 116c318 gav två rader för [databasprovet](k-128-proofs/csv.sql). Lokalt lästes UTF-8 och Windows-1252 med svenska rubriker. Skadad UTF-8 avvisades. Två rättningsfiler med totalt 2 000 rader lästes tillbaka. Det första telefonnumret från återläsningen gav identiska indata. I databasen bevarades Åsa Öberg, +46, e-post, inledande nollor i kundnummer och källsystem. Förhandsgranskning tillät 2 000 rader och stoppade 0 och 2 001. Endast två kontakter skrevs inom transaktionen. Importguiden och filavkodningen kördes inte på produktionswebben. Kontaktimportens aktivering är oförändrad.
- K83–K86. [Fakturor](k-128-proofs/finance.sql) för två syntetiska boende kontrollerades med separata behörigheter. Betalda och öppna fakturor gav skilda resultat. Decemberurvalet hade inga träffar i januari, och kredit och original pekade rätt. Bakåtknapp, månadsväljare, PDF-knapp och returlänkar kräver webbprov. Filuppgifter räcker inte för att bekräfta K121.
- K07, K12, K15 och K33. [Simulering](k-128-proofs/mail.sql) med 20 enskilda mejlkvittenser och en portalkvittens. En direktleverans skilde mellan namnar. Kögränsen provades med 20 och sedan en i två simulerade tidsfönster. Inga verkliga mejl eller portalmeddelanden. Varken innehåll, 2 000 samtidiga leveranser med kontomejl eller leverantörens kapacitet verifierades i produktion.

Alla tre SQL-filer godkändes i den lokala engångsmiljön, i staging och i produktionsdatabasen med ROLLBACK. Efterkontrollen gav oförändrade antal och kontrollsummor samt noll nya portalmejl och noll väntande, pågående eller felaktiga utkorgsposter. Den lokala miljön stängdes utan säkerhetskopia. Båda domänerna visade 116c318. Ingen ny driftsättning.

Oberoende lokalt omprov på 116c318 gav 245 godkända prov i 29 filer och tre godkända Chromium-sviter för import, användargränssnitt och mejlsimulering. För att reproducera CSV-underlaget körs `NODE_PATH="$PWD/node_modules" node .agent-memory/k-128-proofs/parse.cjs` från projektroten med installerade beroenden. Utdata ska motsvara v_rows i csv.sql.

Återstående 25 utan särskilt produktionsprov består av K25 och K60 i importguiden, K122 i ekonomisynken och 22 fynd i rollernas webbgränssnitt. Ekonomisynken kräver en isolerad provkörning av synktjänsten. Importens konfliktkontroll är en annan kodväg och räknas inte som verifiering av K122.

## Tidigare komplettering efter PR 113

12 av de 49 fynden utan riktat driftprov har nu ett avgränsat databasprov i produktion. För alla 128 är fördelningen 88 med SQL-delprov, två med publika prov, ett med CI och 37 med kod utan eget driftprov. Inga nya inloggade webbflöden är slutverifierade. De tidigare siffrorna nedan avser publiceringstillfället.

Sex ytterligare prov klarade lokal körning på 255 migreringar med ROLLBACK och den lokala testmiljön stängdes utan säkerhetskopia. Produktionsprov med godkänt resultat i både staging och produktion anges i [registret](k-register.md). Filerna i [provkatalogen](k-128-proofs) är underlag för manuell omkörning med isolerade data och hela transaktioner. Inga nya appändringar. Inga utskick. Testkonton i återställda transaktioner kan inte användas för webbinloggning.

- K11 och K125–127. Två namngivna testkontakter ur ett urval, omförsök, ändrad adress, två olika fastighets- och byggnadspar samt paus och återupptagning efter ökning till fyra. Provkanalen i webbappen förblir avstängd. Formulär, kodning av fält och lastgräns ingår inte.
- K51 och K117. En historisk kvittens behåller den gamla adressen, ett pågående försök förfaller och en ny adress får nytt försöks-ID. Knappar och klientens tillstånd ingår inte.
- K71. Två utkast med samma version. Den andra skrivningen påverkar noll rader och kan göras om efter återläsning.
- K72 och K95. SQL-motsvarigheter till appens urval för nya arbetsorder samt avtalsstart och bokning. Varken appens filtreringskod eller visade räknare körs av SQL-provet.
- K75 och K89. Sparad sökning 8 000 till 6 800 och åter till 8 000, bevarad ort och hiss, kalender oktober till december med avgränsning per entreprenör. Inga kontroller av visade etiketter ingår i SQL.
- K99. Tilldelad besiktningsman, två typer, versionskonflikt, nytt försök och omspelning. Utkastet i webbläsaren kräver inloggat prov.

Efter de sex proven var kontrollsummorna och de kontrollerade antalen oförändrade. Inga nya portalmejl och inga väntande, pågående eller fallerade utkorgsposter. Båda domänerna visade fortfarande 116c318.

## Bevis vid publicering per fynd den 22 december 2026

För K01–K123 finns 75 SQL-delprov räknat i antal fynd, två gästprov, en CI-kontroll och 45 fynd med kod utan eget driftprov. Inräknat K124–K128 har 76 fynd stöd i produktionsdatabasen, två har publika prov (K74 och K76), ett gäller CI (K78) och 49 saknar eget produktionsprov. Totalt 50 utan eget produktionsprov när CI räknas med. Gästprovet för K74 slutar vid inloggningsformuläret. SQL-delprov kan avse en underliggande fråga, exempelvis när felet syns i en vy. Ett delprov bekräftar inte hela användarflödet. Inga inloggade flöden är slutverifierade i skarp webbmiljö.

Nio nya SQL-sviter passerade lokalt, i fjärrstaging och i produktion. Tillfälliga avbrott i den automatiska godkännandegranskningen följdes av godkända omprov. Varje svit kördes separat med syntetiska roller och egen organisation inom en återställd transaktion. Inga testkonton lämnades kvar av SQL-proven. Den lokala engångsmiljön för UI-proven stängdes utan säkerhetskopia. Inga migreringar ändrades mellan b373c42 och 116c318. De tidigare databasproven gäller samma schema.

- K22 och K44. Delat mejl eller externt ID på rad 1 och 51. Kontaktimporten hittade konflikterna. Avtalsimportens SQL-del fick två förberäknade radfel och skapade 49 avtal.
- K47. Återupptagning av jobb 11 lämnade tio pausade jobb.
- K48 och K49. Simulerad kvittens A följdes av B och omförsök B. Endast den senaste länken var giltig.
- K90 och K91. 51 synliga personer med lika namn och en skyddad. Rätt person på sida två. Byte till namne avvisades.
- K31 och K50. Kanalval vid inaktivt konto, overifierat konto och ändrad adress. Enbart förhandsgranskning.
- K17, K98 och K116. Pågående omflyttning med två avtal, slutdag utifrån uppsägningstid samt omförsök och versionskonflikt vid inflyttning.
- K70 och K118. 52 pågående och fem avslutade ansökningar, 57 unika referenser. Stabil detaljvisning på sida två.
- K111. Utgånget, accepterat och automatiskt återkallat erbjudande gav skilda statusvärden.
- K58, K59 och K88. Räknare, läsmarkeringar och avgränsning per mottagare. Tomtexter testades lokalt.
- K110 har dessutom ett tidigare godkänt produktionsprov i verify_operational_property_scope.sql för ändrad hyra, startdag, deposition och uppsägningstid. Hänvisningen till provet saknades i föregående register.

## Aktivering och kvarstående prov

Fjärrstaging och produktion saknar ett tillgängligt isolerat inloggningskonto för webbproven. Ingen kundidentitet användes. K01 hålls avstängd i väntan på det inloggade provet. K100 kräver aktiv förvaltare med bolagsansvar. Vid senaste kontrollen saknades sådan mottagare. Inga roller tilldelades. Utskick och leveranshändelser provas endast genom simulering enligt beslut. Ingen kontogemensam Resend-webhook, inga verkliga testutskick och ingen aktivering av provkanalen i drift.

## Leverans

G7 är omplanerad till cirka en timme, 24 timmar och sju dagar efter publicering av 116c318. Utfallen är ännu inte kända.

PR 113 och main har samma filträd c980014c970926414044db934ed6b1ab17eb7551. Alla fyra jobb godkändes i båda körningarna. I PR-loggen passerade 10 Node-prov, 1 854 Vitest-prov och de åtta miljöberoende proven i två grupper om fyra i e2e. Databasjobbet körde 109 SQL-sviter. Förhandsversionen och produktionsbygget gav HTTP 200 med FaddeBo på startsidan. Leveranskontrollen på main 116c318f003b645415fe0559a37a32064a8ab199 bekräftade 255 av 255 migreringar.

Efter två avbrutna godkännandegranskningar kontrollerades version, domäner och startsida på nytt före publicering. Kl. 14.00 UTC visade faddebo.se och www.faddebo.se samma SHA och READY för dpl_4A1fzbFypfpCjWaBHzNmYhrvQj6U. Båda adresserna gav HTTP 200 efter omdirigering till www. 12 sidor och åtta bildvarianter godkändes. Chromium kontrollerade ändring och återställning av filter i sex bredder, decimalgränsen för hyra och returvägen till inloggningsformuläret. K128 är driftsatt och lokalt omprovat. Inloggad produktionsverifiering återstår.

Efter publicering var antal och kontrollsummor för tidigare kontrollerade tabeller oförändrade. Inga nya portalmejl och inga väntande, pågående eller felaktiga utkorgsposter. Första logguttaget var tomt. Återgång för detta släpp görs genom att återpublicera b373c42 på dpl_677DnUhBZBGWdhNuXuBgNdx7tXEb och verifiera domäner, länkar och de publika proven igen. Inga databasingrepp behövs. Återgång har inte genomförts i produktion.

---

## Historik för PR 112

[Status per fynd](k-register.md) · [PR 112](https://github.com/heke99/fastighetsvard/pull/112) · [CI för grenen](https://github.com/heke99/fastighetsvard/actions/runs/51041723939) · [CI på main](https://github.com/heke99/fastighetsvard/actions/runs/51047073384)

119 ursprungliga fynd och åtta följdfynd. Det senaste uppdraget avsåg 17 delvis genomförda fynd och verifiering av de första 123. De fyra nya K124–K127 gäller bortval, ändrad testadress, filter som sammanfaller och en växande mottagarlista som hindrade paus. De ingår i denna leverans. Tidigare leveransanteckningar är historiska.

## Så läses registret

Status för de första 123 är 56 med riktade SQL-delprov i produktion, två med publika webbläsarprov (K74 och K76), en kontroll av testkörningen i CI (K78) och 64 med driftsatt kod där särskilt produktionsprov saknas. K124 har ett avgränsat produktionsprov. K125–K127 är provade utanför den skarpa webbkanalen. Ett SQL-delprov kan visa att lagringen fungerar utan att bekräfta formulär, navigation och rollens hela arbetsflöde. Inga av dessa delprov räknas automatiskt som fullständig produktionsverifiering.

Bekräftade verksamhetsutfall i produktion omfattar bland annat att felaktig fastighetskoppling stoppades, nya kundträffar krävde ny granskning, ett avtal med start om 90 dagar saknade signering och aktivering, återpublicering flyttade fram rätt köande exakt en gång och att olika svar på en återkallad ansökan gav olika bokningsutfall. Inget skarpt mejl skickades. Kontaktimportens produktionsflagga aktiverades inte i avsaknad av hela den inloggade provkedjan.

## De 17 fynden

- K01 och K03. [Kontaktimport med separat behörighet](k-open.md) och [objektnummer per fastighet](k-03.md). K01 har separat aktivering. Välj propertyId när numret förekommer på flera fastigheter.
- K08, K36 och K57. [Personalutskick](k-staff-delivery.md) skiljer viktig drift från vanliga portalmeddelanden. Kontrollen avser också avsändarens fortsatta rättighet, exakt bostad och avtal. Inga nya rättigheter har tilldelats automatiskt.
- K06, K07, K09, K10, K11, K12, K15, K33, K35 och K52. [Simulering](k-124.md) med separata kanaler, provurval, importgrupp, sidval, omförsök och kontroll av bortval. Den omfattar 2 000 testleveranser i lokal miljö och staging. Den mäter inte Resends kapacitet. Provkanalen ska vara avstängd på Vercel i produktion.
- K13 och K34. [Leveranshistorik](k-open.md) för portalmejl och prov med simulerade leverantörshändelser. Domänen är verifierad hos Resend. Beställaren har valt enbart simulering. Ingen kontogemensam webhook konfigurerades. Verklig leverans och mottagande i inkorg har inte verifierats.

## Provgränser

Inloggade prov med verklig Supabase Auth och Chromium genomfördes lokalt och i GitHub CI, inklusive två kontaktimporter och leveranshistorik. Fjärrstaging och produktionsdatabas använder syntetiska roller i återställda SQL-transaktioner. Inga lösenord eller användarsessioner skapades genom databasproven. Inloggning i fjärrmiljö med testkonto saknas. Supabase-anslutningen tillhandahåller inte administration av Auth-konton. Självregistrering med bekräftelsemejl användes inte. K100 kräver fortfarande en aktiv förvaltare. Inga skarpa direkt- eller massmejl har aktiverats eller skickats.

I staging passerade 29 fullständiga SQL-sviter och ett fristående prov av kontaktimport. Hela verify_contact_only_import.sql passerade lokalt och i CI. Två försök i staging fick utgången bekräftelse. Där kördes i stället tre identiska importer i en transaktion med endast kontakträtt, utan att ta bort en behörighet under provet. Tio kontakter, en importgrupp och inga tillkommande avtal, roller, konton, inbjudningar eller utkorgsposter.

## Publicering och produktionsbevis

Den 22 december 2026 kl. 12.03 UTC var b373c42d47edaf21fd86836738a1173ba5e023ba på main och Vercel dpl_677DnUhBZBGWdhNuXuBgNdx7tXEb READY för både faddebo.se och www.faddebo.se. Samma filträd som 7ee9f27. Alla fyra jobb godkända för båda varianterna. Tio Node-prov och 1 853 Vitest-prov passerade. Åtta miljöberoende prov som hoppades över i verify passerade i två grupper om fyra i e2e. 100 SQL-sviter i CI. Inga tester togs bort. De fem nya migreringarnas lagrade SQL jämfördes med Git med SHA-256 före villkorad synkning av versionsnumren i staging och produktion. verify-release-candidate godkände 255 av 255 utan luckor.

Båda domänerna gav HTTP 200 efter omdirigering till www. 12 sidor och åtta bildvarianter passerade scripts/e2e-smoke.mjs. Chromium mot produktion kontrollerade ändra och återställa sökningen vid 320, 375, 768, 1024, 1280 och 1440 px. Gästens granskning krävde att filtret tillämpades först. 6800.123 stoppades och 6800.12 tilläts. Returvägen för Vadstena, hiss och hyrestak 6800 fanns i både inloggningsadressen och formuläret. Ingen inloggning genomfördes där.

30 avgränsade kontroller med syntetiska data i produktionsdatabasen genomfördes i transaktioner med rollback. Först 20 sviter på den föregående versionen under förkontrollen. Efter schema- och appbytet provades de ändrade funktionerna med sju fullständiga sviter samt tre mindre prov. Alla 20 tidigare sviter passerade också i omprov på slutversionen. Bekräftelsen för contractual_occupancy löpte först ut. En ny körning passerade. Därmed har 27 kompletta SQL-sviter och tre avgränsade kontroller passerat på slutversionen. Följande namn anger filer under supabase/tests med prefixet verify_ och filändelsen .sql.

- Förkontroll. k_tenancy, k_customer_match, k_inspections, k66_offer_handoff, withdrawal_viewing_choices, viewing_schedule_changes, viewing_waitlist_reopen, maintenance_staff_state, report_workspace, admin_overdue_invoices, maintenance_search_and_paging, portal_document_paging, viewing_and_move_workflow, upcoming_rental_date, contractual_occupancy, reletting_confirmed_end, operational_property_scope, admin_current_unit_contracts, application_offer_lifecycle och tenant_import_identity.
- Efter bytet. k_property_match, k_registration, k_contract_group, reviewed_import_decisions, k_import_replay, delivery_history och staff_communications.
- Mindre prov efter bytet. Kontaktimport med enbart kontakträtt gav samma tio personer och samma grupp över tre försök utan sidoeffekter. mail_trial kördes fram till den stora lastdelen, inklusive bortval, skydd och ändrad adressdelning efter köanspråk. import_controls kördes genom paus, återupptagning, avslut och separat källradering på syntetiskt jobb. Ingen generell rensning kördes i produktion.

Kontrollen efteråt gav oförändrade antal i 18 tabeller och lagringsytor, samma kontrollsummor för kunder, avtal, annonser, ansökningar, erbjudanden och fakturor samt inga nya portalmejl. Inga köposter väntade, behandlades eller hade fel. Vercels första logguttag visade en informationspost och inga fel. Efter omproven visade logguttaget sex informationsposter och inga fel. Stickprov visar inte hur alla roller upplever webbplatsen.

G7 följer nu det senaste släppet efter en timme, 24 timmar och sju dagar. Återgångspunkt för webbappen är b0d0bec på dpl_6pEofdGEiCV6Ek7rfh3ZUi2kiDEi. Stoppa berörd import, objektregistrering och utskick före återgång. Kontrollera om samma nummer redan finns på flera fastigheter och granska gamla jobb innan de återupptas. Använd inte ett äldre globalt unikt index om nya dubletter mellan fastigheter finns. Behåll schema, kundposter och leveranskvittenser. Ingen rullning bakåt i drift har provats.

---
## Historik före PR 112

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

## Senaste kontroll av de 24 inloggade proven

[Båda funktionerna är aktiverade i produktion. Se resultat och återgång](k-production-24.md) samt [provlogg](k-128-proofs/production-browser.log). Den tidigare G7-schemaläggningen är avbruten.
