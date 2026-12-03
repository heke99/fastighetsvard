# Ansökan från en publicerad annons

| Fynd | Rättning | Lokalt verifierat |
| --- | --- | --- |
| FV-GR-126 | Ansökningssidan använder den kanoniska sessionskontrollen med felgräns vid driftavbrott. Båda sändningsåtgärderna ger olika besked för driftavbrott och utgången session. Formulären behåller svaren i den öppna fliken. | Syntetiskt sessionsfel och utloggning i lokal Vitest. Ingen skrivning vid något av fallen. Ett utloggat besök returnerar till samma ansökningsväg efter inloggning. |
| FV-GR-127 | Annonssidan och ansökningssidan använder ID:t från den inloggade sökandens databassökning för att länka direkt till den egna ansökan. Mina ansökningar använder sin befintliga sidindelning. | Serverrenderade sidor med en tidigare syntetisk ansökan visar samma exakta detaljlänk. Gästbesök gör inget uppslag efter ansökan. |
| FV-GR-128 | Det synliga inkomstfältet och serveråtgärden delar maxgränsen 100 000 000 kr som redan används av ansökningskommandot i PostgreSQL. | Högsta giltiga belopp skickades till kommandot. Ett öre därutöver gav fältfel före skrivning. Den serverrenderade kontrollen visade samma maxvärde. |

Fem riktade Vitest-sviter passerade med 56 prov och typkontrollen passerade. Appändringen kräver den framåtriktade databasmigrationen som introducerar `current_person_active_application_id(text)` och ett rollinventarium för RPC:n. Installera migrationen före appbyggets utrullning. Behörighetsprov med riktiga approller i en syntetisk databas samt webbläsarprov för samlad revision följer med releaseverifieringen.
