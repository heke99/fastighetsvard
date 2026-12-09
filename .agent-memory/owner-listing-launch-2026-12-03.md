# Granskning inför annonseringsstart 2026-12-03

Granskningen utgick från `main` på `cd9bc2e02a9b9d3db2fd50a6323b1d883c2595a0`. Den revisionens CI och produktionsröktest var gröna. Produktionskatalogen hade tre publika fastigheter och inga publika annonser vid kontrollen. Verifieringen av nya ändringar använder syntetiska roller i lokal Supabase.

| Fynd | Ändring | Lokal verifiering |
| --- | --- | --- |
| SYS-07 och SYS-22 | Kontrollera verklig avkodning och bildvariantens gemensamma 40 MP-gräns innan ny bild blir annons- eller fastighetsmedia. | Två avvisade filer och en giltig bild i Chromium. Kontroll av Storage, befintligt fastighetsfoto, anonym bildvisning och WebP. |
| SYS-17 | Bind publicering till den granskade listan över media och aktuell annonsversion. Kontrollera båda under databaslås. | Två flikar lade till en ny bild efter granskning. Publicering avvisades. Ny granskning publicerade text och bilder. Test provade även avpublicering och bildåtkomst. |
| SYS-20 | Låt adminkortet och arbetslistan använda den publika katalogens öppningsregel via samma avgränsade projektion. | En publicering ökade räkningen med ett objekt och sista avpubliceringen minskade den. Arbetslistan följde fastighetsfiltret. SQL provade dubbla annonser, framtida start, passerad sista ansökningsdag, reservation och nekad åtkomst. |
| SYS-21 | Spara statusändringen och dess kvittens atomärt. Återanvänd samma avsikt efter svarstapp och kontrollera aktuell fastighetsbehörighet även vid återläsning. | Två samtidiga anrop och tappat svar i Chromium. Omladdning och återförsök gav kvittens utan dubbel publicering eller webhook. En senare pausering låg kvar. SQL provade ändrad avsikt, gammal version och återkallad behörighet. |
| SYS-23 | Visa och filtrera på den senare av annonsens tillträdesdag och objektets tillgänglighet. Det sparade önskemålet kan behållas. | Den interna förhandsvisningen, publika kortet och annonsen, sökfiltret och erbjudandets förhandsvisning följde objektets tidigaste dag. SQL provade även saknat annonsdatum och senarelagt önskemål. |
| SYS-24 | Visa ören när beloppet har decimaler och acceptera 0,01 kr i publika pris- och hyresfilter. | Fastighetskort och annons visade 5 200,49 kr. En gräns på exakt belopp inkluderade annonsen och en gräns ett öre lägre uteslöt den. |
| SYS-26 | Stoppa erbjudanden medan objektet är sålt, under renovering, spärrat, ej uthyrningsbart eller arkiverat. | SQL med fastighetsavgränsad ägare provade samtliga fem statusar och ett lyckat erbjudande efter att spärren hävts. |
| SYS-27 | Validera lokalansökans verksamhetsuppgifter mot annonsens kategori. Behåll valideringen för bostadsansökningar. | Inloggad sökande skickade den ordinarie lokalansökan och fick kvittens. En ansökan, en ögonblicksbild och ett köjobb sparades. |
| SYS-28 | Fyll ledig visningsplats i köordning efter återpublicering vid nästa giltiga bokningsförsök. Befintliga köande kan kontrollera en ledig plats från annonsen. | Ägare och sökande gick genom publicering, full visning, väntelista, paus, avbokning, återpublicering och kontroll av ledig plats. Samma boknings-ID och en notis behölls. SQL provade även en ny bokning före den köandes försök. |
| SYS-29 | Samma årsgräns för skapande och redigering. Tillåt avpublicering med bevarat äldre byggnadsår. | Två äldre fastigheter doldes, varav en hade ett nytt foto. Besökaren fick 404 för det dolda fotot. Korrigerat år möjliggjorde återpublicering med foto. |
| SYS-30 | Behåll olika filval med identiska synliga filuppgifter och knyt uppladdningskvittensen till rätt fil. | Två olika original med samma namn, storlek och ändringstid sparades i rätt ordning. Storage-innehållet jämfördes byte för byte. |

