# FaddeBo · Oberoende slutgranskning 22 december 2026

[Senare produktionsprov och aktuell fördelning av underlag för alla 132 fynd](k-132-production.md)

[Granskningsmatris K01–K128](k-matrix.md) · [Grundorsaker, reproduktion och regressionstester K129–K132](k-final-review.md) · [SQL-protokoll](k-128-proofs/final-sql.txt)

Tre separata granskningar täckte 119 ursprungliga fynd och nio tidigare följdfynd. Fyra ytterligare fel bekräftades. [PR 114](https://github.com/heke99/fastighetsvard/pull/114) rättar samtliga fyra. [CI för PR](https://github.com/heke99/fastighetsvard/actions/runs/51130525510) och [CI för main](https://github.com/heke99/fastighetsvard/actions/runs/51134387995) avser samma filträd.

## Kontrollernas omfattning

- Lokalt passerade 1 858 testfall i 196 filer, 10 Node-kontroller, typkontroll, lint, produktionsbygge, riktade webbläsarprov för import och läskvittenser samt 109 SQL-sviter och 11 kompletterande databasprov. Det lokala bygget behövde miljöns proxy för att hämta bilder.
- I produktion kördes 43 SQL-sviter med återställda transaktioner samt tre avgränsade sviter. En svit kan beröra flera fynd. Databasreglerna är oförändrade i denna version.
- För K45 nekade den automatiska godkännandegranskningen det fullständiga provet eftersom det omfattade en global avstämning av reservationer. Det avgränsade överlappsprovet passerade. För K29 uteslöts global rensning och för K06, K35 och K124 uteslöts volymprovet med 2 000 mottagare i produktion. De fullständiga sviterna kördes lokalt.
- Matrisens ursprungliga underlag omfattar 101 databasdelprov, 24 inloggade fynd, två publika webbprov och ett CI-fynd. Kompletterande prov anges separat. Avgränsade kontroller bevisar de testade egenskaperna. De visar inte att alla 132 flöden körts från början till slut i produktion. Inga kundkonton användes. Mejl provades genom simulering. Verklig leverans och externa ekonomisystem ingick inte.

## Produktion på 569d60e

Den 22 december 2026 kontrollerades båda domänerna före och efter de inloggade proven. faddebo.se och www.faddebo.se pekade på Vercel dpl_HJjxbACFgADEFKkNAcL1efpQEAhA från [569d60e](https://github.com/heke99/fastighetsvard/commit/569d60e479101394523ce92453f8f8cafa98df04). Alla fyra CI-jobb passerade på både PR och main. 255 av 255 migreringar var tillämpade.

| Fynd | Produktionsprov | Resultat |
|---|---|---|
| K129 | Förhandsgranska en felaktig CSV på 750 000 byte, hämta rättningsfil och läs in den igen | Godkänt. 749 983 byte efter export och exakt återläsning. |
| K130 | Öppna import som handläggare utan läsrätt till registret och följ returlänken | Godkänt. Ingen registerlänk och fungerande retur till översikten. |
| K131 | Låt sidhuvudet täcka en del av texten och rulla sedan fram hela | Godkänt. Noll kvittenser innan hela texten syntes och därefter en lyckad kvittens. |
| K132 | Ladda ned och återimportera citerade namn och telefonnummer | Godkänt. Blanksteg och fältvärden bevarades exakt. |

[Protokoll från produktion](k-128-proofs/final-web.txt) omfattar 36 godkända inloggade prov med tio tillfälliga konton, 12 publika sidor, åtta bildvarianter, sex skärmbredder och 12 omdirigeringar med returadress. K121 gav avsiktligt HTTP 502 för en saknad syntetisk PDF. Felmeddelandet visades och urvalet bevarades. Testkoden kördes separat på [8a3cb62](https://github.com/heke99/fastighetsvard/commit/8a3cb62081e62eb284db1b9c834e6759c76c4aa3) och avvecklades därefter.

Kontaktimport och återöppning var aktiva. K01 nådde förhandsgranskning med tio nya kontakter och K100 nådde knappen för begäran. Ingen ny kontakt sparades och ingen begäran skickades i webbprovet. För K20 och K38 upprepades sökandeprovet. [Tidigare 18 prov av boendestatus](k-128-proofs/k20-live.txt) gäller 116c318. Det äldre isolerade K20-bolaget finns kvar med tre inaktiva avtal och noll användarprofiler. Inga nya avtal skapades. Samtliga tio nya konton och det tillfälliga bolaget togs bort. Efterkontrollen gav noll i samtliga kontrollerade kategorier för det nya provet.

Vercels 24-timmarskontroll rapporterade inga körfel. Inga importjobb, väntande återöppningar, oavslutade köhändelser eller permanent felande köposter återstod. De tio avslutade köhändelserna var oförändrade. Köstatus bekräftar inte leverans till inkorg.

## Återgång

Vid en regression kan föregående Vercel-version dpl_FeaR2qtvgxhMRujb8mCCDg2BZJWK för 116c318 återställas. Kontrollera båda domänerna och upprepa de berörda proven. Släppet ändrade varken migreringar eller funktionsflaggor.
