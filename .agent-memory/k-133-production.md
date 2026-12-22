# FaddeBo · Produktionskontroll av K01–K133

**Delvis verifierat.** Bland K01–K132 har 68 riktade inloggade webbprov, 12 avgränsade inloggade webbprov, ett publikt webbprov, 50 databasdelprov och ett CI-underlag. Fynden räknas en gång vardera efter starkaste underlag. Underlaget visar vilka funktioner som faktiskt prövats. Det ger ingen garanti för oprövade roller eller externa system.

[Underlag före det bestående testbolaget](k-132-production.md) · [Produktionslogg](k-128-proofs/retained-web.txt) · [Godkända lokala webbprov](k-128-proofs/retained-local.txt) · [Grundorsak och återgång för K133](k133.md)

## Produktionsprov den 22 december 2026

Webbproven på www.faddebo.se kördes på 569d60e. Samtliga tre prioriterade flöden K01, K74 och K100 gick igenom. Totalt 16 fynd fick starkare riktade webbprov. Även K13 fick ett delprov. För K54 inväntade omprovet sidbytet innan sökningen. För K108 och K109 uppstod två tidsgränser. Nya sessioner i båda rollerna verifierade därefter historiken före och efter omladdning. Två frågor, två kopplade svar, noll inaktuella svar i databasen.

I det godkända isolerade testbolaget finns bestående revisionshistorik och fyra syntetiska avtal med noll hyra. Två av dem räknades som pågående boenden. Inga nya fakturor, ingen publik annons, inget externt meddelande och inga kundinloggningar. Tre sedan tidigare simulerade betalda fakturor för exporttestet. Tre av tre syntetiska konton spärrade, noll sessioner, noll aktiva användarprofiler och noll rollkopplingar. Testgrenen återställd till samma filträd som 569d60e.

Ett separat transaktionsprov i produktion gick från förhandsgranskning och sparande till upprepad körning, bekräftad uppsägning och ny uthyrning. Tre avtal och tre avtalsparter inom transaktionen. K03, K41, K42, K45 och K46 passerade. Oförändrat antal fakturor och köposter. Transaktionen återställdes och endast de fyra nollhyresavtalen kvarstod.

## Begränsningar

Automatisk granskning avslog en produktionsriktad Vercel-körning från testgrenen för de nya avtalsproven på grund av risken att ersätta main. Testerna kördes därför lokalt. Det första lokala provet räknade även rader i importhistoriken. Efter avgränsning till resultattabellen passerade omprovet i ett nytt lokalt testbolag. För K51 prövades validering, för K53 CSV-delen, för K09, K31 och K36 förhandsgranskning och för K116 val av datum utan godkänd omflyttning. K20 och K38 omfattade nuvarande boende. Dessa lokala resultat räknas inte som produktionsprov.

Produktionsmiljön spärrar provutskick i trialAccess. Endast simulering är godkänd. Ingen kontogemensam webhook, extern fakturering eller verklig leverans har använts. K13 bekräftar två korrekt överhoppade aviseringar. En lyckad extern leverans är fortfarande oprövad.

## Leverans av K133

