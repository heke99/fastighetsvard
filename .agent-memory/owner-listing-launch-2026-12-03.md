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
