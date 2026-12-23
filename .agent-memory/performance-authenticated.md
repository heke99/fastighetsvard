# Inloggade översikter

Fem omladdningar per roll via ordinarie inloggning på www.faddebo.se, f2ed383, Chromium 390 × 844 i molnmiljön. Två nyupplagda syntetiska konton i det isolerade bolaget, inga kundkonton eller utskick. Efteråt verifierades två inaktiva konton utan roller och sessioner, med inloggningsspärr. Tid från navigering tills rubrik och översiktsinnehåll syntes hade median 1 321 ms i admin och 1 152 ms på Mina sidor för en sökande utan avtal. Nätverket påverkar dessa prov.

Admin hämtar nu endast id och namn i fastighetsväljaren. Vid fullständig första sida undviks en extra tom läsning. Antalet rader jämförs med exakt antal på första sidan så en lägre servergräns fortfarande fungerar. Portalens kontraktshistorik för menyn ligger i en separat Suspense-gräns efter kontroll av session, roll och aktivt boende. Inga behörighetsändringar eller migreringar behövs.

22 riktade tester samt typkontroll passerade lokalt. Följ upp efter main och CI genom samma webbläsarprov med nya isolerade konton. Kontrollera åter spärrar och frånvaro av roller och sessioner. Vid regression kan f2ed383 återställas.
