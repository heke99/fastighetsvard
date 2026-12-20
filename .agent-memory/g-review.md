# G 2026-12-20

F04–06. Båda navigeringarna bevarar säker returväg. Utgången återställning och misslyckat adressbyte får separata vägar. Saknad annons ger ett uttryckligt val även om annonsen försvinner under registrering.

F20–26. Migration 20261221070000 samordnar erbjudandefrist, återtag och listor. Enbart erbjudandevyn filtrerar före sidindelning på öppna erbjudanden till huvudsökanden och sorterar på frist. Historik behålls. Portalen visar egna svar med gemensamma etiketter och filtrerar tom förifyllnad. Frivillig signering markeras. Tidsstämplar för ansökningar visas efter Stockholms kalender. Inkorgens fastighetsval använder samma period och bekräftat slut som avtalslistan.

Lokal kontroll. 105 riktade Vitest-tester i UTC och 12 G-tester i America/New_York godkända. Separat PGlite-körning av migrationen på syntetiskt schema täckte bl.a. gränstid, erbjudandeordning, förifyllnad, signeringskrav och avslut. Chromium kontrollerade SiteHeader vid 390 och 1440 px med simulerad Next-navigering. git diff --check godkänd.

Kvar för integrerad miljö är autentiseringsmejl, riktiga RLS-roller och samtidiga skrivningar. Inga ändringar i extern databas eller produktionsmiljö.
PR 105 F05. The Supabase recovery replay check now requires the dedicated expired-link page, a visible retry message, no signed-in user and no recovery marker.
