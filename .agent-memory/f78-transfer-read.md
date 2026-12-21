# F78 · Omflyttning efter bekräftelse · 2026-12-21

I CI #583 lyckades bekräftelsen och databaskontrollen före omladdning. Sidan rapporterade fel vid läsning från current_admin_internal_transfers. Den tidigare felrapporten saknade RPC-felkod och svarstid. Det går därför inte att fastställa den exakta orsaken i efterhand. Koden 57014 i telemetritestets logg bevisar inget om detta anrop.

Endast den läsande STABLE-funktionen får ett extra försök med samma session och sidparametrar vid tillfälliga anslutnings- eller databasfel. Varje nätanrop har en avbrottssignal efter fyra sekunder. Pausen är 150 ms. Inget automatiskt omskick av bekräftelse. Befintliga SQL-lås, versionskontroll och skydd mot dubbla uppsägningar kvarstår. Felaktig behörighet och ogiltiga svar ger ingen automatisk omkörning. Vid kvarstående fel kan användaren försöka läsa om sidan via befintlig felvy.

22 tester i internal-transfers.test.tsx samt typkontroll passerade lokalt. Verifiera i CI med verify_internal_transfers.sql och e2e-internal-transfer.mjs. Kontrollera efter utrullning om läsfelet återkommer via loggens kod, status, tid och försöksnummer. Ingen rå feltext eller avtalsinformation loggas.
