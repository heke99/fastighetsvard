# FaddeBo · 23 godkända produktionsprov och K20 provat i två delar

## Aktivering

Båda domänerna pekar på Vercel `dpl_FeaR2qtvgxhMRujb8mCCDg2BZJWK` med [main 116c318](https://github.com/heke99/fastighetsvard/commit/116c318f003b645415fe0559a37a32064a8ab199). [CI](https://github.com/heke99/fastighetsvard/actions/runs/51071179375) passerade. FADDEBO_CONTACT_IMPORT_ENABLED och MAINTENANCE_FOLLOW_UP_ENABLED är true i Production. Tolv skyddade adresser behöll returadressen vid omdirigering till inloggningen.

- Kontaktimport. En operatör med kontakträtt kunde granska tio nya kontakter i produktion. I staging gav två försök med samma fil en grupp, tio personer och inga avtal.
- Återöppning. På en stängd felanmälan i produktion visades Begär återöppning efter att Problemet kvarstår valts. I staging skapade dubbelklick en begäran och den boende såg förvaltarens svar. Inga skarpa utskick eller sparade importer och inga skickade återöppningsbegäranden i produktionsprovet.
- Slutkontroll. Ett ordinarie bolag, en förvaltare, två behöriga kontaktoperatörer och noll väntande återöppningar. Produktionsproven använde ett separat tillfälligt testbolag. Samtliga 8 + 3 Auth-konton raderades. Noll testbolag, profiler, utskickshändelser eller revisionshändelser kvar i produktion för testet. Staging behåller anonymiserade kontoreferenser och revisionshistorik.
- Första provet läste arbetsorderns adress innan listvyn var klar. Efter väntan på listan passerade K103 inklusive sida två, samtliga filter och kalenderdatum. K38 passerade med sökandekonto. Det första försöket för K20 och K38 saknade avslutat avtal och kunde inte visa Boendehistorik.
- K20. [Provlogg och slutkontroll](k-128-proofs/k20-result.txt). Produktionens current_active_tenancy_summary och current_person_contract_catalog gav rätt avtal för tre isolerade syntetiska roller. Transaktionen återställdes. Med dessa resultat beräknades menyvalen från samma layoutkod som på main. Den publicerade menyn på www.faddebo.se provades sedan med ett tillfälligt sökandekonto. För tre boendefall ersatte [webbläsarprovet](https://github.com/heke99/fastighetsvard/blob/8de47b3/scripts/qa-live.mjs) endast menykomponentens tre visningsvärden lokalt. Sökandevyn kördes oförändrad. Alla fyra vyer passerade vid 320, 375, 768, 1024, 1280 och 1440 px. Rubriker, ordning, boendelänk, bredd, mobilmeny, Escape, fokus och snabblänkar kontrollerades. Testkontot och testbolaget raderades. Inga testavtal sparades. Testet täcker inte serverns överföring av boendestatus till en verklig boendes webbläsare eller åtkomst till avtalsinnehåll.

## Inloggade prov

| Fynd | Område | Prov | Produktionsstatus |
|---|---|---|---|
| K25 | Mappning försvinner | Ändra mappning, granska filen och gå tillbaka. Kontrollera alla val. | Godkänt på faddebo.se |
| K60 | Rättningsfil för stor | Ladda ner samtliga delar av rättningsfilen och läs in dem igen utan radförlust. | Godkänt på faddebo.se |
| K16 | Svårtolkad kompakt meny | Fäll ihop adminmenyn och kontrollera namn och aktiv länk med tangentbord. | Godkänt på faddebo.se |
| K18 | Tekniska val i huvudmenyn | Kontrollera att tekniska val ligger i rätt menygrupp för behörig personal. | Godkänt på faddebo.se |
| K37 | Många sidoflikar | Öppna och stäng menygrupper på mobil utan att tappa aktuell sida. | Godkänt på faddebo.se |
| K67 | Intresseanmälningar leder fel | Kontrollera länken till intresseanmälningar med och utan bolagsansvar. | Godkänt på faddebo.se |
| K68 | Sök utan sökbara kategorier | Prova sökningen med och utan tillgång till sökbara kategorier. | Godkänt på faddebo.se |
| K69 | Tomma inställningar | Kontrollera att roller utan inställningar slipper en tom inställningsvy. | Godkänt på faddebo.se |
| K92 | Otydlig sökväg i menyn | Öppna en undersida och följ brödsmulorna tillbaka. | Godkänt på faddebo.se |
| K128 | Kontaktimport visas som personkort och länkar till otillgänglig import | Kontrollera Kontaktimport och returlänkar med enbart kontakträtt. | Godkänt på faddebo.se |
| K73 | Statusbyte rensar andra filter | Byt orderstatus och kontrollera att övriga filter ligger kvar. | Godkänt på faddebo.se |
| K81 | Objektfilter ligger kvar | Rensa objektfilter och gör en ny sökning utan tidigare objektnummer. | Godkänt på faddebo.se |
| K103 | Dagens uppdrag tappar urval | Öppna dagens uppdrag och gå tillbaka till samma urval. | Godkänt på faddebo.se |
| K119 | Dagsuppdrag långt ned på mobil | Följ länken till dagordningen på mobil och kontrollera fokus. | Godkänt på faddebo.se |
| K121 | Otydligt besked vid utebliven ZIP-fil | Kontrollera felbesked och oförändrat urval vid saknad syntetisk PDF utan ofullständig ZIP. | Godkänt på faddebo.se |
| K113 | Nästa sida låses i jämförelsen | Jämför ansökningar och gå till nästa resultatsida. | Godkänt på faddebo.se |
| K114 | Jämförelse visar fel personer | Byt urval och kontrollera att jämförelsen visar de nya personerna. | Godkänt på faddebo.se |
| K115 | Identiska ansökningsalternativ | Skilj två syntetiska sökande med identiska namn åt via referensen. | Godkänt på faddebo.se |
| K19 | Överlastat personregister | Kontrollera personregistrets läsbarhet med långa namn och adresser. | Godkänt på faddebo.se |
| K63 | Personkort tappar lista | Öppna personkort på sida två och återgå till rätt filter, sida och rad. | Godkänt på faddebo.se |
| K64 | Personlista kräver sidledsrullning | Kontrollera sidledsrullning från 320 till 1440 pixlar. | Godkänt på faddebo.se |
| K20 | Portalens navigation | Kontrollera portalens navigering med olika boendestatus. | Separata databas- och menyprov godkända. Sammanhängande boendeprov i produktion återstår. |
| K38 | Portalmenyn på mobil | Öppna mobilmenyn med tangentbord och kontrollera fokus efter Escape. | Godkänt på faddebo.se med sökandekonto |
| K77 | Sidhuvudet täcker direktlänkar | Följ ankarlänkar och kontrollera att sidhuvudet inte täcker målet. | Godkänt på faddebo.se |

## Återgång

Om återöppning måste pausas, stäng av MAINTENANCE_FOLLOW_UP_ENABLED i Vercel Production och bygg om main. För omedelbar återgång vid samma kodversion finns `dpl_BNvZxAR67knS1bnrTecK71mWbggZ` med endast kontaktimport. För båda avstängda finns `dpl_4A1fzbFypfpCjWaBHzNmYhrvQj6U`. Synkronisera också produktionsflaggorna före nästa bygge. Kontrollera båda domänerna, sparade grupper och öppna förfrågningar. Bevara historik och befintliga data.
