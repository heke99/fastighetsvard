# FaddeBo – K-register

Bas 3b5f2ae. G kräver separat verifiering av staging, CI, merge, båda domäner och verksamhetsutfall. Streck betyder att bevis saknas. Inga K-fynd stängs enbart genom merge. Lokalt prov avser en riktad kontroll av rättningen. Delvis anger kvarvarande funktionskrav eller provkanal. Se [leveransjournalen](k-release.md) för omfattning och återgång.

| ID | Paket | Prioritet | Fynd | Lokalt | Staging | CI / PR | Produktion / tid |
|---|---|---|---|---|---|---|---|
| K78 | A1 | Släppkrav | Otydlig testkörning | [Lokalt prov](k-release.md) | – | #108, main 36f3f9d | – |
| K79 | A2 | Släppkrav | Kredit ser ut som betalningskrav | [Lokalt prov](k-finance.md) | SQL-belopp | #109 | – |
| K82 | A2 | Släppkrav | Rapport och export avser olika urval | [Lokalt prov](k-finance.md) | SQL · Rapporturval | #109 + #110 | – |
| K111 | A2 | Släppkrav | Systemhändelse tillskrivs sökanden | [Lokalt prov](k-rental.md) | – | #110 | – |
| K80 | A2 | Viktig | Skickad faktura ser betald ut | [Lokalt prov](k-finance.md) | – | #109 | – |
| K98 | A3 | Släppkrav | Inflyttningsutkast får fel version | [Lokalt prov](k-rental.md) | – | #110 | – |
| K107 | A3 | Släppkrav | Äldre visningsutkast skriver över ny tid | [Lokalt prov](k-rental.md) | – | #110 | – |
| K108 | A3 | Släppkrav | Gammalt svar stänger ny fråga | [Lokalt prov](k-rental.md) | – | #110 | – |
| K110 | A3 | Släppkrav | Ändrade villkor efter granskning | [Lokalt prov](k-rental.md) | SQL · Erbjudandevillkor | #110 | – |
| K21 | B1 | Släppkrav | Fel person via delad e-post | [Lokalt prov](k-import.md) | – | #110 | – |
| K22 | B1 | Släppkrav | Två personer blir en | [Lokalt prov](k-import.md) | – | #110 | – |
| K23 | B1 | Släppkrav | Ändrad matchning efter granskning | [Lokalt prov](k-import.md) | SQL · Omprövning | #110 | – |
| K44 | B1 | Släppkrav | Dubbelt externt kund-ID | [Lokalt prov](k-import.md) | – | #110 | – |
| K53 | B1 | Släppkrav | Kund-API och CSV ger olika identitet | [Lokalt prov](k-db.md) | – | #110 | – |
| K90 | B1 | Släppkrav | Namnlika kunder vid matchning | [Lokalt prov](k-db.md) | – | #110 | – |
| K62 | B1 | Viktig | Olika kundsökningar | [Lokalt prov](k-db.md) | – | #110 | – |
| K91 | B1 | Viktig | Kund nummer 51 saknas | [Lokalt prov](k-db.md) | – | #110 | – |
| K05 | B2 | Släppkrav | Olika definitioner av boende | [Lokalt prov](k-db.md) | – | #110 | – |
| K30 | B2 | Släppkrav | Personlista och utskick räknar olika | [Lokalt prov](k-db.md) | – | #110 | – |
| K45 | B2 | Släppkrav | Bekräftat slutdatum ignoreras | [Lokalt prov](k-db.md) | – | #110 | – |
| K46 | B2 | Viktig | Framtida start ser signerad ut | [Lokalt prov](k-123.md) | – | #110 | – |
| K08 | B3 | Släppkrav | Behörigheter för utskick | [Delvis](k-db.md) | – | #110 | – |
| K36 | B3 | Släppkrav | Driftutskick och skyddade mottagare | [Delvis](k-db.md) | SQL · Personalskydd | #110 | – |
| K54 | B3 | Släppkrav | Skyddade personer ger falskt tomt resultat | [Lokalt prov](k-db.md) | – | #110 | – |
| K66 | B3 | Viktig | Försäljningsansvarigs erbjudanden | [Lokalt prov](k-66.md) | SQL · Överlämning | #110 | – |
| K27 | B4 | Viktig | Kontaktuppgift saknas efter import | [Lokalt prov](k-123.md) | – | #110 | – |
| K48 | B4 | Viktig | Fel kvittens vid nytt försök | [Lokalt prov](k-import.md) | – | #110 | – |
| K49 | B4 | Viktig | Inaktuell inbjudningsstatus | [Lokalt prov](k-import.md) | – | #110 | – |
| K50 | B4 | Viktig | Motsägande kontostatus | [Lokalt prov](k-import.md) | – | #110 | – |
| K51 | B4 | Viktig | Gammal bekräftelse vid mejlbyte | [Lokalt prov](k-import.md) | – | #110 | – |
| K55 | B4 | Viktig | Medhyresgästens e-post | [Lokalt prov](k-import.md) | – | #110 | – |
| K56 | B4 | Viktig | Återkallad inbjudan blockerar adress | [Lokalt prov](k-import.md) | – | #110 | – |
| K117 | B4 | Viktig | Kod visas vid annan mejladress | [Lokalt prov](k-import.md) | – | #110 | – |
| K26 | C1 | Släppkrav | Skadade svenska tecken | [Lokalt prov](k-import.md) | – | #110 | – |
| K24 | C1 | Viktig | Oanvända CSV-kolumner | [Lokalt prov](k-import.md) | – | #110 | – |
| K25 | C1 | Viktig | Mappning försvinner | [Lokalt prov](k-import.md) | – | #110 | – |
| K28 | C1 | Viktig | Ogiltig körning kan startas | [Lokalt prov](k-import.md) | – | #110 | – |
| K60 | C1 | Viktig | Rättningsfil för stor | [Lokalt prov](k-import.md) | – | #110 | – |
| K61 | C1 | Viktig | Apostrof i telefonnummer | [Lokalt prov](k-import.md) | – | #110 | – |
| K01 | C2 | Släppkrav | Kontaktimport utan avtal | [Delvis](k-import.md) | SQL · Kontaktimport | #110 | – |
| K43 | C2 | Släppkrav | Återimport efter rättning | [Lokalt prov](k-123.md) | SQL · Omprövning | #110 + #111 | – |
| K29 | C2 | Viktig | Otydligt importavbrott | [Lokalt prov](k-import.md) | SQL · Jobbkontroller | #110 | – |
| K47 | C2 | Viktig | Äldre importjobb försvinner | [Lokalt prov](k-import.md) | SQL · Jobbkontroller | #110 | – |
| K02 | C3 | Släppkrav | Saknat objekt | [Lokalt prov](k-db.md) | – | #110 | – |
| K03 | C3 | Släppkrav | Samma objektnummer på två fastigheter | [Delvis](k-db.md) | – | #110 | – |
| K04 | C3 | Släppkrav | Flera parter på ett avtal | [Lokalt prov](k-db.md) | SQL · Avtalsgrupp | #110 | – |
| K39 | C3 | Släppkrav | Import blockerar lämnat erbjudande | [Lokalt prov](k-db.md) | – | #110 | – |
| K40 | C3 | Släppkrav | Annons och ansökan efter import | [Lokalt prov](k-db.md) | – | #110 | – |
| K41 | C3 | Släppkrav | Olika avtalsvillkor | [Lokalt prov](k-db.md) | – | #110 | – |
| K42 | C3 | Släppkrav | Avtalsnummer fastnar | [Lokalt prov](k-db.md) | – | #110 | – |
| K06 | D1 | Släppkrav | Kontakt utan konto | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | – |
| K09 | D1 | Släppkrav | Fastighetsfilter | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | – |
| K14 | D1 | Släppkrav | Inställningar för kanaler | [Lokalt prov](k-email.md) | – | #110 | – |
| K31 | D1 | Släppkrav | Överskattad räckvidd | [Lokalt prov](k-email.md) | – | #110 | – |
| K52 | D1 | Släppkrav | Villkor ändras i kön | [Delvis](k-email.md) | SQL · Omprövning av urval | #110 | – |
| K10 | D1 | Viktig | Urval från en import | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | – |
| K11 | D1 | Viktig | Markera flera kunder | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | – |
| K07 | D2 | Släppkrav | Massmejl med eget innehåll | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | – |
| K33 | D2 | Släppkrav | Portalavisering ersätter direktmejl | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | – |
| K57 | D2 | Släppkrav | Länk öppnar fel boende | [Delvis](k-email.md) | – | #110 | – |
| K12 | D2 | Viktig | E-postknapp på personkortet | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | – |
| K15 | D3 | Släppkrav | Kapacitet för mejl | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | – |
| K35 | D3 | Släppkrav | Långsam kö och oklara leveransförsök | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | – |
| K13 | D4 | Släppkrav | Leveranshistorik | [Delvis](k-email.md) | SQL · Mejlsimulering | #110 | – |
| K34 | D4 | Släppkrav | Resend-ID och leveranshändelser | [Delvis](k-email.md) | – | #110 | – |
| K32 | D4 | Viktig | Historiska mottagarsiffror ändras | [Lokalt prov](k-email.md) | SQL · Mottagarhistorik | #110 | – |
| K112 | D4 | Viktig | Återkallat erbjudande saknar mejl | [Lokalt prov](k-112.md) | SQL · Erbjudandekvittenser | #110 | – |
| K70 | E1 | Viktig | Pågående och avslutad samtidigt | [Lokalt prov](k-rental.md) | – | #110 | – |
| K109 | E1 | Viktig | Besvarad fråga ser öppen ut | [Lokalt prov](k-rental.md) | – | #110 | – |
| K104 | E2 | Släppkrav | Kö fördelas inte vid återpublicering | [Lokalt prov](k-rental.md) | – | #110 | – |
| K105 | E2 | Viktig | Köplats vid återkallad ansökan | [Lokalt prov](k-105.md) | SQL · Visningsval | #110 | – |
| K106 | E2 | Viktig | Dubbelbokning vid flyttad visning | [Lokalt prov](k-rental.md) | – | #110 | – |
| K93 | E3 | Släppkrav | Bokning efter avtalsslut | [Lokalt prov](k-rental.md) | – | #110 | – |
| K94 | E3 | Släppkrav | Inflyttning efter utgånget avtal | [Lokalt prov](k-rental.md) | – | #110 | – |
| K96 | E3 | Släppkrav | Bokad besiktning efter avflyttning | [Lokalt prov](k-rental.md) | – | #110 | – |
| K65 | E3 | Viktig | Besiktningsmannen saknar arbetsväg | [Lokalt prov](k-65.md) | SQL · Besiktningar | #110 | – |
| K95 | E3 | Viktig | Försenad enligt fel datum | [Lokalt prov](k-rental.md) | – | #110 | – |
| K97 | E3 | Viktig | Besiktningar i fel ordning | [Lokalt prov](k-rental.md) | – | #110 | – |
| K99 | E3 | Viktig | Osparad besiktningstid försvinner | [Lokalt prov](k-rental.md) | – | #110 | – |
| K116 | E3 | Viktig | Fel minsta slutdag vid omflyttning | [Lokalt prov](k-rental.md) | – | #110 | – |
| K100 | E4 | Släppkrav | Svar på avslutat ärende missas | [Lokalt prov](k-100.md) | – | #110 | – |
| K72 | E4 | Viktig | Arbetsorder räknas olika | [Lokalt prov](k-media.md) | – | #110 | – |
| K101 | E4 | Viktig | För tidig läsmarkering | [Lokalt prov](k-media.md) | – | #110 | – |
| K17 | F1 | Viktig | Hitta omflyttningar | [Lokalt prov](k-ui.md) | – | #110 | – |
| K67 | F1 | Viktig | Intresseanmälningar leder fel | [Lokalt prov](k-ui.md) | – | #110 | – |
| K16 | F1 | Förbättring | Svårtolkad kompakt meny | [Lokalt prov](k-ui.md) | – | #110 | – |
| K18 | F1 | Förbättring | Tekniska val i huvudmenyn | [Lokalt prov](k-ui.md) | – | #110 | – |
| K37 | F1 | Förbättring | Många sidoflikar | [Lokalt prov](k-ui.md) | – | #110 | – |
| K68 | F1 | Förbättring | Sök utan sökbara kategorier | [Lokalt prov](k-ui.md) | – | #110 | – |
| K69 | F1 | Förbättring | Tomma inställningar | [Lokalt prov](k-ui.md) | – | #110 | – |
| K92 | F1 | Förbättring | Otydlig sökväg i menyn | [Lokalt prov](k-ui.md) | – | #110 | – |
| K73 | F2 | Viktig | Statusbyte rensar andra filter | [Lokalt prov](k-media.md) | – | #110 | – |
| K74 | F2 | Viktig | Gästens filter försvinner vid inloggning | [Lokalt prov](k-ui.md) | – | #110 | – |
| K75 | F2 | Viktig | Ändrad sökning visas som sparad | [Lokalt prov](k-ui.md) | – | #110 | – |
| K81 | F2 | Viktig | Objektfilter ligger kvar | [Lokalt prov](k-77.md) | – | #110 | – |
| K83 | F2 | Viktig | Fakturastatus efter bakåtknapp | [Lokalt prov](k-finance.md) | – | #109 | – |
| K84 | F2 | Viktig | Månad kvar utan år | [Lokalt prov](k-finance.md) | – | #109 | – |
| K87 | F2 | Viktig | Dokumenttyp kvar efter rensning | [Lokalt prov](k-77.md) | – | #110 | – |
| K89 | F2 | Viktig | Entreprenörens månadsväljare | [Lokalt prov](k-media.md) | – | #110 | – |
| K76 | F2 | Förbättring | Hyresbelopp med tre decimaler | [Lokalt prov](k-ui.md) | – | #110 | – |
| K113 | F3 | Släppkrav | Nästa sida låses i jämförelsen | [Lokalt prov](k-ui.md) | – | #110 | – |
| K85 | F3 | Viktig | PDF-knapp räknar dolda val | [Lokalt prov](k-finance.md) | – | #109 | – |
| K114 | F3 | Viktig | Jämförelse visar fel personer | [Lokalt prov](k-ui.md) | – | #110 | – |
| K115 | F3 | Viktig | Identiska ansökningsalternativ | [Lokalt prov](k-ui.md) | – | #110 | – |
| K58 | F4 | Viktig | Fel tomtext efter läsning | [Lokalt prov](k-ui.md) | – | #110 | – |
| K59 | F4 | Viktig | Olästräknare öppnar fel flik | [Lokalt prov](k-ui.md) | – | #110 | – |
| K63 | F4 | Viktig | Personkort tappar lista | [Lokalt prov](k-77.md) | – | #110 | – |
| K71 | F4 | Viktig | Förlorat utkast vid konflikt | [Lokalt prov](k-ui.md) | – | #110 | – |
| K86 | F4 | Viktig | Tillbaka från faktura | [Lokalt prov](k-finance.md) | – | #109 | – |
| K88 | F4 | Viktig | Två motstridiga tomtexter | [Lokalt prov](k-ui.md) | – | #110 | – |
| K102 | F4 | Förbättring | Tappad sida i felanmälningar | [Lokalt prov](k-media.md) | – | #110 | – |
| K103 | F4 | Förbättring | Dagens uppdrag tappar urval | [Lokalt prov](k-media.md) | – | #110 | – |
| K118 | F4 | Förbättring | Förlorad väg till ansökan | [Lokalt prov](k-77.md) | – | #110 | – |
| K19 | F5 | Viktig | Överlastat personregister | [Lokalt prov](k-77.md) | – | #110 | – |
| K20 | F5 | Viktig | Portalens navigation | [Lokalt prov](k-ui.md) | – | #110 | – |
| K38 | F5 | Viktig | Portalmenyn på mobil | [Lokalt prov](k-ui.md) | – | #110 | – |
| K64 | F5 | Viktig | Personlista kräver sidledsrullning | [Lokalt prov](k-77.md) | – | #110 | – |
| K77 | F5 | Viktig | Sidhuvudet täcker direktlänkar | [Lokalt prov](k-77.md) | – | #110 + #111 | – |
| K119 | F5 | Förbättring | Dagsuppdrag långt ned på mobil | [Lokalt prov](k-media.md) | – | #110 | – |
| K120 | B1 | Släppkrav | Avtal på skyddad eller anonymiserad kund | [Lokalt prov](k-db.md) | SQL · Kundmatchning | #110 | – |
| K121 | F3 | Viktig | Otydligt besked vid utebliven ZIP-fil | [Lokalt prov](k-finance.md) | – | #109 | – |
| K122 | B1 | Släppkrav | Ekonomisynk kopplar kund via enbart mejl | [Lokalt prov](k-qa.md) | – | #110 | – |
| K123 | C2 | Viktig | Omprövning och slutresultat visas samtidigt | [Lokalt prov](k-123.md) | – | #111 | – |
