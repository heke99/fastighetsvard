# FaddeBo – K-register

Bas 3b5f2ae. G kräver separat verifiering av staging, CI, merge, båda domäner och verksamhetsutfall. Streck betyder att bevis saknas. Inga K-fynd stängs enbart genom merge.

| ID | Paket | Prioritet | Fynd | Lokalt | Staging | CI / PR | Produktion / tid |
|---|---|---|---|---|---|---|---|
| K78 | A1 | Släppkrav | Otydlig testkörning | – | – | – | – |
| K79 | A2 | Släppkrav | Kredit ser ut som betalningskrav | – | – | – | – |
| K82 | A2 | Släppkrav | Rapport och export avser olika urval | – | – | – | – |
| K111 | A2 | Släppkrav | Systemhändelse tillskrivs sökanden | – | – | – | – |
| K80 | A2 | Viktig | Skickad faktura ser betald ut | – | – | – | – |
| K98 | A3 | Släppkrav | Inflyttningsutkast får fel version | – | – | – | – |
| K107 | A3 | Släppkrav | Äldre visningsutkast skriver över ny tid | – | – | – | – |
| K108 | A3 | Släppkrav | Gammalt svar stänger ny fråga | – | – | – | – |
| K110 | A3 | Släppkrav | Ändrade villkor efter granskning | – | – | – | – |
| K21 | B1 | Släppkrav | Fel person via delad e-post | – | – | – | – |
| K22 | B1 | Släppkrav | Två personer blir en | – | – | – | – |
| K23 | B1 | Släppkrav | Ändrad matchning efter granskning | – | – | – | – |
| K44 | B1 | Släppkrav | Dubbelt externt kund-ID | – | – | – | – |
| K53 | B1 | Släppkrav | Kund-API och CSV ger olika identitet | – | – | – | – |
| K90 | B1 | Släppkrav | Namnlika kunder vid matchning | – | – | – | – |
| K62 | B1 | Viktig | Olika kundsökningar | – | – | – | – |
| K91 | B1 | Viktig | Kund nummer 51 saknas | – | – | – | – |
| K05 | B2 | Släppkrav | Olika definitioner av boende | – | – | – | – |
| K30 | B2 | Släppkrav | Personlista och utskick räknar olika | – | – | – | – |
| K45 | B2 | Släppkrav | Bekräftat slutdatum ignoreras | – | – | – | – |
| K46 | B2 | Viktig | Framtida start ser signerad ut | – | – | – | – |
| K08 | B3 | Släppkrav | Behörigheter för utskick | – | – | – | – |
| K36 | B3 | Släppkrav | Driftutskick och skyddade mottagare | – | – | – | – |
| K54 | B3 | Släppkrav | Skyddade personer ger falskt tomt resultat | – | – | – | – |
| K66 | B3 | Viktig | Försäljningsansvarigs erbjudanden | – | – | – | – |
| K27 | B4 | Viktig | Kontaktuppgift saknas efter import | – | – | – | – |
| K48 | B4 | Viktig | Fel kvittens vid nytt försök | – | – | – | – |
| K49 | B4 | Viktig | Inaktuell inbjudningsstatus | – | – | – | – |
| K50 | B4 | Viktig | Motsägande kontostatus | – | – | – | – |
| K51 | B4 | Viktig | Gammal bekräftelse vid mejlbyte | – | – | – | – |
| K55 | B4 | Viktig | Medhyresgästens e-post | – | – | – | – |
| K56 | B4 | Viktig | Återkallad inbjudan blockerar adress | – | – | – | – |
| K117 | B4 | Viktig | Kod visas vid annan mejladress | – | – | – | – |
| K26 | C1 | Släppkrav | Skadade svenska tecken | – | – | – | – |
| K24 | C1 | Viktig | Oanvända CSV-kolumner | – | – | – | – |
| K25 | C1 | Viktig | Mappning försvinner | – | – | – | – |
| K28 | C1 | Viktig | Ogiltig körning kan startas | – | – | – | – |
| K60 | C1 | Viktig | Rättningsfil för stor | – | – | – | – |
| K61 | C1 | Viktig | Apostrof i telefonnummer | – | – | – | – |
| K01 | C2 | Släppkrav | Kontaktimport utan avtal | – | – | – | – |
| K43 | C2 | Släppkrav | Återimport efter rättning | – | – | – | – |
| K29 | C2 | Viktig | Otydligt importavbrott | – | – | – | – |
| K47 | C2 | Viktig | Äldre importjobb försvinner | – | – | – | – |
| K02 | C3 | Släppkrav | Saknat objekt | – | – | – | – |
| K03 | C3 | Släppkrav | Samma objektnummer på två fastigheter | – | – | – | – |
| K04 | C3 | Släppkrav | Flera parter på ett avtal | – | – | – | – |
| K39 | C3 | Släppkrav | Import blockerar lämnat erbjudande | – | – | – | – |
| K40 | C3 | Släppkrav | Annons och ansökan efter import | – | – | – | – |
| K41 | C3 | Släppkrav | Olika avtalsvillkor | – | – | – | – |
| K42 | C3 | Släppkrav | Avtalsnummer fastnar | – | – | – | – |
| K06 | D1 | Släppkrav | Kontakt utan konto | – | – | – | – |
| K09 | D1 | Släppkrav | Fastighetsfilter | – | – | – | – |
| K14 | D1 | Släppkrav | Inställningar för kanaler | – | – | – | – |
| K31 | D1 | Släppkrav | Överskattad räckvidd | – | – | – | – |
| K52 | D1 | Släppkrav | Villkor ändras i kön | – | – | – | – |
| K10 | D1 | Viktig | Urval från en import | – | – | – | – |
| K11 | D1 | Viktig | Markera flera kunder | – | – | – | – |
| K07 | D2 | Släppkrav | Massmejl med eget innehåll | – | – | – | – |
| K33 | D2 | Släppkrav | Portalavisering ersätter direktmejl | – | – | – | – |
| K57 | D2 | Släppkrav | Länk öppnar fel boende | – | – | – | – |
| K12 | D2 | Viktig | E-postknapp på personkortet | – | – | – | – |
| K15 | D3 | Släppkrav | Kapacitet för mejl | – | – | – | – |
| K35 | D3 | Släppkrav | Långsam kö och oklara leveransförsök | – | – | – | – |
| K13 | D4 | Släppkrav | Leveranshistorik | – | – | – | – |
| K34 | D4 | Släppkrav | Resend-ID och leveranshändelser | – | – | – | – |
| K32 | D4 | Viktig | Historiska mottagarsiffror ändras | – | – | – | – |
| K112 | D4 | Viktig | Återkallat erbjudande saknar mejl | – | – | – | – |
| K70 | E1 | Viktig | Pågående och avslutad samtidigt | – | – | – | – |
| K109 | E1 | Viktig | Besvarad fråga ser öppen ut | – | – | – | – |
| K104 | E2 | Släppkrav | Kö fördelas inte vid återpublicering | – | – | – | – |
| K105 | E2 | Viktig | Köplats vid återkallad ansökan | – | – | – | – |
| K106 | E2 | Viktig | Dubbelbokning vid flyttad visning | – | – | – | – |
| K93 | E3 | Släppkrav | Bokning efter avtalsslut | – | – | – | – |
| K94 | E3 | Släppkrav | Inflyttning efter utgånget avtal | – | – | – | – |
| K96 | E3 | Släppkrav | Bokad besiktning efter avflyttning | – | – | – | – |
| K65 | E3 | Viktig | Besiktningsmannen saknar arbetsväg | – | – | – | – |
| K95 | E3 | Viktig | Försenad enligt fel datum | – | – | – | – |
| K97 | E3 | Viktig | Besiktningar i fel ordning | – | – | – | – |
| K99 | E3 | Viktig | Osparad besiktningstid försvinner | – | – | – | – |
| K116 | E3 | Viktig | Fel minsta slutdag vid omflyttning | – | – | – | – |
| K100 | E4 | Släppkrav | Svar på avslutat ärende missas | – | – | – | – |
| K72 | E4 | Viktig | Arbetsorder räknas olika | – | – | – | – |
| K101 | E4 | Viktig | För tidig läsmarkering | – | – | – | – |
| K17 | F1 | Viktig | Hitta omflyttningar | – | – | – | – |
| K67 | F1 | Viktig | Intresseanmälningar leder fel | – | – | – | – |
| K16 | F1 | Förbättring | Svårtolkad kompakt meny | – | – | – | – |
| K18 | F1 | Förbättring | Tekniska val i huvudmenyn | – | – | – | – |
| K37 | F1 | Förbättring | Många sidoflikar | – | – | – | – |
| K68 | F1 | Förbättring | Sök utan sökbara kategorier | – | – | – | – |
| K69 | F1 | Förbättring | Tomma inställningar | – | – | – | – |
| K92 | F1 | Förbättring | Otydlig sökväg i menyn | – | – | – | – |
| K73 | F2 | Viktig | Statusbyte rensar andra filter | – | – | – | – |
| K74 | F2 | Viktig | Gästens filter försvinner vid inloggning | – | – | – | – |
| K75 | F2 | Viktig | Ändrad sökning visas som sparad | – | – | – | – |
| K81 | F2 | Viktig | Objektfilter ligger kvar | – | – | – | – |
| K83 | F2 | Viktig | Fakturastatus efter bakåtknapp | – | – | – | – |
| K84 | F2 | Viktig | Månad kvar utan år | – | – | – | – |
| K87 | F2 | Viktig | Dokumenttyp kvar efter rensning | – | – | – | – |
| K89 | F2 | Viktig | Entreprenörens månadsväljare | – | – | – | – |
| K76 | F2 | Förbättring | Hyresbelopp med tre decimaler | – | – | – | – |
| K113 | F3 | Släppkrav | Nästa sida låses i jämförelsen | – | – | – | – |
| K85 | F3 | Viktig | PDF-knapp räknar dolda val | – | – | – | – |
| K114 | F3 | Viktig | Jämförelse visar fel personer | – | – | – | – |
| K115 | F3 | Viktig | Identiska ansökningsalternativ | – | – | – | – |
| K58 | F4 | Viktig | Fel tomtext efter läsning | – | – | – | – |
| K59 | F4 | Viktig | Olästräknare öppnar fel flik | – | – | – | – |
| K63 | F4 | Viktig | Personkort tappar lista | – | – | – | – |
| K71 | F4 | Viktig | Förlorat utkast vid konflikt | – | – | – | – |
| K86 | F4 | Viktig | Tillbaka från faktura | – | – | – | – |
| K88 | F4 | Viktig | Två motstridiga tomtexter | – | – | – | – |
| K102 | F4 | Förbättring | Tappad sida i felanmälningar | – | – | – | – |
| K103 | F4 | Förbättring | Dagens uppdrag tappar urval | – | – | – | – |
| K118 | F4 | Förbättring | Förlorad väg till ansökan | – | – | – | – |
| K19 | F5 | Viktig | Överlastat personregister | – | – | – | – |
| K20 | F5 | Viktig | Portalens navigation | – | – | – | – |
| K38 | F5 | Viktig | Portalmenyn på mobil | – | – | – | – |
| K64 | F5 | Viktig | Personlista kräver sidledsrullning | – | – | – | – |
| K77 | F5 | Viktig | Sidhuvudet täcker direktlänkar | – | – | – | – |
| K119 | F5 | Förbättring | Dagsuppdrag långt ned på mobil | – | – | – | – |
