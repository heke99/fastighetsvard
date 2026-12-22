# Leveransjournal för K-serien

Läs k-register.md med respektive länkad provjournal. Ursprunglig bas 3b5f2ae. Ursprungliga 119 ID i 23 paket och tre nya. 95 har lokal riktad provning av rättningen. 20 är delvis genomförda och sju har kod med kvarstående omprov. Ingen är stängd på produktionsbevis.

## Versionskontroll

- K78. Node 22.16.0 med npm 10.9.2 kör tio Node-prov och Vitest separat. #108 c6a14d3 mergad till 36f3f9d, [main CI](https://github.com/heke99/fastighetsvard/actions/runs/50936803254) grön i alla fyra jobb. Produktionsbygget är READY. Domänerna pekade vid senaste kontroll på 3b5f2ae.
- [#109](https://github.com/heke99/fastighetsvard/pull/109) e346fd0 har fyra godkända jobb. K82 får full detaljkontroll först med #110.
- [#110](https://github.com/heke99/fastighetsvard/pull/110). 3d4aae7 med 242 migreringar godkändes i CI. Kontrollera alltid senaste huvudrevisionen 3ef95de eller senare i samtliga jobb. Gör ingen automatisk omkörning av migreringarna.

## Lokal provning

3ef95de installerades på isolerad Supabase från tom instans med 250 migreringar. Alla 97 SQL-sviter passerade med ON_ERROR_STOP. Produktionsbygge, publika sidprov och e2e-auth nådde alla 13 standardroller inklusive besiktningsman, försäljning och uthyrare. De inloggade resorna omfattade återställning, import, uppladdning av tio bilder, ansökan, godkännande, signering med simulerad leverans och avflyttning. Vitest gav 1 832 godkända och åtta miljöstyrda prov som kördes separat enligt k-qa.md. K65, K66, K100, K105 och K112 följer användarens beslut. Äldre öppna beslut i respektive spår ersätts av de numrerade journalerna. Endast simulerade mejl, inga externa utskick.

## Staging och återgång

Vid basen stämde 221 versioner och namn i båda miljöerna. Skrivskyddat prov av invoice_overdue_balance gav 0 för kredit, makulerad och slutbetald samt 875 för delbetald. Rapport-RPC nekade direktåtkomst för authenticated. På release-verification-20261127 matchade 26 nya migreringar t.o.m. sales_offer_handoff de exakta Git-filerna med SHA-256. Supabase har genererat andra versionsnummer. Kontrollera version, namn och SQL före synkning. Återställ aldrig grenen. Kontrollera de tre återstående filerna och anropens kompatibilitet före merge.

Håll kontaktimport, avtalsgrupper och simulerad utkorg avstängda tills rollprov och mottagarbeslut är klara. Pausa avtalsimport med FADDEBO_CONTRACT_IMPORT_PAUSED. Behåll gamla jobb, kontrakt och kvittenser. Stoppa berörd synk och äldre erbjudande-, återkallelse- och kompletteringsskrivningar under övergången. Gamla funktionssignaturer kan avvisas. Vid fel återgå till kompatibel app, gör korrigering framåt och kontrollera kö och utfall före återförsök. Inga ändringar av befintliga kunduppgifter. Efter verkligt släpp återstår 1 timmes, 24 timmars och 7 dagars uppföljning.

## Senaste kontroll

[CI 50941325081](https://github.com/heke99/fastighetsvard/actions/runs/50941325081) godkände verify, database, security och e2e på 3ef95de20597059fe2360241765bcb4b6d8c20df. Koden ligger på fix/k-integrated. Journalen ligger separat på docs/k-release-evidence för att behålla det testade kodhuvudet.

Automatisk godkännandegranskning stoppade tenant_import_controls i staging och Vercel-promoveringen av 36f3f9d. Kontrollera nytt godkännande innan dessa moment. Ingen ändring av produktionens schema eller domäner. Staging har 247 registrerade migreringar, produktion 221. Efter godkännande återstår 460, 480 och 481 i staging. Stäm av samtliga 29 SQL-filer med respektive versionsnummer och lagrad text. Verifiera verkligt inloggade flöden inklusive aktuella rollbeslut innan produktionsmigrering. En godkänd CI-status ersätter inte dessa prov.