Äldre sparade bilder behöver inventeras före återpublicering. När en visningsannons återpubliceras sker första befordran vid nästa giltiga boknings- eller avbokningsförsök. Regelbunden avstämning skulle även kunna hantera återöppning utan aktivitet.

Öppna fynd inför annonseringsstart omfattar dubbla intresseanmälningar efter svarstapp, felaktig annonskategori, dubbla fastigheter efter svarstapp och ändringar av bildtext från gamla flikar. Den bredare granskningen har 32 registrerade fynd och den aktuella etappen behandlar tolv.

## Fortsättning efter PR #92

PR #92 passerade samtliga fyra CI-jobb på `3f4a3eaa4b71a30d78f58a97954f729c89a57b96`. Det lokala bostadsprovet på exakt revision passerade från fastighet och tio bilder till signering, aktivering och skapat inflyttningsärende. CI och en ny skrivskyddad produktionsläsning gav 184 applicerade och sju väntande migrationer i läget `preview`. Den skrivskyddade kategorikontrollen fann noll avvikelser i de fem grupperna, inklusive annonser som skulle döljas och pågående ansökningar eller erbjudanden.

| Fynd | Ändring och lokal verifiering |
| --- | --- |
| FV-GR-080 / SYS-02 | Intresseformuläret behåller samma inskick efter tappat svar och omladdning. Chromium hämtade den sparade kvittensen med signerad återhämtning. Utan signeringskonfiguration återanvände samma uppgifter det sparade operations-ID:t. En anmälan och två mejlunderlag sparades i båda fallen. Det uttryckliga valet att göra en ny anmälan gav ett nytt ID. |
| FV-GR-096 / SYS-18 | Fastighetsskapandet sparar en kvittens med fastigheten i samma transaktion. Chromium visade samma fastighet efter tappat svar och omladdning. Två överlappande SQL-anrop gav samma ID och en revisionspost. Samma adress fungerar för två medvetet separata fastigheter. |
| FV-GR-097 / SYS-19 | Ägaren kan korrigera postnummer, kommun, energiklass och jourtelefon. Chromium verifierade de nya värdena i admin och publikt postnummer och energiklass. SQL verifierade att äldre formulär bevarar de utelämnade fälten. |
| FV-GR-103 / SYS-25 | Objekttypen bestämmer annonsens kategori. Chromium visade kontoret under Lokaler och lokalansökan hade verksamhetsfält. SQL verifierade att ett tidigare skickat erbjudande fortfarande gick att acceptera efter att en felkategoriserad annons dolts för nya sökande. Se [granskningen av annonskategori](fv-gr-listing-category.md). |
| FV-GR-111 / SYS-33 | Nya fastighetsnamn valideras efter trimning. En äldre fastighet med tomt namn kunde döljas i Chromium och måste få ett giltigt namn för återpublicering. |
| FV-GR-112 / SYS-34 | Publika filter härleder studentbostad och korttidsboende från objekttypen och behåller uttryckligt satta egenskaper. Chromium testade båda filtren efter ordinarie skapande och publicering. SQL verifierade även uttryckliga flaggor på en vanlig bostad. |

De tre nya migrationerna passerade elva gemensamma SQL-sviter i återställd transaktion. Bygge, lint, typkontroll och 1 535 enhetstester passerade lokalt. Granskningen har nu 34 fynd. Rättningarna har ingen verifierad produktionsrevision. Gästkvittensens signerade återhämtning behöver fortfarande bekräftas i produktionskonfigurationen. Sökande i visningskö kan kontrollera en ledig plats efter återpublicering. Automatisk befordran utan ny aktivitet ingår inte.

## Fortsättning efter PR #93

PR #93 passerade samtliga fyra CI-jobb på `8908cb98c5c68334b1a6e8cb8a5be4e336558450`. Releasekontrollen för förhandskandidaten hittade 184 matchande produktionsmigrationer och tio väntande ändringar. På samma lokala applikationskod passerade slutförd avflyttning följd av en ny publik annons på samma objekt.

