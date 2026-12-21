# A – avtal och arbetsorder, 2026-12-20

F27–28. Uppsägning får inte passera avtalets slut. Avflyttning kan slutföras från följande kalenderdag i Stockholm. Avvikande befintliga uppsägningar behöver manuell granskning före avslut.

F48–51. Aktiva arbetsorder spärrar avslutsbesked. Admin och entreprenör skickar visad version och bokning för serverkontroll under lås. En faktisk ombokning av en bokad order skapar avisering och köpost med tidigare och ny lokal tid. Vid konflikt måste användaren läsa om rapporten eller bokningen.

Införande. Kör 20261221010000 och 20261221010100 före applikationsbytet. Växla samordnat eftersom den äldre servicefunktionen finns kvar för intern användning utan versionsargument. Förnya gamla flikar. Kontrollera avvikande slutdatum och verifiera samtidiga uppdateringar och behörigheter i separat Supabase innan produktionssättning.

Lokalt. 94 tester passerade i sex Vitest-filer inklusive flow-reviewed-orders. verify-function-grants och git diff --check godkända. Separata PGlite-labb för avtal och arbetsorder med testdata godkända för båda årstiderna, gammal rapport, ändrad bokning, aktiv syskonorder och köpost. Inga skarpa ändringar eller mejl. Parallella databassessioner, skarp RLS och faktisk leverans återstår att verifiera.
