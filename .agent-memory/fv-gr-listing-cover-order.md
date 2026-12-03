# FV-GR-118 · Omslagsbild från en äldre annonsflik

På `759c49f06efd23938a9c7e664afd5bc0b4213c23` öppnade två ägarflikar
samma publicerade annons med tre bilder. Första fliken ändrade omslaget. Den
äldre fliken kunde sedan ersätta den nyss sparade bilden utan varning. Ändringen
syntes på bostadskortet, fastighetens annonskort och annonsens detaljsida.

Knappen **Gör till omslag** skickar den granskade listan och den önskade
ordningen via samma serveråtgärd som flyttknapparna. `reorder_listing_media`
matchar ordningen under lås, kontrollerar organisation och aktiv aktör, sparar
ändringen och skriver revisionshändelsen. Serveråtgärden kontrollerar aktörens
fastighetsbehörighet. En föråldrad flik får ett fokuserat felmeddelande och kan
göra ett nytt val efter omladdning. Inloggningsfel kan återställas i en separat
flik. Ändringen kan levereras med nuvarande databasschema.

## Verifiering

- Med syntetisk ägarroll, anonymt Chromium och lokal Supabase behölls det nyare
  omslaget vid konflikt på bostadskort, fastighetens annonskort och i galleriet.
  Ett avsiktligt nytt val efter omladdning sparades och visades. När svaret på
  den ändringen tappades efter databassparning förklarade formuläret att
  sparningen behövde bekräftas. Omladdning visade rätt omslag och databasen hade
  två revisionshändelser för de två godkända ändringarna.
- Fastighetens ersatta foto visade nya bytes i kort och detalj. Tidigare
  foto-ID svarade 404 och städning köades. När fastigheten doldes upphörde
  åtkomsten till fastighetsfotot. En separat redan publicerad annons och dess
  bilder förblev publika. Återpublicering visade fastighetens aktuella foto.
  När en publicerad annonsbild togs bort upphörde originalet och redan laddade
  bildvarianter att svara.
- 111 riktade enhetstester, typkontroll, lint och sex SQL-sviter för media,
  behörighet och publicering passerade lokalt. Det bestående tvåfliksprovet
  finns i `verifyListingCreationJourney` i `scripts/e2e-operational-recovery.mjs`.

## Uppföljning av två ändringar i samma flik

Ett riktat prov på PR #96:s lokala produktionsbuild visade att
**Flytta** kunde följas av ett klick på **Gör till omslag** innan den nya
ordningen renderats. Med nästa RSC-svar fördröjt var det nya omslaget sparat i
PostgreSQL medan den gamla bilden fortfarande var markerad och knappen var
aktiv. Bildordningsknapparna väntar nu också medan React uppdaterar sidan.
Samma fördröjning höll knapparna inaktiva. Efter uppdatering gick nästa
omslagsval att spara och det syntes på de publika korten och detaljsidan.
Det bestående webbläsarprovet väntar på att admin visar det nya omslaget före
nästa klick och jämför därefter bilden som valdes med den sparade bilden.

Fortsätt med integrerad releasekontroll på exakt revisionshuvud. Dessa prov
kördes med syntetiska roller och objekt i lokal miljö.
