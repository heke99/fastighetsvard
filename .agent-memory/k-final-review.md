# Slutgranskning efter 116c318

Granskning av K01–K128. Fyra nya reproducerade fynd under rättning. GitHub och produktion redovisas efter publicering i granskningsrapporten på docs/k-128-production.

## K129 · Viktig · rättningsfil över gränsen

En importör förhandsgranskar en CSV med en enda felrad på 750 000 byte efter mappning. Feltext och kontrollkolumner gjorde rättningsfilen större än tillåtet. Delning mellan rader hjälpte inte. src/lib/tenant-csv-ui.ts kontrollerar nu båda storlekarna och återläser en kompakt fil före erbjuden nedladdning. Om den ändrar data visar ImportJobProgress.tsx vilken rad som måste rättas i originalfilen. Inga ofullständiga delmängder erbjuds. tests/k-import.test.ts provar gränsen och ett värde som kräver kalkylbladsskydd.

## K130 · Viktig · returlänkar vid begränsad import

En handläggare med imports:create utan persons:read följer länkar till personregistret och omdirigeras. src/lib/admin-breadcrumbs.ts och src/app/admin/hyresgaster/import/{page,ImportInteractive,ImportJobProgress}.tsx tillämpar läsrätten även på sökväg, returlänk och kontaktadress i sparade resultat. Returlänken går till översikten när läsrätt saknas. tests/admin-breadcrumbs.test.ts och scripts/verify-k-import.mjs provar båda rättighetsfallen.

## K131 · Viktig · läskvittens bakom sidhuvudet

En handläggare ser bara en del av en kort text i en felanmälan. Komponenten sökte efter header.sticky och missade det responsiva sidhuvudet. src/components/admin/MaintenanceReadObserver.tsx tar hänsyn till admin-header vid synlighetskontroll och storleksändring. scripts/verify-maintenance-visibility.mjs provar delvis täckt text och kräver en enda kvittens när texten blir synlig.

## K132 · Viktig · blanksteg i rättningsfil

Citerade fält med inledande eller avslutande blanksteg förlorade tecken efter export och återimport eftersom exporten tog bort citattecknen och läsaren trimmade ociterade fält. src/lib/report-csv.ts citerar nu även dessa värden för importörer och rapportanvändare. tests/k-import.test.ts provar exakt återläsning av namn och ett telefonfält med kalkylbladsskydd.

Samtliga fyra rättningar gäller klient eller rendering. Inga databasändringar, utökade rättigheter eller ändrade utskick. Nästa kontroll är GitHub CI och driftprov av berörda flöden.
