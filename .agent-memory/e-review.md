# Etapp E – registrering och import

Lokalt arbete 2026-12-20. Omfattning F36–39, F42–47, F57–58.

- F36 och F43. Kontroll av Enter i tre formulär och ogiltigförklaring av äldre filförhandsvisning vid nytt val. Även samma fil måste granskas på nytt.
- F37, F38, F42 och F58. Objektval, registrering och import använder gemensamma regler för typ och spärrade statusar. Historiska slutdatum skiljs från pågående och framtida avtal. Slutlig registrering låser objektet och kontrollerar överlapp. Uppsägningstid kräver heltal 0–36 i formuläret. Beslut för F58 är manuell kontroll utan automatisk dispens.
- F39. Registrerat avtal och inbjudan har separata besked. Kontrollera adressen före utskick. Saknad adress kan bekräftas separat på personkortet med behörighetskontroll och loggning.
- F44–47 och F57. Förväntade radfel isoleras. Konflikter kontrolleras även mellan delkörningar. Externt kund-ID kräver system. Rättningsfilen markerar vilka fält som fått kalkylbladsskydd så att exempelvis telefonnumrets plustecken bevaras vid återimport.

## Lokal kontroll

61 tester i fyra riktade Vitest-filer godkända, varav 22 i tenant-registration-etapp-e.test.ts. Kontroll av funktionsrättigheter med verify-function-grants.mjs godkänd. Chromium med isolerade komponenter och simulerade tjänster i 390 och 1440 px verifierade F36 och F43, inklusive omvänd svarstid, för stor fil och läsfel. PGlite med delmängd av schemat och båda migrationerna 20261221050000 och 20261221050100 verifierade blandade rader, dubbletter över rad 50/51, återförsök, historik, framtida avtal, överlapp, spärrar, extern identitet och adresskontroller inklusive fel organisation och nekad behörighet.

## Kvar för staging

Kör migrationerna i ordning före appversionen. Prova full Supabase med verkliga roller, RLS och samtidiga sessioner, större import (500 rader) och inbjudan via testbrevlåda. Lokal simulering bekräftar inte leverans eller konkurrerande transaktioner. Inga produktionsändringar genomfördes i E.
