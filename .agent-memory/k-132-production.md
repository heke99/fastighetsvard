# FaddeBo · Utökad produktionsverifiering 22 december 2026


[Senaste produktionskontroll av K01–K133](k-133-production.md)

**Gul status.** De riktade kontrollerna har gett mer underlag. Fullständiga produktionsprov för samtliga 132 fynd återstår. En rad med webbprov avser den prövade funktionen, inte automatiskt alla möjliga roller, följdjobb och externa system. Prioriteten följer fyndregistret.

[Första slutgranskningen](k-final-result.md) · [Källkod och underlag K01–K128](k-matrix.md) · [K129–K132](k-final-review.md) · [Utökade webbloggar](k-128-proofs/extended-web.txt)

## Miljö och resultat

Faddebo.se och www.faddebo.se pekade före och efter körningen på dpl_HJjxbACFgADEFKkNAcL1efpQEAhA från [main 569d60e i heke99/fastighetsvard](https://github.com/heke99/fastighetsvard/commit/569d60e479101394523ce92453f8f8cafa98df04). Inga ändringar på main, i behörigheter för befintliga användare, i databasschema eller i produktionsflaggor. Supabase hade 255 migreringar och [CI för samma version](https://github.com/heke99/fastighetsvard/actions/runs/51134387995) var grön.

Fyra separata testkörningar genomfördes cirka 18.48–19.05 UTC. Totalt passerade 28 grupper av prov som berörde 33 fynd, inklusive omprov av K131. Av dessa fick 32 för första gången inloggat webbunderlag på denna version. Inga nya bekräftade produktfel i dessa prov.

| Underlag på 569d60e | Antal fynd |
|---|---:|
| Riktade inloggade webbprov | 52 |
| Avgränsade inloggade webbprov | 19 |
| Publika webbprov, inklusive ett delprov | 2 |
| Databasdelprov utan webbprov på denna version | 58 |
| GitHub CI | 1 |
| Summa | 132 |

## Viktiga observationer

- K58 och K59. Två syntetiska roller öppnade en post var. Rätt flik, tomtext, räknare och återläsning stämde. Databasen bekräftade ett läst meddelande och en läst notis.
- K75. Sökanden sparade ett maxbelopp, ändrade formuläret och öppnade sökningen igen. Det ursprungliga beloppet låg kvar och aviseringar var avstängda.
- K71. Två självständiga webbläsarsessioner med samma syntetiska roll redigerade samma intresseanmälan. Den senare sessionen fick konflikt, behöll utkastet, granskade det sparade värdet och sparade sin version. Databasen och den första sessionen bekräftade slutvärdet.
- K70 och K118. Elva aktiva och fem avslutade ansökningar visades åtskilda. En handläggare gick från andra sidan av filtrerade visningsdeltagare till en ansökan och tillbaka med bibehållet urval.
- K79, K80 och K86. Kredit och debet gav korrekta betalningsbesked. Resan mellan ursprungsfaktura, kredit och lista behöll period och urval.
- K90 och K91. Första provet väntade på sida två medan dialogen för osparade ändringar var öppen. Omprovet valde att lämna utan att spara och verifierade att rätt kund kunde väljas på sida två.
- K101 och K131. Första provet kunde inte läsa svarets innehåll. Nästa fick lyckat svar men den separata API-kontrollen saknade läsrätt till kvittenstabellen. I sista provet kontrollerades samma antal separat i Supabase utan ändrade behörigheter. Noll före, inget anrop vid delvis dold text, ett lyckat anrop när hela texten syntes och exakt en rad i databasen.
- K29 och K47. Första testjobbet hade null som radresultat. Appen skapar en tom lista. Omprovet kontrollerade både att null avvisades och att giltiga avbrottsorsaker gick att läsa. Sidan två visade det elfte jobbet med elva obehandlade rader även efter omladdning.

## Säkerhet och städning

Varje körning använde ett tillfälligt isolerat bolag, tio syntetiska inloggningar och enbart testposter. Testannonser var utkast. Inga kundkonton, externa utskick, nya avtal eller verkliga ekonomitransaktioner. Syntetiska köposter som uppstod när testunderlaget skapades togs bort i samma transaktion innan någon arbetare kunde se dem. Efter varje omgång togs inloggningarna bort och endast det aktuella testbolagets poster rensades. Den sista efterkontrollen visade noll i samtliga 30 kontrollerade kategorier. Det äldre K20-bolaget ingick inte i dessa körningar.

Testgrenen qa/extended-132 återställdes till samma filträd som main i 808cb98. Inga nya driftfel rapporterades av Vercel. Inga importjobb, köhändelser som väntar eller permanent misslyckade utskick återstod. Antalet avslutade köhändelser var oförändrat på tio. Ingen belastningsmätning eller verklig leveranskontroll ingick.

## Utökat gästprov för K74

[Sex godkända prov av returadressen](k-128-proofs/guest-return.txt) på www.faddebo.se med skärmbredderna 375 och 1 280 pixlar. Chromium följde länkarna i sidans huvudinnehåll från /lediga-bostader, /lokaler och /lediga-objekt via inloggning, registrering, tillbaka till inloggning och vidare till glömt lösenord. Sökväg, ort och hyresgräns med decimaler bevarades i både URL och dolda formulärfält. Endast GET-anrop till webbplatsen tilläts. Inga formulär skickades.

En separat läskontroll av produktionsfunktionen record_current_login visar att lyckad formulärinloggning också skapar en revisionspost kopplad till användaren. K74 kvarstår som delprov tills den sista omdirigeringen har kunnat verifieras med ett konto vars historik får bevaras. För K01 och K100 fanns inga revisionskvittenser för sparad kontaktimport respektive begärd återöppning vid kontrollen. Den ordinarie funktionen för köansvar gav minst en aktiv förvaltare i en organisation.

## Återstående begränsningar

K01 och K100 skriver revisionsposter vid sparande eller inskick. AuditEvent tillåter varken radering eller uppdatering. Radering av kopplad användare kräver en uppdatering av den posten. Testkontots och bolagets fullständiga städning kan därför inte garanteras. Provutskick blockeras uttryckligen i produktion av trialAccess. Externa utskick är inte godkända. Databasdelproven och tidigare isolerade tester kvarstår som underlag för dessa delar.

## Samtliga fynd

| ID | Prioritet | Fynd | Produktionsbevis | Avgränsning |
|---|---|---|---|---|
| K01 | Släppkrav | Kontaktimport utan avtal | [Webbdelprov](k-128-proofs/final-web.txt) | Sparande eller inskick lämnar permanent revision och användarkoppling. |
| K02 | Släppkrav | Saknat objekt | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K03 | Släppkrav | Samma objektnummer på två fastigheter | [Webbdelprov](k-128-proofs/extended-web.txt) | Förhandsgranskning. Sparande och återläsning av avtal saknas. |
| K04 | Släppkrav | Flera parter på ett avtal | [Webbdelprov](k-128-proofs/extended-web.txt) | Förhandsgranskning. Sparande och återläsning av avtal saknas. |
| K05 | Släppkrav | Olika definitioner av boende | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K06 | Släppkrav | Kontakt utan konto | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K07 | Släppkrav | Massmejl med eget innehåll | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K08 | Släppkrav | Behörigheter för utskick | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K09 | Släppkrav | Fastighetsfilter | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K10 | Viktig | Urval från en import | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K11 | Viktig | Markera flera kunder | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K12 | Viktig | E-postknapp på personkortet | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K13 | Släppkrav | Leveranshistorik | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K14 | Släppkrav | Inställningar för kanaler | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K15 | Släppkrav | Kapacitet för mejl | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K16 | Förbättring | Svårtolkad kompakt meny | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K17 | Viktig | Hitta omflyttningar | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K18 | Förbättring | Tekniska val i huvudmenyn | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K19 | Viktig | Överlastat personregister | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K20 | Viktig | Portalens navigation | [Webbdelprov](k-128-proofs/final-web.txt) | Sökande på aktuell version. Boendestatusar senast på 116c318. |
| K21 | Släppkrav | Fel person via delad e-post | [Webbdelprov](k-128-proofs/extended-web.txt) | Förhandsgranskning. Sparande och återläsning av avtal saknas. |
| K22 | Släppkrav | Två personer blir en | [Webbdelprov](k-128-proofs/extended-web.txt) | Förhandsgranskning. Sparande och återläsning av avtal saknas. |
| K23 | Släppkrav | Ändrad matchning efter granskning | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver sparat import-, inbjudnings- eller identitetsflöde med revisionshistorik. |
| K24 | Viktig | Oanvända CSV-kolumner | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K25 | Viktig | Mappning försvinner | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K26 | Släppkrav | Skadade svenska tecken | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K27 | Viktig | Kontaktuppgift saknas efter import | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K28 | Viktig | Ogiltig körning kan startas | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K29 | Viktig | Otydligt importavbrott | [Webbdelprov](k-128-proofs/extended-web.txt) | Historik och resultat lästa. Avbrott eller återupptagning av ett aktivt jobb återstår. |
| K30 | Släppkrav | Personlista och utskick räknar olika | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K31 | Släppkrav | Överskattad räckvidd | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K32 | Viktig | Historiska mottagarsiffror ändras | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K33 | Släppkrav | Portalavisering ersätter direktmejl | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K34 | Släppkrav | Resend-ID och leveranshändelser | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K35 | Släppkrav | Långsam kö och oklara leveransförsök | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K36 | Släppkrav | Driftutskick och skyddade mottagare | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K37 | Förbättring | Många sidoflikar | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K38 | Viktig | Portalmenyn på mobil | [Webbdelprov](k-128-proofs/final-web.txt) | Sökande på aktuell version. Boendestatusar senast på 116c318. |
| K39 | Släppkrav | Import blockerar lämnat erbjudande | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K40 | Släppkrav | Annons och ansökan efter import | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K41 | Släppkrav | Olika avtalsvillkor | [Webbdelprov](k-128-proofs/extended-web.txt) | Förhandsgranskning. Sparande och återläsning av avtal saknas. |
| K42 | Släppkrav | Avtalsnummer fastnar | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K43 | Släppkrav | Återimport efter rättning | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K44 | Släppkrav | Dubbelt externt kund-ID | [Webbdelprov](k-128-proofs/extended-web.txt) | Förhandsgranskning. Sparande och återläsning av avtal saknas. |
| K45 | Släppkrav | Bekräftat slutdatum ignoreras | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K46 | Viktig | Framtida start ser signerad ut | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K47 | Viktig | Äldre importjobb försvinner | [Webbdelprov](k-128-proofs/extended-web.txt) | Historik och resultat lästa. Avbrott eller återupptagning av ett aktivt jobb återstår. |
| K48 | Viktig | Fel kvittens vid nytt försök | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver sparat import-, inbjudnings- eller identitetsflöde med revisionshistorik. |
| K49 | Viktig | Inaktuell inbjudningsstatus | [Webbdelprov](k-128-proofs/extended-web.txt) | Historiska länkar. Ingen aktiv inbjudan eller verklig leverans. |
| K50 | Viktig | Motsägande kontostatus | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K51 | Viktig | Gammal bekräftelse vid mejlbyte | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver sparat import-, inbjudnings- eller identitetsflöde med revisionshistorik. |
| K52 | Släppkrav | Villkor ändras i kön | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K53 | Släppkrav | Kund-API och CSV ger olika identitet | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver sparat import-, inbjudnings- eller identitetsflöde med revisionshistorik. |
| K54 | Släppkrav | Skyddade personer ger falskt tomt resultat | [SQL-delprov](k-128-proofs/final-sql.txt) | Skyddad vy kräver bestående åtkomstlogg. |
| K55 | Viktig | Medhyresgästens e-post | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K56 | Viktig | Återkallad inbjudan blockerar adress | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver sparat import-, inbjudnings- eller identitetsflöde med revisionshistorik. |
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
| K74 | Viktig | Gästens filter försvinner vid inloggning | [Publikt delprov](k-128-proofs/final-web.txt) | Gästfilter och returadress. Inloggning genom returflödet återstår. |
| K75 | Viktig | Ändrad sökning visas som sparad | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K76 | Förbättring | Hyresbelopp med tre decimaler | [Publikt webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K77 | Viktig | Sidhuvudet täcker direktlänkar | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K78 | Släppkrav | Otydlig testkörning | [CI](https://github.com/heke99/fastighetsvard/actions/runs/51134387995) | Separat körning i GitHub Actions. |
| K79 | Släppkrav | Kredit ser ut som betalningskrav | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K80 | Viktig | Skickad faktura ser betald ut | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K81 | Viktig | Objektfilter ligger kvar | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K82 | Släppkrav | Rapport och export avser olika urval | [Webbdelprov](k-128-proofs/extended-web.txt) | Urval och exportlänk. Nedladdning skapar permanent revision. |
| K83 | Viktig | Fakturastatus efter bakåtknapp | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K84 | Viktig | Månad kvar utan år | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K85 | Viktig | PDF-knapp räknar dolda val | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K86 | Viktig | Tillbaka från faktura | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K87 | Viktig | Dokumenttyp kvar efter rensning | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K88 | Viktig | Två motstridiga tomtexter | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K89 | Viktig | Entreprenörens månadsväljare | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K90 | Släppkrav | Namnlika kunder vid matchning | [Webbdelprov](k-128-proofs/extended-web.txt) | Val och bekräftelse. Ingen sparad koppling till ekonomisystem. |
| K91 | Viktig | Kund nummer 51 saknas | [Webbdelprov](k-128-proofs/extended-web.txt) | Val och bekräftelse. Ingen sparad koppling till ekonomisystem. |
| K92 | Förbättring | Otydlig sökväg i menyn | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K93 | Släppkrav | Bokning efter avtalsslut | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K94 | Släppkrav | Inflyttning efter utgånget avtal | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K95 | Viktig | Försenad enligt fel datum | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K96 | Släppkrav | Bokad besiktning efter avflyttning | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K97 | Viktig | Besiktningar i fel ordning | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K98 | Släppkrav | Inflyttningsutkast får fel version | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K99 | Viktig | Osparad besiktningstid försvinner | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K100 | Släppkrav | Svar på avslutat ärende missas | [Webbdelprov](k-128-proofs/final-web.txt) | Sparande eller inskick lämnar permanent revision och användarkoppling. |
| K101 | Viktig | För tidig läsmarkering | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K102 | Förbättring | Tappad sida i felanmälningar | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K103 | Förbättring | Dagens uppdrag tappar urval | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K104 | Släppkrav | Kö fördelas inte vid återpublicering | [SQL-delprov](k-128-proofs/final-sql.txt) | Ändring av visning, ansökan eller erbjudande med potentiella aviseringar eller historik. |
| K105 | Viktig | Köplats vid återkallad ansökan | [SQL-delprov](k-128-proofs/final-sql.txt) | Ändring av visning, ansökan eller erbjudande med potentiella aviseringar eller historik. |
| K106 | Viktig | Dubbelbokning vid flyttad visning | [SQL-delprov](k-128-proofs/final-sql.txt) | Ändring av visning, ansökan eller erbjudande med potentiella aviseringar eller historik. |
| K107 | Släppkrav | Äldre visningsutkast skriver över ny tid | [SQL-delprov](k-128-proofs/final-sql.txt) | Ändring av visning, ansökan eller erbjudande med potentiella aviseringar eller historik. |
| K108 | Släppkrav | Gammalt svar stänger ny fråga | [SQL-delprov](k-128-proofs/final-sql.txt) | Ändring av visning, ansökan eller erbjudande med potentiella aviseringar eller historik. |
| K109 | Viktig | Besvarad fråga ser öppen ut | [Webbdelprov](k-128-proofs/extended-web.txt) | Tidigare fråga och svar återlästa. Inget nytt svar inskickat. |
| K110 | Släppkrav | Ändrade villkor efter granskning | [SQL-delprov](k-128-proofs/final-sql.txt) | Ändring av visning, ansökan eller erbjudande med potentiella aviseringar eller historik. |
| K111 | Släppkrav | Systemhändelse tillskrivs sökanden | [Webbdelprov](k-128-proofs/extended-web.txt) | Historiska svar och automatiska avslut visade. Inget skarpt erbjudande. |
| K112 | Viktig | Återkallat erbjudande saknar mejl | [SQL-delprov](k-128-proofs/final-sql.txt) | Verklig leverans, ändrad kö eller extern händelse återstår. Endast simulering tillåten. |
| K113 | Släppkrav | Nästa sida låses i jämförelsen | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K114 | Viktig | Jämförelse visar fel personer | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K115 | Viktig | Identiska ansökningsalternativ | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K116 | Viktig | Fel minsta slutdag vid omflyttning | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K117 | Viktig | Kod visas vid annan mejladress | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver sparat import-, inbjudnings- eller identitetsflöde med revisionshistorik. |
| K118 | Förbättring | Förlorad väg till ansökan | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K119 | Förbättring | Dagsuppdrag långt ned på mobil | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K120 | Släppkrav | Avtal på skyddad eller anonymiserad kund | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver avtals- eller boendehistorik med bestående poster för hela kedjan. |
| K121 | Viktig | Otydligt besked vid utebliven ZIP-fil | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K122 | Släppkrav | Ekonomisynk kopplar kund via enbart mejl | [SQL-delprov](k-128-proofs/final-sql.txt) | Externt synkflöde med isolerad kundkälla saknas. |
| K123 | Viktig | Omprövning och slutresultat visas samtidigt | [SQL-delprov](k-128-proofs/final-sql.txt) | Kräver sparat import-, inbjudnings- eller identitetsflöde med revisionshistorik. |
| K124 | Släppkrav | Bortval missas efter köanspråk | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K125 | Viktig | Ändrad adress vid granskning | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K126 | Viktig | Kollision mellan fastighets- och byggnadsfilter | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K127 | Viktig | Köstatus och paus vid utökat urval | [SQL-delprov](k-128-proofs/final-sql.txt) | Provutskickens gränssnitt spärras i produktion. Simulering i SQL eller isolerad miljö. |
| K128 | Viktig | Kontaktimport visas som personkort och länkar till otillgänglig import | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K129 | Viktig | Stor rättningsfil | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K130 | Viktig | Begränsade importlänkar | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
| K131 | Viktig | Läskvittens bakom sidhuvudet | [Riktat webbprov](k-128-proofs/extended-web.txt) | Riktad kontroll av fyndet. |
| K132 | Viktig | Blanksteg i rättningsfil | [Riktat webbprov](k-128-proofs/final-web.txt) | Riktad kontroll av fyndet. |