| Fynd | Ändring och lokal verifiering |
| --- | --- |
| FV-GR-079 / SYS-01 | Kvittenssignering och kryptering läser samma hexnyckel med repots befintliga miljövariabelnormalisering. Enhetstest öppnar tidigare krypterat mejlunderlag och hämtar en tidigare signerad kvittens efter att samma nyckel fått citattecken och omgivande blanktecken. Ogiltig nyckel ger en avgränsad serverdiagnos utan värdet. Produktionsvärdet är okänt och fungerande signering på en aktiv produktionsrevision återstår att bekräfta. |
| SYS-04 | Adminöversikten visar en avgränsad status vid fel i beläggningsfrågan. Chromium provade en normal start och en start där enbart beläggnings-RPC:n gav HTTP 503. Kort och länkar fungerade vid felet. Serverloggen behöll diagnosen `57014`. |
| SYS-08 | Objektlistan och objektdetaljen använder gällande avtalsperiod. Chromium provade samma syntetiska objekt med ett nuvarande och ett senare aktivt avtal. SQL med tjänsterollen verifierade startdag, slutdag, bekräftad uppsägning, enbart begärd uppsägning och behörigheterna. |
| FV-GR-090 / SYS-12 | Administratörens visningslista markerar varje inställd visning. Renderingsprovet inkluderade en planerad och en inställd visning i samma lista. |
| FV-GR-110 / SYS-32 | Webbplatskartan, robots.txt och sidans kanoniska metadata använder den slutliga publika domänen `www.faddebo.se` även när appens konfigurerade URL är `faddebo.se`. Enhetstest verifierar samma fastighetslänk i metadata och webbplatskarta och bevarad värd för lokal förhandsvisning. |
| FV-GR-094 / SYS-16 | Visning av ledigt datum och en efterföljande annons använder en gemensam tillgänglighetsregel. Den syntetiska hyresgästen sade upp avtalet, ägaren bekräftade och Mina sidor visade avtalets sista dag. Startsida, intern förhandsvisning och publik annons visade dagen efter. Obekräftad uppsägning publicerade ingenting. |
| FV-GR-109 / SYS-31 | Bildtextuppdatering kräver en aktuell version. Två samtidiga PostgreSQL-sessioner och två Chromium-flikar verifierade att den andra skrivningen avvisades. Den gamla fliken kunde läsa sparad text och välja att granska och spara sitt utkast på nytt. |
| FV-GR-088 / SYS-10 | Ett nytt mejljobb får en beständig förberedelsefas före leverantörsanrop. Vid tillfälligt lagringsfel sparades noll anrop. Nästa körning sparade underlaget och gjorde exakt ett simulerat utskick. Äldre osäkra jobb går fortsatt till granskning. |
| FV-GR-089 / SYS-11 | Det publika gästformuläret skapade exakt en webhook och en mejlavsikt tillsammans med ärendet. SQL verifierade oförändrad kvittens och en skapandehändelse vid omförsök samt isolering mellan organisationer. |

Chromium verifierade att en inställd visning markerades i **Alla tider** och försvann från **Kommande och pågående**. Ett publiceringslikt lokalt bygge renderade fastighetens kanoniska länk, robots.txt och alla 44 sajtkartelänkar direkt under `www.faddebo.se`. Med citerad syntetisk nyckel hämtade Chromium en redan sparad gästkvittens efter tappat svar och omladdning. Ingen riktig leverantör kontaktades.

**FV-GR-113 / SYS-35 återstår.** Lokal SQL med avsedd staffroll verifierade att en framtida ordinarie annons kan vara publik efter bekräftad uppsägning av ett tillsvidareavtal. Det granskade erbjudandet för första lediga dagen avvisades med `unit_not_available` och inget erbjudande skapades. Erbjudandekommandot och kontraktets överlappsskydd använder lagrat `Contract.endDate`. En rättning behöver samordna det bekräftade slutdatumet med det bindande intervallet utan att godta överlappande kontrakt eller obekräftade uppsägningar.

**FV-GR-114, regression i mobilprovet.** Första webbläsarkörningen av PR #94 stannade när den sökte objektsnumret som exakt tillgängligt cellnamn. Chromium visar `Objektsnr ongoing` vid 390 pixlar eftersom den responsiva etiketten ingår i cellnamnet. Testet väljer nu den semantiska raden utifrån kolumnen Objektsnr och exakt celltext. Alla befintliga jämförelser av hyresgäster, kontrakt, rapport och CSV är kvar och hela beläggningsprovet passerade lokalt i Chromium.