[PR 115](https://github.com/heke99/fastighetsvard/pull/115) · [CI för grenen](https://github.com/heke99/fastighetsvard/actions/runs/51160205161) · [CI på main](https://github.com/heke99/fastighetsvard/actions/runs/51163638025) · [Versionskontroll](k-128-proofs/retained-g5.json) · [Publika efterkontroller](k-128-proofs/retained-release.txt)

1 858 lokala tester godkända i 196 filer. Alla fyra jobb godkända på grenen och på main. GitHub rapporterade en varning om äldre Node 20-åtgärder som kördes på Node 24. K133 var enda kodändringen sedan webbproven. Ingen ändring i själva webbappen.

Regressionstestet för K133 misslyckades före rättningen och passerade efteråt lokalt, i staging och i produktion. Ett felaktigt prefix i den lagrade kopian av migreringstexten i staging korrigerades och jämfördes mot källfilen före produktionskörningen. Både staging och produktion hade därefter identisk text för den nya migreringen. 256 av 256 migreringar stämde på version och namn i produktion. Fyra interna kvittenser från testbolaget avslutade, noll försök, noll leverantörs-ID och noll leveransbara kvittenser. Noll öppna köposter, noll permanent misslyckade jobb och noll pågående importer.

Båda domänerna pekade vid efterkontrollen på dpl_5z92S5MubL4xGtJ171XRL6XHPvLg från 771b5d093dfa4c29ce085298dfd093d6f0f925d7. Publika sidor och bilder, sex skärmbredder samt tolv omdirigeringar till inloggning godkända. Vercels kontroll visade inga körfel under senaste dygnet. Föregående webbversion var dpl_HJjxbACFgADEFKkNAcL1efpQEAhA. Återgång av webbversion återställer inte databasen. Se K133 för separat återgång.

## Uppföljning utan inloggning den 22 december 2026

[Publika kontroller](k-128-proofs/guest-main-133.txt) · [Aggregerade databaskontroller](k-128-proofs/aggregate-133.json)

Båda domänerna kvar på main 771b5d0. Tolv publika sidor och åtta bilder fungerade. Tolv skyddade adresser behöll returvägen till inloggning. Tre söksidor i två bredder behöll filtren genom länkarna mellan kontosidorna. Ingen inloggning genomfördes. Vercel rapporterade inga körfel senaste dygnet.

Två återställda transaktioner i det isolerade testbolaget prövade import och kontaktuppgifter i produktionsdatabasen. Testkontona förblev spärrade i Auth. Den syntetiska administratörens roll och profil användes enbart inom transaktionen. Inga nya kvarvarande objekt, personer, inbjudningar eller avtal från proven. Efterkontroll visade tre spärrade konton, noll sessioner och noll aktiva profiler. Inga nya fakturor eller utskick.

För avtalsimport gör applikationen dubblettkontrollen före databasens delkörningar. Ett lokalt försök med råa rader utan förbehandling gav ett annat resultat. Produktionsprovet använde de 51 rader som applikationens riktiga CSV-tolk och prepareTenantImportRows skapade lokalt. Samtliga 24 lokala CSV-tester godkändes inklusive fixturen. Detta prövar inte ett manuellt anrop som hoppar över förbehandlingen. Vid kundmatchningen stoppade första objektets tre visningar registreringen före identitetskontrollen. Omprovet använde ett ledigt testobjekt.

Dessa kontroller kompletterar tidigare underlag. Fördelningen mellan webbprov, databasdelprov och CI är oförändrad.

## Simulerad kö och inbjudningshistorik utan inloggning

[Aggregerade resultat](k-128-proofs/no-login-trials.json) från återställda transaktioner i testbolaget på 771b5d0. Inga anrop till Resend. Inga inloggningar, nya permanenta testposter eller ändringar av webbversionen.

- K06, K10–K12, K15, K35, K124, K125 och K127. Kontaktimport skapade 24 syntetiska mottagare utan portalkonto. Återspelning gav samma grupp. Direkturvalet gav rätt person trots lika namn. Ändrad adress stoppade ett gammalt urval. Kön innehöll 23 valda personer. Under paus gick ingen att hämta. Efter återupptagning hämtades först 20 och sedan tre. Ett sent bortval respekterades. Tre tillfälliga fel följdes av tre återförsök. Föråldrade och dubbla kvittenser gav inga extra resultat. Totalt 22 simulerade leveranser och ett bortval. Testet flyttade tidsgränser på egna simulerade rader. Faktisk genomströmning har inte mätts.
- K08, K09, K30, K31, K36 och K126. Databasen nekade testprofilen utan behörighet. Två aktuella boenden med olika fastighets- och byggnadspar stämde mellan personlista och mottagarurval. I en separat grupp om fem ändrades fyra mottagare efter att kön hämtats. Skyddad identitet, delad adress, bortval och ändrad adress ledde till fyra separata undantag utan leverantörs-ID. En oförändrad mottagare fick simulerad kvittens.
- K07, K09, K11, K31, K33 och K126. Fjorton lokala tester godkändes. Ett använde det syntetiska produktionsurvalet med ordinarie filter och meddelandelogik. Ett ändrat meddelande krävde ny granskning. För 23 valda kontakter utan konto planerades 23 mejlkopior och inga portalkopior. Spärren för provutskick i produktion kvarstår.
- K48 och K49. Inbjudning A följdes av upprepad begäran och bekräftelse för B. A återkallades först när B bekräftades. Två kvittenser, en gällande länk och en återkallad länk inom transaktionen. Efter återställning noll länkar, kvittenser, provköer och nya testkontakter.

Proven stärker databasunderlaget. Inloggade webbflöden och extern leverans är fortsatt avgränsade.

## Samtliga fynd

| ID | Prioritet | Fynd | Produktionsbevis | Avgränsning |
|---|---|---|---|---|
| K01 | Släppkrav | Kontaktimport utan avtal | [Riktat webbprov](k-128-proofs/retained-web.txt) | Tio kontakter. Upprepad fil gav ett jobb, tio externa referenser och inga roller eller avtal. |
| K02 | Släppkrav | Saknat objekt | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K03 | Släppkrav | Samma objektnummer på två fastigheter | [Webbdelprov](k-128-proofs/extended-web.txt) | Produktionsdatabas med återställning och lokalt webbprov. Sammanhängande webbprov i produktion återstår. |
| K04 | Släppkrav | Flera parter på ett avtal | [Webbdelprov](k-128-proofs/extended-web.txt) | Databasprov. Två parter med skilda roller på ett avtal. Inloggat helhetsprov återstår. |
| K05 | Släppkrav | Olika definitioner av boende | [SQL-delprov](k-128-proofs/final-sql.txt) | Databasprov. En pågående huvudhyresgäst och en medhyresgäst för samma person. Ett framtida och ett utgånget avtal räknades bort. Kundregistret visade aktivt boende. Inloggat helhetsprov återstår. |
| K06 | Släppkrav | Kontakt utan konto | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K07 | Släppkrav | Massmejl med eget innehåll | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K08 | Släppkrav | Behörigheter för utskick | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K09 | Släppkrav | Fastighetsfilter | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K10 | Viktig | Urval från en import | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K11 | Viktig | Markera flera kunder | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K12 | Viktig | E-postknapp på personkortet | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K13 | Släppkrav | Leveranshistorik | [Webbdelprov](k-128-proofs/retained-web.txt) | Historik i webbgränssnittet och två överhoppade aviseringar utan leverantörs-ID. Positiv leverans återstår. |
| K14 | Släppkrav | Inställningar för kanaler | [Riktat webbprov](k-128-proofs/retained-web.txt) | Frivilliga aviseringar aktiverades och stängdes av med återläsning. Ingen extern leverans. |
| K15 | Släppkrav | Kapacitet för mejl | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K16 | Förbättring | Svårtolkad kompakt meny | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K17 | Viktig | Hitta omflyttningar | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K18 | Förbättring | Tekniska val i huvudmenyn | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K19 | Viktig | Överlastat personregister | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K20 | Viktig | Portalens navigation | [Webbdelprov](k-128-proofs/final-web.txt) | Sökande på aktuell version. Boendestatusar senast på 116c318. |
| K21 | Släppkrav | Fel person via delad e-post | [Webbdelprov](k-128-proofs/extended-web.txt) | Databasprov. Kontaktimport stoppade delad adress på rad 1 och 51. Inloggat helhetsprov återstår. |
| K22 | Släppkrav | Två personer blir en | [Webbdelprov](k-128-proofs/extended-web.txt) | Databasprov. Varken förhandsgranskning eller sparförsök skapade personer vid konflikt. Inloggat helhetsprov återstår. |
| K23 | Släppkrav | Ändrad matchning efter granskning | [SQL-delprov](k-128-proofs/final-sql.txt) | Databasprov. Ändrad identitet efter granskning stoppade berörd rad. Övrig rad sparades. Inloggat helhetsprov återstår. |
| K24 | Viktig | Oanvända CSV-kolumner | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K25 | Viktig | Mappning försvinner | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K26 | Släppkrav | Skadade svenska tecken | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K27 | Viktig | Kontaktuppgift saknas efter import | [SQL-delprov](k-128-proofs/final-sql.txt) | Databasprov. Ingen automatisk e-poständring på befintlig huvudhyresgäst. Inloggat helhetsprov återstår. |
| K28 | Viktig | Ogiltig körning kan startas | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K29 | Viktig | Otydligt importavbrott | [Riktat webbprov](k-128-proofs/retained-web.txt) | Avbröt bekräftelserutan, stoppade sedan jobbet och rensade källan. Inga aktiva jobb kvar. |
| K30 | Släppkrav | Personlista och utskick räknar olika | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K31 | Släppkrav | Överskattad räckvidd | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K32 | Viktig | Historiska mottagarsiffror ändras | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K33 | Släppkrav | Portalavisering ersätter direktmejl | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K34 | Släppkrav | Resend-ID och leveranshändelser | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K35 | Släppkrav | Långsam kö och oklara leveransförsök | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K36 | Släppkrav | Driftutskick och skyddade mottagare | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K37 | Förbättring | Många sidoflikar | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K38 | Viktig | Portalmenyn på mobil | [Webbdelprov](k-128-proofs/final-web.txt) | Sökande på aktuell version. Boendestatusar senast på 116c318. |
| K39 | Släppkrav | Import blockerar lämnat erbjudande | [SQL-delprov](k-128-proofs/final-sql.txt) | Databasprov. Ett aktivt erbjudande bevarades och blockerade registreringen. Inloggat helhetsprov återstår. |
| K40 | Släppkrav | Annons och ansökan efter import | [SQL-delprov](k-128-proofs/final-sql.txt) | Databasprov. Två ansökningar och två annonsutkast låg kvar. Bara det lediga kontrollobjektet fick avtal. Inloggat helhetsprov återstår. |
| K41 | Släppkrav | Olika avtalsvillkor | [Webbdelprov](k-128-proofs/extended-web.txt) | Produktionsdatabas med återställning och lokalt webbprov. Sammanhängande webbprov i produktion återstår. |
| K42 | Släppkrav | Avtalsnummer fastnar | [SQL-delprov](k-128-proofs/final-sql.txt) | Produktionsdatabas med återställning och lokalt webbprov. Sammanhängande webbprov i produktion återstår. |
| K43 | Släppkrav | Återimport efter rättning | [SQL-delprov](k-128-proofs/final-sql.txt) | Databasprov. Omprövning och upprepning gav samma kvitto och bevarade redan lyckad rad. Inloggat helhetsprov återstår. |
| K44 | Släppkrav | Dubbelt externt kund-ID | [Webbdelprov](k-128-proofs/extended-web.txt) | Databasprov. Rad 1 och 51 stoppades i kontaktimport och förbehandlad avtalsimport. Inloggat helhetsprov återstår. |
| K45 | Släppkrav | Bekräftat slutdatum ignoreras | [SQL-delprov](k-128-proofs/final-sql.txt) | Produktionsdatabas med återställning och lokalt webbprov. Sammanhängande webbprov i produktion återstår. |
| K46 | Viktig | Framtida start ser signerad ut | [SQL-delprov](k-128-proofs/final-sql.txt) | Produktionsdatabas med återställning och lokalt webbprov. Sammanhängande webbprov i produktion återstår. |
| K47 | Viktig | Äldre importjobb försvinner | [Riktat webbprov](k-128-proofs/retained-web.txt) | Elva pausade jobb. Återupptog jobb på sida två och läste om slutresultatet. Samtliga elva källor rensades. |
| K48 | Viktig | Fel kvittens vid nytt försök | [SQL-delprov](k-128-proofs/final-sql.txt) | Se respektive delprov. Inloggat webbprov med sparad historik återstår. |
| K49 | Viktig | Inaktuell inbjudningsstatus | [Webbdelprov](k-128-proofs/extended-web.txt) | Historik i webbprov. Gällande och återkallad länk i återställd databastransaktion. Ingen extern leverans. |
| K50 | Viktig | Motsägande kontostatus | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K51 | Viktig | Gammal bekräftelse vid mejlbyte | [SQL-delprov](k-128-proofs/final-sql.txt) | Se respektive delprov. Inloggat webbprov med sparad historik återstår. |
| K52 | Släppkrav | Villkor ändras i kön | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K53 | Släppkrav | Kund-API och CSV ger olika identitet | [SQL-delprov](k-128-proofs/final-sql.txt) | Databasprov. Samma osäkra identitet krävde granskning både i upsert_external_customer och förhandsgranskning. Inloggat helhetsprov återstår. |
| K54 | Släppkrav | Skyddade personer ger falskt tomt resultat | [Riktat webbprov](k-128-proofs/retained-web.txt) | Skyddad post visades efter slutförd navigering. Revisionsloggen bekräftade åtkomst. |
| K55 | Viktig | Medhyresgästens e-post | [SQL-delprov](k-128-proofs/final-sql.txt) | Databasprov. Medhyresgästens e-post kunde bekräftas utan extra roll, konto eller inbjudan. Inloggat helhetsprov återstår. |
| K56 | Viktig | Återkallad inbjudan blockerar adress | [SQL-delprov](k-128-proofs/final-sql.txt) | Databasprov. Återkallad länk hindrade inte bekräftad ny adress. Befintliga länkar förblev inaktiva. Inloggat helhetsprov återstår. |
| K57 | Släppkrav | Länk öppnar fel boende | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K58 | Viktig | Fel tomtext efter läsning | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K59 | Viktig | Olästräknare öppnar fel flik | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K60 | Viktig | Rättningsfil för stor | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K61 | Viktig | Apostrof i telefonnummer | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K62 | Viktig | Olika kundsökningar | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K63 | Viktig | Personkort tappar lista | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K64 | Viktig | Personlista kräver sidledsrullning | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K65 | Viktig | Besiktningsmannen saknar arbetsväg | [SQL-delprov](k-128-proofs/final-sql.txt) | Fullt prov kräver tilldelad besiktning med boendeunderlag. |
| K66 | Viktig | Försäljningsansvarigs erbjudanden | [Webbdelprov](k-128-proofs/extended-web.txt) | Överlämningsvyn. Ingen ny offert eller avisering. |
| K67 | Viktig | Intresseanmälningar leder fel | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K68 | Förbättring | Sök utan sökbara kategorier | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K69 | Förbättring | Tomma inställningar | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K70 | Viktig | Pågående och avslutad samtidigt | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K71 | Viktig | Förlorat utkast vid konflikt | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K72 | Viktig | Arbetsorder räknas olika | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K73 | Viktig | Statusbyte rensar andra filter | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K74 | Viktig | Gästens filter försvinner vid inloggning | [Riktat webbprov](k-128-proofs/retained-web.txt) | Mobil 375 px. Ordinarie inloggningsformulär och omladdning bevarade ort, hiss och hyresgräns 6800,12. |
| K75 | Viktig | Ändrad sökning visas som sparad | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K76 | Förbättring | Hyresbelopp med tre decimaler | [Publikt webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K77 | Viktig | Sidhuvudet täcker direktlänkar | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K78 | Släppkrav | Otydlig testkörning | [CI](https://github.com/heke99/fastighetsvard/actions/runs/51134387995) | Separat körning i GitHub Actions. |
| K79 | Släppkrav | Kredit ser ut som betalningskrav | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K80 | Viktig | Skickad faktura ser betald ut | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K81 | Viktig | Objektfilter ligger kvar | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K82 | Släppkrav | Rapport och export avser olika urval | [Riktat webbprov](k-128-proofs/retained-web.txt) | Nedladdad rapport innehöll båda oktoberposterna och uteslöt september. |
| K83 | Viktig | Fakturastatus efter bakåtknapp | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K84 | Viktig | Månad kvar utan år | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K85 | Viktig | PDF-knapp räknar dolda val | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K86 | Viktig | Tillbaka från faktura | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K87 | Viktig | Dokumenttyp kvar efter rensning | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K88 | Viktig | Två motstridiga tomtexter | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K89 | Viktig | Entreprenörens månadsväljare | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K90 | Släppkrav | Namnlika kunder vid matchning | [Riktat webbprov](k-128-proofs/retained-web.txt) | Bekräftade och sparade rätt koppling bland namnlika testpersoner. Ingen extern ekonomitjänst. |
| K91 | Viktig | Kund nummer 51 saknas | [Riktat webbprov](k-128-proofs/retained-web.txt) | Valde person 51 på andra sidan och återläste kopplingen med externt ID. |
| K92 | Förbättring | Otydlig sökväg i menyn | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K93 | Släppkrav | Bokning efter avtalsslut | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K94 | Släppkrav | Inflyttning efter utgånget avtal | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K95 | Viktig | Försenad enligt fel datum | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K96 | Släppkrav | Bokad besiktning efter avflyttning | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K97 | Viktig | Besiktningar i fel ordning | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K98 | Släppkrav | Inflyttningsutkast får fel version | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K99 | Viktig | Osparad besiktningstid försvinner | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K100 | Släppkrav | Svar på avslutat ärende missas | [Riktat webbprov](k-128-proofs/retained-web.txt) | Dubbelklick gav en begäran. Obehörig roll saknade åtgärd. Förvaltare återöppnade, hyresgäst såg kommentaren. En statusändring, ingen väntande begäran. |
| K101 | Viktig | För tidig läsmarkering | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K102 | Förbättring | Tappad sida i felanmälningar | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K103 | Förbättring | Dagens uppdrag tappar urval | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K104 | Släppkrav | Kö fördelas inte vid återpublicering | [SQL-delprov](k-128-proofs/final-sql.txt) | Ändring av visning, ansökan eller erbjudande med potentiella aviseringar eller historik. |
| K105 | Viktig | Köplats vid återkallad ansökan | [Riktat webbprov](k-128-proofs/retained-web.txt) | Återkallad ansökan med aktivt val att behålla både bokning och köplats. Båda frikopplades från ansökan. |
| K106 | Viktig | Dubbelbokning vid flyttad visning | [Riktat webbprov](k-128-proofs/retained-web.txt) | Överlappande visning avvisades. Tidigare tid kvarstod. |
| K107 | Släppkrav | Äldre visningsutkast skriver över ny tid | [Riktat webbprov](k-128-proofs/retained-web.txt) | Två redigerare. Första sparandet stod kvar efter det andra försöket. |
| K108 | Släppkrav | Gammalt svar stänger ny fråga | [Riktat webbprov](k-128-proofs/retained-web.txt) | Två frågor och två svar. Föråldrat utkast kunde inte stänga nästa fråga. |
| K109 | Viktig | Besvarad fråga ser öppen ut | [Riktat webbprov](k-128-proofs/retained-web.txt) | Båda rollerna läste om båda svaren utan kvarstående öppen fråga. |
| K110 | Släppkrav | Ändrade villkor efter granskning | [SQL-delprov](k-128-proofs/final-sql.txt) | Ändring av visning, ansökan eller erbjudande med potentiella aviseringar eller historik. |
| K111 | Släppkrav | Systemhändelse tillskrivs sökanden | [Webbdelprov](k-128-proofs/extended-web.txt) | Historiska svar och automatiska avslut visade. Inget skarpt erbjudande. |
| K112 | Viktig | Återkallat erbjudande saknar mejl | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K113 | Släppkrav | Nästa sida låses i jämförelsen | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K114 | Viktig | Jämförelse visar fel personer | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K115 | Viktig | Identiska ansökningsalternativ | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K116 | Viktig | Fel minsta slutdag vid omflyttning | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K117 | Viktig | Kod visas vid annan mejladress | [Riktat webbprov](k-128-proofs/retained-web.txt) | Byte av adress dolde den tidigare koden. Ingen inbjudan skickades. |
| K118 | Förbättring | Förlorad väg till ansökan | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K119 | Förbättring | Dagsuppdrag långt ned på mobil | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K120 | Släppkrav | Avtal på skyddad eller anonymiserad kund | [SQL-delprov](k-128-proofs/final-sql.txt) | Databasprov. Inget avtal för skyddad eller anonymiserad kund. En giltig kontrollrad sparades. Inloggat helhetsprov återstår. |
| K121 | Viktig | Otydligt besked vid utebliven ZIP-fil | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K122 | Släppkrav | Ekonomisynk kopplar kund via enbart mejl | [SQL-delprov](k-128-proofs/final-sql.txt) | Externt synkflöde med isolerad kundkälla saknas. |
| K123 | Viktig | Omprövning och slutresultat visas samtidigt | [SQL-delprov](k-128-proofs/final-sql.txt) | Databasprov. Omprövning av en felrad gav två lyckade rader. Visning av slutresultatet prövad lokalt. Inloggat helhetsprov återstår. |
| K124 | Släppkrav | Bortval missas efter köanspråk | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K125 | Viktig | Ändrad adress vid granskning | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K126 | Viktig | Kollision mellan fastighets- och byggnadsfilter | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K127 | Viktig | Köstatus och paus vid utökat urval | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K128 | Viktig | Kontaktimport visas som personkort och länkar till otillgänglig import | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K129 | Viktig | Stor rättningsfil | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K130 | Viktig | Begränsade importlänkar | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K131 | Viktig | Läskvittens bakom sidhuvudet | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K132 | Viktig | Blanksteg i rättningsfil | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K133 | P2 | Interna statuskvittenser för ansökningar fastnar | [Produktionsdatabas](k133.md) | Fyra avslutade, inga leveransförsök. Nyinsättning och återspelning verifierade under återställning. |
