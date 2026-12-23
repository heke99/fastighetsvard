# Prestanda den 23 december 2026

Utgångspunkt är main 922ea41 och den då publicerade webbversionen 771b5d0. Den första anonyma mobilladdningen av startsidan överförde 583 274 byte i Chromium vid 390 × 844 och pixeltäthet 2. Fyra försök att ta bort ett sökfilter gav fyra nya dokument. Webbprovet kördes via proxy och beskriver inte alla besökare.

1. Sökningens filter, sortering och sidbyte delar vänteläge. Länkarna går att följa utan JavaScript. Favoriter samordnar uppdateringar och sparade sökningar kontrollerar ändringar privat när fliken visas. Kör scripts/e2e-search-performance.mjs efter produktionsbygge med E2E_BASE_URL. Kontrollera även gästlänkar och snabba upprepade sökningar.
2. Startsidan strömmar annonser efter rubrik och sökfält. Tre listfrågor räcker eftersom de tre senaste bostäderna och lokalerna alltid ingår i de två kategoriernas första sex respektive tre före dubblettrensning. Ingen delad cache för besökare, annonser eller behörigheter. Toppbilder får innehållsbaserade filnamn. De fyra mobilbilderna och ikonen är 191 919 byte före HTTP i det lokala bygget. Gränsen är 250 000. Originalikonen ligger i public/brand/icon-512.png.
3. [Adminräknare](perf-dashboard.md) använder migrering 20261223170000. Menyn väntar endast med berörda länkar. Importhistorik och valt jobb läses samtidigt efter behörighetskontroll. Lokalt test täcker pausade jobb på sida två och separat felhantering.
4. Mina sidor återanvänder olästantal under samma begäran och hämtar utdrag med exakt antal. Test för layout och översiktsdata går från tio till sju direkta tabellanrop i den uppmätta delen. Genvägar visas oberoende av avtalslistan. Migrering 20261223170100 läser endast signeringsstatus för högst 100 unika avtal per anrop med befintliga partsregler. Enskild läsning och signering kontrollerar fortfarande underlaget på nytt.

Lokalt produktionsbygge med Chromium gav noll dokumentomladdningar vid tio omgångar och väntemarkeringen uppdaterades efter 1–9 ms i DOM. Även historik, tangentbord, två samtidiga sökningar och återställning klarade provet. De tolv publika sidorna och åtta tidigare bildadresser svarade korrekt.

Återuppta vid leveranskontrollen på kandidatens SHA. Kontrollera alla fyra CI-jobb, båda SQL-filerna i ordning, funktionsrättigheter och 258 versioner före publicering. Verifiera båda domänernas SHA, kör gästproven igen och jämför samma mätmetod. Vid regression kan tidigare webbversion återställas med båda tillagda läsfunktionerna kvar. Inga kundposter ska ändras. Den här anteckningen intygar inte produktionsstatus eller inloggade svarstider.

Den separata behörighetskontrollen verify_grants_and_guards.sql upptäckte att den nya statusfunktionen saknades i dess lista. Den kontrollerar nu även att just text[]-signaturen använder STABLE SECURITY INVOKER. Båda behörighetssviterna och de två berörda funktionsproven passerade i samma lokala transaktion med återställning.

## Mobil sidfot

Vid fem kalla anonyma besök per sida på 771b5d0 var medianen av uppmätta layoutförskjutningar 0,496 på startsidan och 0,466 på bostadssökningen. Chromium identifierade sidfoten som flyttade från y=425 till utanför vyn. Den publika väntesidan reserverar nu minst en skärmhöjd. Den färdiga sidans layout och andra arbetsytor är oförändrade. Webbläsarprovet kontrollerar att sidfoten inte flyttas under laddningen av båda sidorna. Kontrollera efter publicering med fem likadana besök per sida i 390 × 844 och pixeltäthet 2.