Vercels skyddade förhandsversion av `bb66750` svarade HTTP 200 på felanmälan, men den serverrenderade kvittensen saknade kontrollvärde. Samma förhandsversion loggade att `APP_ENCRYPTION_KEY` saknades vid körning eller hade ogiltigt format. Driftansvarig behöver bekräfta den befintliga nyckeln för respektive miljö och sedan verifiera kvittensen på den faktiska releaserevisionen. Nyckeln ska fortsätta öppna redan krypterat underlag.

**FV-GR-116, tillfälligt läsfel vid signering.** Den externa E2E-körningen nådde tio läsbara annonsbilder och ett accepterat erbjudande. Efter att en kodleverans sparats och klientens svar avbrutits stannade nästa sidladdning i den extra läsningen av avtalsversionen inför signeringsbeviset. Samma läsfel uppstod lokalt vid öppning av ett syntetiskt lokalavtal. Kong registrerade HTTP 502 för `current_contract_signing_source`. Omladdning lät avtalsparterna fortsätta från samma publicerade underlag genom signering och aktivering. Den skrivskyddade underlagsläsningen försöker nu en gång till vid tekniska transportfel och återanvänds inom samma renderingsförfrågan. Vyn hämtar signeringsbeviset först när parten inte har en aktuell signeringsåtgärd. Fristående PDF- och bevisläsning behåller versionskontroll och rättighetskontroll. Fokuserade tester täckte återhämtning, kvarstående gatewayfel, nekad åtkomst och signeringsformuläret.

## Betalnings-API

FV-GR-081 / SYS-03 och FV-GR-083 / SYS-05 verifierades via lokal Next och Supabase med en syntetisk `payments:read`-nyckel. Datumet i `to` omfattar hela UTC-dagen och den följande midnatten utesluts. Explicit tidsstämpel med tidszon behåller inkluderande gräns och precision. Tomma sidor returnerar HTTP 200 med det filtrerade totalantalet, även om PostgREST först skickar `PGRST103` utan antal.

Samma syntetiska underlag reproducerade båda avvikelserna på föregående bygge och passerade efter ändringen. Provet täckte noll och flera träffar, exakt tidsgräns, nekad åtkomst och organisationsscope. OpenAPI och `docs/API.md` dokumenterar datumfilter, tom sida och vilka svar som har spårningshuvuden. Inga produktionsdata ändrades.

## Tillfälligt avbrott i behörighetskontrollen

FV-GR-084 / SYS-06 skiljer en otillgänglig behörighetskontroll från en frånvarande session i admin, Mina sidor och GDPR-exporten. Skyddade sidkomponenter hanterar driftfel även när Next återanvänder layouten vid en länknavigering. Lokalt produktionsbygge `bCsK6ObIzWDU9lIciXZ_I` provades i Chromium med HTTP 503 injicerat enbart i `current_user_context`. Direktladdning av `/admin/objekt` och `/mina-sidor/avtal/[id]` samt länknavigering till `/admin/objekt` och `/mina-sidor/profil` behöll målvägen och återställde åtkomsten med **Försök igen** i samma session. Startsidan, lediga bostäder och kontakt laddade under avbrottet. GDPR-exporten gav 503 utan bilaga vid avbrott och en skyddad 200-bilaga efter återhämtning. Utloggad besökare styrdes till inloggning och fick 401 för export. Personalen och hyresgästen styrdes till sina respektive arbetsytor vid åtkomst från fel roll.

## Fakturor och betalningshistorik

- **FV-GR-091 / SYS-13.** Adminöversikten, underlaget för Alla förfallna och rapporten använder samma datum- och saldoregel. Den bokförda statusen visas fortfarande på fakturan. Ordinarie import och Chromium verifierade fem syntetiska fakturor, varav tre räknades som förfallna. Hyresgästen nekades adminlistan. Se [förfallna fakturor](fv-gr-overdue-invoices.md).
- **FV-GR-092 / SYS-14.** Mina sidor jämför normaliserade tidpunkter för fakturans statushistorik och betalningens registrering eller korrigering. Sammanfattningen och historiken visade samma korrigeringsdag i Chromium. Exakt omsändning skapade ingen ny fördelning.
- **FV-GR-093 / SYS-15.** Databasen skickar en vanlig faktura märkt Betald med positivt kvarstående belopp till granskning innan den sparar saldon, rader, händelser eller källversion. Faktura-API:t returnerade HTTP 207 och ett omförsök behöll en granskningspost. En ägare försökte köra om posten från granskningskön. Den stannade kvar med felmeddelande. Korrigerat underlag med samma källversion visades som Betald i hyresgästens portal och nästa identiska anrop hoppades över. SQL-prov täckte utelämnat belopp, oförändrad tidigare revision och avrundning till fakturans lagrade precision.

