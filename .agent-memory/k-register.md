# FaddeBo · K01–K128

**Aktuell status** finns i [slutgranskningen av K01–K132](k-final-result.md) för 569d60e. Nedan följer tidigare underlag.

[Leverans och avgränsningar](k-release.md) för 116c318 den 22 december 2026. Kod avser publicerad kod utan eget produktionsprov. SQL avser prov i produktionsdatabasen med isolerade data och återställd transaktion. Delprov saknar delar av hela användarresan. Simulering avser enbart testleveranser. CI avser GitHub, inte ett inloggat produktionsprov.

| ID | Paket | Prioritet | Fynd | Lokalt | Staging | CI / PR | Produktion / tid |
|---|---|---|---|---|---|---|---|
| K78 | A1 | Släppkrav | Otydlig testkörning | [Lokalt prov](k-release.md) | – | #108, main 36f3f9d | [CI](https://github.com/heke99/fastighetsvard/actions/runs/51071179375) |
| K79 | A2 | Släppkrav | Kredit ser ut som betalningskrav | [Lokalt prov](k-finance.md) | SQL | #109 | [SQL-delprov](../supabase/tests/verify_admin_overdue_invoices.sql) |
| K82 | A2 | Släppkrav | Rapport och export avser olika urval | [Lokalt prov](k-finance.md) | SQL | #109 + #110 | [SQL-delprov](../supabase/tests/verify_report_workspace.sql) |
| K111 | A2 | Släppkrav | Systemhändelse tillskrivs sökanden | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_proof_offer.sql) |
| K80 | A2 | Viktig | Skickad faktura ser betald ut | [Lokalt prov](k-finance.md) | SQL | #109 | [SQL-delprov](../supabase/tests/verify_admin_overdue_invoices.sql) |
| K98 | A3 | Släppkrav | Inflyttningsutkast får fel version | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_proof_move.sql) |
| K107 | A3 | Släppkrav | Äldre visningsutkast skriver över ny tid | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_viewing_schedule_changes.sql) |
| K108 | A3 | Släppkrav | Gammalt svar stänger ny fråga | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_application_offer_lifecycle.sql) |
| K110 | A3 | Släppkrav | Ändrade villkor efter granskning | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_operational_property_scope.sql) |
| K21 | B1 | Släppkrav | Fel person via delad e-post | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_customer_match.sql), [SQL-delprov](../supabase/tests/verify_tenant_import_identity.sql) |
| K22 | B1 | Släppkrav | Två personer blir en | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_cross_batch_identity.sql) |
| K23 | B1 | Släppkrav | Ändrad matchning efter granskning | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_reviewed_import_decisions.sql) |
| K44 | B1 | Släppkrav | Dubbelt externt kund-ID | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_cross_batch_identity.sql) |
| K53 | B1 | Släppkrav | Kund-API och CSV ger olika identitet | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_customer_match.sql), [SQL-delprov](../supabase/tests/verify_tenant_import_identity.sql) |
| K90 | B1 | Släppkrav | Namnlika kunder vid matchning | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_customer_page.sql) |
| K62 | B1 | Viktig | Olika kundsökningar | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_customer_match.sql) |
| K91 | B1 | Viktig | Kund nummer 51 saknas | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_customer_page.sql) |
| K05 | B2 | Släppkrav | Olika definitioner av boende | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_tenancy.sql) |
| K30 | B2 | Släppkrav | Personlista och utskick räknar olika | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_tenancy.sql) |
| K45 | B2 | Släppkrav | Bekräftat slutdatum ignoreras | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_reletting_confirmed_end.sql), [SQL-delprov](../supabase/tests/verify_k_registration.sql) |
| K46 | B2 | Viktig | Framtida start ser signerad ut | [Lokalt prov](k-123.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_registration.sql), [SQL-delprov](../supabase/tests/verify_k_import_replay.sql) |
| K08 | B3 | Släppkrav | Behörigheter för utskick | [Lokalt prov](k-staff-delivery.md) | SQL | #110 + #112 | [SQL-delprov](../supabase/tests/verify_staff_communications.sql) |
| K36 | B3 | Släppkrav | Driftutskick och skyddade mottagare | [Lokalt prov](k-staff-delivery.md) | SQL | #110 + #112 | [SQL-delprov](../supabase/tests/verify_staff_communications.sql) |
| K54 | B3 | Släppkrav | Skyddade personer ger falskt tomt resultat | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_registration.sql) |
| K66 | B3 | Viktig | Försäljningsansvarigs erbjudanden | [Lokalt prov](k-66.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k66_offer_handoff.sql) |
| K27 | B4 | Viktig | Kontaktuppgift saknas efter import | [Lokalt prov](k-123.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_import_replay.sql) |
| K48 | B4 | Viktig | Fel kvittens vid nytt försök | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_receipt_replay.sql) |
| K49 | B4 | Viktig | Inaktuell inbjudningsstatus | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_receipt_replay.sql) |
| K50 | B4 | Viktig | Motsägande kontostatus | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_portal_channel.sql) |
| K51 | B4 | Viktig | Gammal bekräftelse vid mejlbyte | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](k-128-proofs/verify_k_invitation_address.sql) |
| K55 | B4 | Viktig | Medhyresgästens e-post | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_reviewed_import_decisions.sql) |
| K56 | B4 | Viktig | Återkallad inbjudan blockerar adress | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_reviewed_import_decisions.sql) |
| K117 | B4 | Viktig | Kod visas vid annan mejladress | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](k-128-proofs/verify_k_invitation_address.sql) |
| K26 | C1 | Släppkrav | Skadade svenska tecken | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](k-128-proofs/csv.sql) |
| K24 | C1 | Viktig | Oanvända CSV-kolumner | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](k-128-proofs/csv.sql) |
| K25 | C1 | Viktig | Mappning försvinner | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K28 | C1 | Viktig | Ogiltig körning kan startas | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](k-128-proofs/csv.sql) |
| K60 | C1 | Viktig | Rättningsfil för stor | [Lokalt prov](k-import.md) | – | #110 | [Kod](k-release.md) |
| K61 | C1 | Viktig | Apostrof i telefonnummer | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](k-128-proofs/csv.sql) |
| K01 | C2 | Släppkrav | Kontaktimport utan avtal | [Lokalt prov](k-open.md) | SQL | #110 + #112 | [SQL-delprov](../supabase/tests/verify_contact_only_import.sql) |
| K43 | C2 | Släppkrav | Återimport efter rättning | [Lokalt prov](k-123.md) | SQL | #110 + #111 | [SQL-delprov](../supabase/tests/verify_k_import_replay.sql) |
| K29 | C2 | Viktig | Otydligt importavbrott | [Lokalt prov](k-import.md) | SQL | #110 | [Avgränsat SQL-prov](k-release.md) |
| K47 | C2 | Viktig | Äldre importjobb försvinner | [Lokalt prov](k-import.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_import_page.sql) |
| K02 | C3 | Släppkrav | Saknat objekt | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_reviewed_import_decisions.sql) |
| K03 | C3 | Släppkrav | Samma objektnummer på två fastigheter | [Lokalt prov](k-03.md) | SQL | #110 + #112 | [SQL-delprov](../supabase/tests/verify_k_property_match.sql) |
| K04 | C3 | Släppkrav | Flera parter på ett avtal | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_contract_group.sql) |
| K39 | C3 | Släppkrav | Import blockerar lämnat erbjudande | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_application_offer_lifecycle.sql) |
| K40 | C3 | Släppkrav | Annons och ansökan efter import | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_registration.sql) |
| K41 | C3 | Släppkrav | Olika avtalsvillkor | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_registration.sql) |
| K42 | C3 | Släppkrav | Avtalsnummer fastnar | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_registration.sql) |
| K06 | D1 | Släppkrav | Kontakt utan konto | [Simulering](k-124.md) | SQL | #110 + #112 | [Avgränsat SQL-prov](k-release.md) |
| K09 | D1 | Släppkrav | Fastighetsfilter | [Simulering](k-124.md) | SQL | #110 + #112 | [SQL-delprov](../supabase/tests/verify_staff_communications.sql) |
| K14 | D1 | Släppkrav | Inställningar för kanaler | [Lokalt prov](k-email.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_staff_communications.sql) |
| K31 | D1 | Släppkrav | Överskattad räckvidd | [Lokalt prov](k-email.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_portal_channel.sql) |
| K52 | D1 | Släppkrav | Villkor ändras i kön | [Simulering](k-124.md) | SQL | #110 + #112 | [SQL-delprov](../supabase/tests/verify_staff_communications.sql) |
| K10 | D1 | Viktig | Urval från en import | [Simulering](k-124.md) | SQL | #110 + #112 | [SQL-delprov](../supabase/tests/verify_k_import_replay.sql) |
| K11 | D1 | Viktig | Markera flera kunder | [Simulering](k-124.md) | SQL · simulering | #110 + #112 | [SQL-delprov](k-128-proofs/verify_k_mail_trial_selection.sql) |
| K07 | D2 | Släppkrav | Massmejl med eget innehåll | [Simulering](k-124.md) | SQL · simulering | #110 + #112 | [SQL-delprov](k-128-proofs/mail.sql) |
| K33 | D2 | Släppkrav | Portalavisering ersätter direktmejl | [Simulering](k-124.md) | SQL · simulering | #110 + #112 | [SQL-delprov](k-128-proofs/mail.sql) |
| K57 | D2 | Släppkrav | Länk öppnar fel boende | [Lokalt prov](k-staff-delivery.md) | SQL | #110 + #112 | [SQL-delprov](../supabase/tests/verify_staff_communications.sql) |
| K12 | D2 | Viktig | E-postknapp på personkortet | [Simulering](k-124.md) | SQL · simulering | #110 + #112 | [SQL-delprov](k-128-proofs/mail.sql) |
| K15 | D3 | Släppkrav | Kapacitet för mejl | [Simulering](k-124.md) | SQL · simulering | #110 + #112 | [SQL-delprov](k-128-proofs/mail.sql) |
| K35 | D3 | Släppkrav | Långsam kö och oklara leveransförsök | [Simulering](k-124.md) | SQL | #110 + #112 | [Avgränsat SQL-prov](k-release.md) |
| K13 | D4 | Släppkrav | Leveranshistorik | [Lokalt prov](k-open.md) | SQL | #110 + #112 | [SQL-delprov](../supabase/tests/verify_delivery_history.sql) |
| K34 | D4 | Släppkrav | Resend-ID och leveranshändelser | [Simulering](k-open.md) | SQL | #110 + #112 | [SQL-delprov](../supabase/tests/verify_delivery_history.sql) |
| K32 | D4 | Viktig | Historiska mottagarsiffror ändras | [Lokalt prov](k-email.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_staff_communications.sql) |
| K112 | D4 | Viktig | Återkallat erbjudande saknar mejl | [Lokalt prov](k-112.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_application_offer_lifecycle.sql) |
| K70 | E1 | Viktig | Pågående och avslutad samtidigt | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_proof_catalog.sql) |
| K109 | E1 | Viktig | Besvarad fråga ser öppen ut | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_application_offer_lifecycle.sql) |
| K104 | E2 | Släppkrav | Kö fördelas inte vid återpublicering | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_viewing_waitlist_reopen.sql) |
| K105 | E2 | Viktig | Köplats vid återkallad ansökan | [Lokalt prov](k-105.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_withdrawal_viewing_choices.sql) |
| K106 | E2 | Viktig | Dubbelbokning vid flyttad visning | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_viewing_waitlist_reopen.sql) |
| K93 | E3 | Släppkrav | Bokning efter avtalsslut | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_application_offer_lifecycle.sql) |
| K94 | E3 | Släppkrav | Inflyttning efter utgånget avtal | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_application_offer_lifecycle.sql) |
| K96 | E3 | Släppkrav | Bokad besiktning efter avflyttning | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_viewing_and_move_workflow.sql) |
| K65 | E3 | Viktig | Besiktningsmannen saknar arbetsväg | [Lokalt prov](k-65.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_inspections.sql) |
| K95 | E3 | Viktig | Försenad enligt fel datum | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](k-128-proofs/queues.sql) |
| K97 | E3 | Viktig | Besiktningar i fel ordning | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_viewing_and_move_workflow.sql) |
| K99 | E3 | Viktig | Osparad besiktningstid försvinner | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](k-128-proofs/inspection.sql) |
| K116 | E3 | Viktig | Fel minsta slutdag vid omflyttning | [Lokalt prov](k-rental.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_proof_move.sql) |
| K100 | E4 | Släppkrav | Svar på avslutat ärende missas | [Lokalt prov](k-100.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_maintenance_staff_state.sql) |
| K72 | E4 | Viktig | Arbetsorder räknas olika | [Lokalt prov](k-media.md) | SQL | #110 | [SQL-delprov](k-128-proofs/queues.sql) |
| K101 | E4 | Viktig | För tidig läsmarkering | [Lokalt prov](k-media.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_maintenance_staff_state.sql) |
| K17 | F1 | Viktig | Hitta omflyttningar | [Lokalt prov](k-ui.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_proof_move.sql) |
| K67 | F1 | Viktig | Intresseanmälningar leder fel | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K16 | F1 | Förbättring | Svårtolkad kompakt meny | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K18 | F1 | Förbättring | Tekniska val i huvudmenyn | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K37 | F1 | Förbättring | Många sidoflikar | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K68 | F1 | Förbättring | Sök utan sökbara kategorier | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K69 | F1 | Förbättring | Tomma inställningar | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K92 | F1 | Förbättring | Otydlig sökväg i menyn | [Omprov](k-128.md) | – | #110 + #113 | [Kod](k-release.md) |
| K73 | F2 | Viktig | Statusbyte rensar andra filter | [Lokalt prov](k-media.md) | – | #110 | [Kod](k-release.md) |
| K74 | F2 | Viktig | Gästens filter försvinner vid inloggning | [Lokalt prov](k-ui.md) | – | #110 | [Gästprov](k-release.md) |
| K75 | F2 | Viktig | Ändrad sökning visas som sparad | [Lokalt prov](k-ui.md) | SQL | #110 | [SQL-delprov](k-128-proofs/search_calendar.sql) |
| K81 | F2 | Viktig | Objektfilter ligger kvar | [Lokalt prov](k-77.md) | – | #110 | [Kod](k-release.md) |
| K83 | F2 | Viktig | Fakturastatus efter bakåtknapp | [Lokalt prov](k-finance.md) | SQL | #109 | [SQL-delprov](k-128-proofs/finance.sql) |
| K84 | F2 | Viktig | Månad kvar utan år | [Lokalt prov](k-finance.md) | SQL | #109 | [SQL-delprov](k-128-proofs/finance.sql) |
| K87 | F2 | Viktig | Dokumenttyp kvar efter rensning | [Lokalt prov](k-77.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_portal_document_paging.sql) |
| K89 | F2 | Viktig | Entreprenörens månadsväljare | [Lokalt prov](k-media.md) | SQL | #110 | [SQL-delprov](k-128-proofs/search_calendar.sql) |
| K76 | F2 | Förbättring | Hyresbelopp med tre decimaler | [Lokalt prov](k-ui.md) | – | #110 | [Gästprov](k-release.md) |
| K113 | F3 | Släppkrav | Nästa sida låses i jämförelsen | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K85 | F3 | Viktig | PDF-knapp räknar dolda val | [Lokalt prov](k-finance.md) | SQL | #109 | [SQL-delprov](k-128-proofs/finance.sql) |
| K114 | F3 | Viktig | Jämförelse visar fel personer | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K115 | F3 | Viktig | Identiska ansökningsalternativ | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K58 | F4 | Viktig | Fel tomtext efter läsning | [Lokalt prov](k-ui.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_proof_inbox.sql) |
| K59 | F4 | Viktig | Olästräknare öppnar fel flik | [Lokalt prov](k-ui.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_proof_inbox.sql) |
| K63 | F4 | Viktig | Personkort tappar lista | [Lokalt prov](k-77.md) | – | #110 | [Kod](k-release.md) |
| K71 | F4 | Viktig | Förlorat utkast vid konflikt | [Lokalt prov](k-ui.md) | SQL | #110 | [SQL-delprov](k-128-proofs/interest.sql) |
| K86 | F4 | Viktig | Tillbaka från faktura | [Lokalt prov](k-finance.md) | SQL | #109 | [SQL-delprov](k-128-proofs/finance.sql) |
| K88 | F4 | Viktig | Två motstridiga tomtexter | [Lokalt prov](k-ui.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_proof_inbox.sql) |
| K102 | F4 | Förbättring | Tappad sida i felanmälningar | [Lokalt prov](k-media.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_maintenance_search_and_paging.sql) |
| K103 | F4 | Förbättring | Dagens uppdrag tappar urval | [Lokalt prov](k-media.md) | – | #110 | [Kod](k-release.md) |
| K118 | F4 | Förbättring | Förlorad väg till ansökan | [Lokalt prov](k-77.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_proof_catalog.sql) |
| K19 | F5 | Viktig | Överlastat personregister | [Lokalt prov](k-77.md) | – | #110 | [Kod](k-release.md) |
| K20 | F5 | Viktig | Portalens navigation | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K38 | F5 | Viktig | Portalmenyn på mobil | [Lokalt prov](k-ui.md) | – | #110 | [Kod](k-release.md) |
| K64 | F5 | Viktig | Personlista kräver sidledsrullning | [Lokalt prov](k-77.md) | – | #110 | [Kod](k-release.md) |
| K77 | F5 | Viktig | Sidhuvudet täcker direktlänkar | [Lokalt prov](k-77.md) | – | #110 + #111 | [Kod](k-release.md) |
| K119 | F5 | Förbättring | Dagsuppdrag långt ned på mobil | [Lokalt prov](k-media.md) | – | #110 | [Kod](k-release.md) |
| K120 | B1 | Släppkrav | Avtal på skyddad eller anonymiserad kund | [Lokalt prov](k-db.md) | SQL | #110 | [SQL-delprov](../supabase/tests/verify_k_registration.sql) |
| K121 | F3 | Viktig | Otydligt besked vid utebliven ZIP-fil | [Lokalt prov](k-finance.md) | – | #109 | [Kod](k-release.md) |
| K122 | B1 | Släppkrav | Ekonomisynk kopplar kund via enbart mejl | [Lokalt prov](k-qa.md) | SQL | #110 | [SQL-delprov](k-128-proofs/sync.sql) |
| K123 | C2 | Viktig | Omprövning och slutresultat visas samtidigt | [Lokalt prov](k-123.md) | SQL | #111 | [SQL-delprov](../supabase/tests/verify_k_import_replay.sql) |
| K124 | D1 | Släppkrav | Bortval missas efter köanspråk | [Lokalt prov](k-124.md) | SQL | #112 | [Avgränsat SQL-prov](k-release.md) |
| K125 | D2 | Viktig | Ändrad adress vid granskning | [Lokalt prov](k-124.md) | SQL · simulering | #112 | [SQL-delprov](k-128-proofs/verify_k_mail_trial_selection.sql) |
| K126 | D1 | Viktig | Kollision mellan fastighets- och byggnadsfilter | [Lokalt prov](k-124.md) | SQL · simulering | #112 | [SQL-delprov](k-128-proofs/verify_k_mail_trial_selection.sql) |
| K127 | D3 | Viktig | Köstatus och paus vid utökat urval | [Lokalt prov](k-124.md) | SQL · simulering | #112 | [SQL-delprov](k-128-proofs/verify_k_mail_trial_selection.sql) |
| K128 | F1 | Viktig | Kontaktimport visas som personkort och länkar till otillgänglig import | [Omprov](k-128.md) | – | #113 | [Kod](k-release.md) |
