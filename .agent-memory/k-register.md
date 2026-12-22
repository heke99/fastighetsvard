# FaddeBo – K-register

Bas 3b5f2ae. Släpp b0d0bec den 22 december 2026 kl. 10.38 UTC. Kod anger att ändringen ingår i versionen. Gästprov är ett delprov. Separata aktiveringar och kvarstående prov beskrivs i journalen. G kräver separat verifiering av staging, CI, merge, båda domäner och verksamhetsutfall. Streck betyder att bevis saknas. Inga K-fynd stängs enbart genom merge. Lokalt prov avser en riktad kontroll av rättningen. Delvis anger kvarvarande funktionskrav eller provkanal. Se [leveransjournalen](k-release.md) för omfattning och återgång.

| ID | Paket | Prioritet | Fynd | Lokalt | Staging | CI / PR | Produktion / tid |
|---|---|---|---|---|---|---|---|
| K78 | A1 | Släppkrav | Otydlig testkörning | [Lokalt prov](k-release.md) | – | #108, main 36f3f9d | [Kod](k-release.md) |
| K79 | A2 | Släppkrav | Kredit ser ut som betalningskrav | [Lokalt prov](k-finance.md) | SQL-belopp | #109 | [Kod](k-release.md) |
| K82 | A2 | Släppkrav | Rapport och export avser olika urval | [Lokalt prov](k-finance.md) | SQL · Rapporturval | #109 + #110 | [Kod](k-release.md) |
| K111 | A2 | Släppkrav | Systemhändelse tillskrivs sökanden | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K80 | A2 | Viktig | Skickad faktura ser betald ut | [Lokalt prov](k-finance.md) | – | #109 | [Kod](k-release.md) |
| K98 | A3 | Släppkrav | Inflyttningsutkast får fel version | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K107 | A3 | Släppkrav | Äldre visningsutkast skriver över ny tid | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K108 | A3 | Släppkrav | Gammalt svar stänger ny fråga | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K110 | A3 | Släppkrav | Ändrade villkor efter granskning | [Lokalt prov](k-rental.md) | SQL · Erbjudandevillkor | #110 | [Kod](k-release.md) |
| K21 | B1 | Släppkrav | Fel person via delad e-post | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K22 | B1 | Släppkrav | Två personer blir en | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K23 | B1 | Släppkrav | Ändrad matchning efter granskning | [Lokalt prov](k-import.md) | SQL · Omprövning | #110 | [Kod](k-release.md) |
| K44 | B1 | Släppkrav | Dubbelt externt kund-ID | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K53 | B1 | Släppkrav | Kund-API och CSV ger olika identitet | [Lokalt prov](k-db.md) | – | #110 | [Kod](k-release.md) |
| K90 | B1 | Släppkrav | Namnlika kunder vid matchning | [Lokalt prov](k-db.md) | – | #110 | [Kod](k-release.md) |
| K62 | B1 | Viktig | Olika kundsökningar | [Lokalt prov](k-db.md) | – | #110 | [Kod](k-release.md) |
| K91 | B1 | Viktig | Kund nummer 51 saknas | [Lokalt prov](k-db.md) | – | #110 | [Kod](k-release.md) |
| K05 | B2 | Släppkrav | Olika definitioner av boende | [Lokalt prov](k-db.md) | – | #110 | [Kod](k-release.md) |
| K30 | B2 | Släppkrav | Personlista och utskick räknar olika | [Lokalt prov](k-db.md) | – | #110 | [Kod](k-release.md) |
| K45 | B2 | Släppkrav | Bekräftat slutdatum ignoreras | [Lokalt prov](k-db.md) | – | #110 | [Kod](k-release.md) |
| K46 | B2 | Viktig | Framtida start ser signerad ut | [Lokalt prov](k-123.md) | SQL · återimport | #110 | [Kod](k-release.md) |
| K08 | B3 | Släppkrav | Behörigheter för utskick | [Delvis](k-db.md) | – | #110 | [Kod](k-release.md) |
| K36 | B3 | Släppkrav | Driftutskick och skyddade mottagare | [Delvis](k-db.md) | SQL · Personalskydd | #110 | [Kod](k-release.md) |
| K54 | B3 | Släppkrav | Skyddade personer ger falskt tomt resultat | [Lokalt prov](k-db.md) | – | #110 | [Kod](k-release.md) |
| K66 | B3 | Viktig | Försäljningsansvarigs erbjudanden | [Lokalt prov](k-66.md) | SQL · Överlämning | #110 | [Kod](k-release.md) |
| K27 | B4 | Viktig | Kontaktuppgift saknas efter import | [Lokalt prov](k-123.md) | SQL · återimport | #110 | [Kod](k-release.md) |
| K48 | B4 | Viktig | Fel kvittens vid nytt försök | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K49 | B4 | Viktig | Inaktuell inbjudningsstatus | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K50 | B4 | Viktig | Motsägande kontostatus | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K51 | B4 | Viktig | Gammal bekräftelse vid mejlbyte | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K55 | B4 | Viktig | Medhyresgästens e-post | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K56 | B4 | Viktig | Återkallad inbjudan blockerar adress | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K117 | B4 | Viktig | Kod visas vid annan mejladress | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K26 | C1 | Släppkrav | Skadade svenska tecken | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K24 | C1 | Viktig | Oanvända CSV-kolumner | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K25 | C1 | Viktig | Mappning försvinner | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K28 | C1 | Viktig | Ogiltig körning kan startas | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K60 | C1 | Viktig | Rättningsfil för stor | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K61 | C1 | Viktig | Apostrof i telefonnummer | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K01 | C2 | Släppkrav | Kontaktimport utan avtal | [Delvis](k-import.md) | SQL · Kontaktimport | #110 | [Kod](k-release.md) |
| K43 | C2 | Släppkrav | Återimport efter rättning | [Lokalt prov](k-123.md) | SQL · återimport | #110 + #111 | [Kod](k-release.md) |
| K29 | C2 | Viktig | Otydligt importavbrott | [Lokalt prov](k-import.md) | SQL · Jobbkontroller | #110 | [Kod](k-release.md) |
| K47 | C2 | Viktig | Äldre importjobb försvinner | [Lokalt prov](k-import.md) | SQL · Jobbkontroller | #110 | [Kod](k-release.md) |
| K02 | C3 | Släppkrav | Saknat objekt | [Lokalt prov](k-db.md) | – | #110 | [Kod](k-release.md) |
| K03 | C3 | Släppkrav | Samma objektnummer på två fastigheter | [Delvis](k-db.md) | – | #110 | [Kod](k-release.md) |
| K04 | C3 | Släppkrav | Flera parter på ett avtal | [Lokalt prov](k-db.md) | SQL · Avtalsgrupp | #110 | [Kod](k-release.md) |
| K39 | C3 | Släppkrav | Import blockerar lämnat erbjudande | [Lokalt prov](k-db.md) | – | #110 | [Kod](k-release.md) |
| K40 | C3 | Släppkrav | Annons och ansökan efter import | [Lokalt prov](k-db.md) | – | #110 | [Kod](k-release.md) |
| K41 | C3 | Släppkrav | Olika avtalsvillkor | [Lokalt prov](k-db.md) | – | #110 | [Kod](k-release.md) |
| K42 | C3 | Släppkrav | Avtalsnummer fastnar | [Lokalt prov](k-db.md) | – | #110 | [Kod](k-release.md) |
| K06 | D1 | Släppkrav | Kontakt utan konto | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | [Kod](k-release.md) |
| K09 | D1 | Släppkrav | Fastighetsfilter | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | [Kod](k-release.md) |
| K14 | D1 | Släppkrav | Inställningar för kanaler | [Lokalt prov](k-email.md) | – | #110 | [Kod](k-release.md) |
| K31 | D1 | Släppkrav | Överskattad räckvidd | [Lokalt prov](k-email.md) | – | #110 | [Kod](k-release.md) |
| K52 | D1 | Släppkrav | Villkor ändras i kön | [Delvis](k-email.md) | SQL · Omprövning av urval | #110 | [Kod](k-release.md) |
| K10 | D1 | Viktig | Urval från en import | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | [Kod](k-release.md) |
| K11 | D1 | Viktig | Markera flera kunder | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | [Kod](k-release.md) |
| K07 | D2 | Släppkrav | Massmejl med eget innehåll | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | [Kod](k-release.md) |
| K33 | D2 | Släppkrav | Portalavisering ersätter direktmejl | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | [Kod](k-release.md) |
| K57 | D2 | Släppkrav | Länk öppnar fel boende | [Delvis](k-email.md) | – | #110 | [Kod](k-release.md) |
| K12 | D2 | Viktig | E-postknapp på personkortet | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | [Kod](k-release.md) |
| K15 | D3 | Släppkrav | Kapacitet för mejl | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | [Kod](k-release.md) |
| K35 | D3 | Släppkrav | Långsam kö och oklara leveransförsök | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | [Kod](k-release.md) |
| K13 | D4 | Släppkrav | Leveranshistorik | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | [Kod](k-release.md) |
| K34 | D4 | Släppkrav | Resend-ID och leveranshändelser | [Delvis](k-email.md) | – | #110 | [Kod](k-release.md) |
| K32 | D4 | Viktig | Historiska mottagarsiffror ändras | [Lokalt prov](k-email.md) | SQL · Mottagarhistorik | #110 | [Kod](k-release.md) |
| K112 | D4 | Viktig | Återkallat erbjudande saknar mejl | [Lokalt prov](k-112.md) | SQL · Erbjudandekvittenser | #110 | [Kod](k-release.md) |
| K70 | E1 | Viktig | Pågående och avslutad samtidigt | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K109 | E1 | Viktig | Besvarad fråga ser öppen ut | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K104 | E2 | Släppkrav | Kö fördelas inte vid återpublicering | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K105 | E2 | Viktig | Köplats vid återkallad ansökan | [Lokalt prov](k-105.md) | SQL · Visningsval | #110 | [Kod](k-release.md) |
| K106 | E2 | Viktig | Dubbelbokning vid flyttad visning | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K93 | E3 | Släppkrav | Bokning efter avtalsslut | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K94 | E3 | Släppkrav | Inflyttning efter utgånget avtal | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K96 | E3 | Släppkrav | Bokad besiktning efter avflyttning | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K65 | E3 | Viktig | Besiktningsmannen saknar arbetsväg | [Lokalt prov](k-65.md) | SQL · Besiktningar | #110 | [Kod](k-release.md) |
| K95 | E3 | Viktig | Försenad enligt fel datum | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K97 | E3 | Viktig | Besiktningar i fel ordning | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K99 | E3 | Viktig | Osparad besiktningstid försvinner | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K116 | E3 | Viktig | Fel minsta slutdag vid omflyttning | [Lokalt prov](k-rental.md) | – | #110 | [Kod](k-release.md) |
| K100 | E4 | Släppkrav | Svar på avslutat ärende missas | [Lokalt prov](k-100.md) | – | #110 | [Kod](k-release.md) |
| K72 | E4 | Viktig | Arbetsorder räknas olika | [Lokalt prov](k-media.md) | – | #110 | [Kod](k-release.md) |
| K101 | E4 | Viktig | För tidig läsmarkering | [Lokalt prov](k-media.md) | – | #110 | [Kod](k-release.md) |
| K17 | F1 | Viktig | Hitta omflyttningar | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K67 | F1 | Viktig | Intresseanmälningar leder fel | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K16 | F1 | Förbättring | Svårtolkad kompakt meny | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K18 | F1 | Förbättring | Tekniska val i huvudmenyn | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K37 | F1 | Förbättring | Många sidoflikar | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K68 | F1 | Förbättring | Sök utan sökbara kategorier | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K69 | F1 | Förbättring | Tomma inställningar | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K92 | F1 | Förbättring | Otydlig sökväg i menyn | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K73 | F2 | Viktig | Statusbyte rensar andra filter | [Lokalt prov](k-media.md) | – | #110 | [Kod](k-release.md) |
| K74 | F2 | Viktig | Gästens filter försvinner vid inloggning | [Lokalt prov](k-ui.md) | – | #110 | [Gästprov](k-release.md) |
| K75 | F2 | Viktig | Ändrad sökning visas som sparad | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K81 | F2 | Viktig | Objektfilter ligger kvar | [Lokalt prov](k-77.md) | – | #110 | [Kod](k-release.md) |
| K83 | F2 | Viktig | Fakturastatus efter bakåtknapp | [Lokalt prov](k-finance.md) | – | #109 | [Kod](k-release.md) |
| K84 | F2 | Viktig | Månad kvar utan år | [Lokalt prov](k-finance.md) | – | #109 | [Kod](k-release.md) |
| K87 | F2 | Viktig | Dokumenttyp kvar efter rensning | [Lokalt prov](k-77.md) | – | #110 | [Kod](k-release.md) |
| K89 | F2 | Viktig | Entreprenörens månadsväljare | [Lokalt prov](k-media.md) | – | #110 | [Kod](k-release.md) |
| K76 | F2 | Förbättring | Hyresbelopp med tre decimaler | [Lokalt prov](k-ui.md) | – | #110 | [Gästprov](k-release.md) |
| K113 | F3 | Släppkrav | Nästa sida låses i jämförelsen | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K85 | F3 | Viktig | PDF-knapp räknar dolda val | [Lokalt prov](k-finance.md) | – | #109 | [Kod](k-release.md) |
| K114 | F3 | Viktig | Jämförelse visar fel personer | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K115 | F3 | Viktig | Identiska ansökningsalternativ | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K58 | F4 | Viktig | Fel tomtext efter läsning | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K59 | F4 | Viktig | Olästräknare öppnar fel flik | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K63 | F4 | Viktig | Personkort tappar lista | [Lokalt prov](k-77.md) | – | #110 | [Kod](k-release.md) |
| K71 | F4 | Viktig | Förlorat utkast vid konflikt | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K86 | F4 | Viktig | Tillbaka från faktura | [Lokalt prov](k-finance.md) | – | #109 | [Kod](k-release.md) |
| K88 | F4 | Viktig | Två motstridiga tomtexter | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K102 | F4 | Förbättring | Tappad sida i felanmälningar | [Lokalt prov](k-media.md) | – | #110 | [Kod](k-release.md) |
| K103 | F4 | Förbättring | Dagens uppdrag tappar urval | [Lokalt prov](k-media.md) | – | #110 | [Kod](k-release.md) |
| K118 | F4 | Förbättring | Förlorad väg till ansökan | [Lokalt prov](k-77.md) | – | #110 | [Kod](k-release.md) |
| K19 | F5 | Viktig | Överlastat personregister | [Lokalt prov](k-77.md) | – | #110 | [Kod](k-release.md) |
| K20 | F5 | Viktig | Portalens navigation | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K38 | F5 | Viktig | Portalmenyn på mobil | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K64 | F5 | Viktig | Personlista kräver sidledsrullning | [Lokalt prov](k-77.md) | – | #110 | [Kod](k-release.md) |
| K77 | F5 | Viktig | Sidhuvudet täcker direktlänkar | [Lokalt prov](k-77.md) | – | #110 + #111 | [Kod](k-release.md) |
| K119 | F5 | Förbättring | Dagsuppdrag långt ned på mobil | [Lokalt prov](k-media.md) | – | #110 | [Kod](k-release.md) |
| K120 | B1 | Släppkrav | Avtal på skyddad eller anonymiserad kund | [Lokalt prov](k-db.md) | SQL · Kundmatchning | #110 | [Kod](k-release.md) |
| K121 | F3 | Viktig | Otydligt besked vid utebliven ZIP-fil | [Lokalt prov](k-finance.md) | – | #109 | [Kod](k-release.md) |
| K122 | B1 | Släppkrav | Ekonomisynk kopplar kund via enbart mejl | [Lokalt prov](k-qa.md) | – | #110 | [Kod](k-release.md) |
| K123 | C2 | Viktig | Omprövning och slutresultat visas samtidigt | [Lokalt prov](k-123.md) | SQL · kvittenser | #111 | [Kod](k-release.md) |