Syntetiska fakturor, betalningar, kopplingar och nycklar användes i den disponibla lokala miljön. Avskrivning och kvittning med positivt saldo behöver ett beslutat och verifierbart underlag från leverantören innan de kan tillämpas automatiskt. Ingen riktig leverantör kontaktades.

## Återuthyrning efter bekräftad uppsägning

FV-GR-113 passerade från hyresgästens uppsägning och ägarens bekräftelse till publik annons, ansökan, erbjudande, reservation, signering och aktivering på samma lägenhet. Första tillträdesdagen följde efter den tidigare hyresgästens sista dag. Vid aktivering före tillträde var det tidigare avtalet fortfarande gällande för den tidigare hyresgästen. Två överlappande PostgreSQL-sessioner verifierade båda ordningsföljderna för återtagande och acceptans. Den skrivskyddade förkontrollen i produktion fann noll bindande avtal och noll ogiltiga överlapp. Exakt CI och utrullning återstår. Se [avtalsperioder vid återuthyrning](fv-gr-reletting-confirmed-end.md).

## Uppföljning efter PR #95

PR #95 på `759c49f06efd23938a9c7e664afd5bc0b4213c23` passerade alla fyra CI-jobb. Den skrivskyddade releasejämförelsen bekräftade 184 applicerade och 19 väntande migrationer. Både aktiv produktion och exakt Vercel-förhandsversion av #95 saknade signerad gästkvittens. Den exakta lokala byggnaden med giltig syntetisk konfiguration signerade kvittensen. En giltig nyckel behöver bekräftas i de faktiska Vercel-miljöerna.

- **FV-GR-117.** En annons blev åter tillgänglig efter automatisk reservationsutgång och efter manuellt avslut av delvis undertecknat avtal. Båda vägarna passerade i Chromium. Den tidigare hyresrätten och sparade signaturer bevarades. Två överlappande PostgreSQL-sessioner verifierade en avslutspost och att en samtidig manuell spärr består. Produktionen hade inga bindande avtal, aktiva workflow-spärrar eller publika annonser vid den skrivskyddade förkontrollen. Se [återuthyrningsprovet](fv-gr-reletting-confirmed-end.md).
- **FV-GR-118.** Val av omslag använder befintlig jämförelse av bildordningen. En äldre flik avvisades i Chromium och det nya omslaget låg kvar för besökare. Ägaren kunde granska ordningen igen och välja ett annat omslag. Ett tappat svar efter sparning gav samma resultat efter omladdning. Se [omslagsprovet](fv-gr-listing-cover-order.md).
- **FV-GR-119.** Lokal konto­bekräftelse kunde växla värd under omdirigering och därmed tappa den nya sessionen i första hoppen. Relativ fortsättning använder samma värd och leder till den ursprungliga ansökan. En separat syntetisk besökare registrerade sig, loggade in via lösenord och fick exakt en ansökan sparad. Ingen extern mejlleverans ingick. Se [autentisering och approller](authentication-and-rbac.md).

Verifiera det sammanlagda uppföljningsarbetet på exakt slutrevision före release. Den nya framåtmigrationen för återställning efter avslutad signering är `20261203123200`.

## Fastighetsfoto och publicering den 9 december

En giltig JPEG på 9 486 242 byte skickades tidigare i sin helhet till
fastighetsformulärets Server Action. Next avvisade anropet innan
`updatePropertyAction` kunde validera filen. Webbläsaren visade ett generellt
fel om att åtgärden inte kunde bekräftas.

Fastighetsformuläret förbereder nu bilder före serveranropet. Webbläsaren
förminskar stödda bilder som överskrider servergränsen på 4 MiB. Servern
behåller sin validering av format, storlek och pixelantal. Annonsredigeraren
visar åtgärden **Publicera annons**.

I isolerad Chromium med PostgreSQL, Supabase Auth och Storage sparades samma
JPEG som 2 955 483 byte och avkodades på den publika fastighetssidan. Två
kompletta omgångar skapade fastighet, objekt och utkast via admin. Båda
verifierade att originalen av annonsbilderna sparades, att bilderna var
privata under utkastet och att besökare kunde öppna annonsen och bilderna
efter publicering. En omgång använde även den stora JPEG-filen som annonsbild
och bekräftade oförändrade originalbytes. De 16 berörda SQL-sviterna gick igenom.

Rättningen kräver ingen databasmigrering. Nästa steg är att verifiera PR:ns
CI och sedan den aktiva utrullningen innan ett produktionsutfall bekräftas.

## Första publicering i produktion den 9 december

Bildtestet på det riktiga Boxholmsutkastet passerade och testbilden togs bort.
Den första publiceringen avvisades med `23502` i `ListingPublication.id`.
Produktionsschemat saknade ID-standardvärdet från källschemat. Första
webbpubliceringen utelämnar ID och förlitar sig på det standardvärdet.
Läsningen efter felet bekräftade ett utkast, ett opublicerat objekt och noll
publiceringsposter.

`20261209091113_restore_listing_publication_id_default` återställer det
genererade ID:t utan att skriva om befintliga rader. Kör
`verify_listing_status_receipt.sql` och kontrollera den första publiceringen
via ordinarie adminformulär efter utrullning.

## Produktionsjämförelse av angränsande flöden den 9 december

På `602ef3110106c65faeb5cec187b316a477531db6` matchade
produktionsregistret alla 206 kanoniska migreringar. En jämförelse mot en ren
lokal återspelning fann 52 saknade UUID-standardvärden för obligatoriska
`id`-kolumner. Alla 1 028 förväntade kolumner och 353 förväntade
tabellconstraints fanns. Äldre extrakolumner och tabeller lämnades orörda.

Isolerade prov med produktionsavvikelsen träffade aktiva flöden för ansökan
och medsökande, signeringsunderlag, felanmälningssvar, arbetsorderfoto,
betalningsimport och synk. Webhookprovet gav noll leveransposter och tre
misslyckade jobb i stället för tre skapade leveransposter. Med en ren databas
passerade alla 84 SQL-sviter efter två tillämpningar av rättningen. Det
återställda kolumnschemat matchade det rena referensschemat.

Chromium på den lokala referensmiljön bekräftade gästfelanmälan och svar,
uthyrning från fastighet och bilder till ansökan, erbjudande, signering och
inflyttning, samt inbjudan och återförsök för intern omflyttning och
avflyttning. Signeringsmejlet fångades lokalt. Automatiska portalmejl var
fortfarande avstängda i produktion vid kontrollen.

`20261209101147_restore_legacy_record_id_defaults` återställer endast
saknade standardvärden på de observerade 52 tabellerna. Nästa steg är
granskning av PR:n, och sedan en ny skrivskyddad jämförelse när rättningen
har rullats ut. Ingen produktionsändring ingick i granskningen.

## Kvittens efter radering och angränsande kontroller den 9 december

Produktionsprovet av portalmejl använde den redan godkända testmottagaren.
Resend bekräftade sex mejl, inklusive publik felanmälan, statusuppdatering,
intresseanmälan, interna aviseringar och ett portalmeddelande. Supabase Auth
utfärdade en återställningslänk via befintlig SMTP. Mottagning av det mejlet
kräver verifiering i mottagarens inkorg. Produktionsdatabasen hade inga
bokföringsanslutningar. Kodens leverantörsregister och anslutningsformulär
stöder demokopplingen. Skarp synk kräver leverantörsval och en riktig adapter.

Vid lyckad radering renderade Next om detaljsidan innan den lokala
kvittensen visades. Samma beteende finns för annonsutkast, objekt och
fastighet. Åtgärderna navigerar nu till respektive översikt och visar
kvittensen där. Behörighets- och blockeringskontroller används före radering.
API-nyckelns användningstid tolkas genom den befintliga UTC-hjälparen.
Arbetsorderns knapp och val använder samma åtgärdstext.

Verifiera radering, avbruten radering, spärrat uthyrt objekt och verklig
rensning av fastighetsfoto i `scripts/e2e-operational-recovery.mjs`.
Verifiera API-telemetri i både Stockholmstid och UTC, samt att de fyra
GitHub-jobben avser exakt granskat PR-huvud före eventuell utrullning.
