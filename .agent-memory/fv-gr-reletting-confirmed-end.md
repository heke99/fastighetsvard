# FV-GR-113 – återuthyrning efter bekräftat slut

En bekräftad uppsägning kunde öppna en annons inför framtida tillträde, men
`send_reviewed_rental_offer` stoppade erbjudandet. Skapandet av avtalet hade
även avvisats av GiST eftersom `Contract.endDate` är tomt på tillsvidareavtal
fram till avflyttningen.

`20261203123160` projicerar godkända uppsägningar på kontraktet i samma
transaktion. Kolumnen härleds från tidigaste `effectiveEndDate` bland
uppsägningar i status CONFIRMED, INSPECTION_BOOKED eller COMPLETED. En
uppsägning som ligger före avtalsstart
frigör ingen period. Ett fast tidigare sluttidsvärde har företräde. För
tillsvidareavtal med godkänt slut täcker GiST hela den sista kalenderdagen.
Annonsens datum, granskade erbjudandevillkor, skickande och acceptans använder
den bekräftade gränsen.

Lokalt med syntetiska roller gick ett framtida erbjudande att acceptera och
återspela med en kvittens, ett avtalsärende och en reservation. Begärd eller
återtagen uppsägning stoppade flödet. GiST avvisade ett efterföljande avtal
med start på sista dagen. Ett befintligt signerat fast avtal med start vid
föregångarens exakta avtalsslut gick fortfarande att hantera. De befintliga
SQL-sviterna för beläggning, internflytt, annonsöppning, erbjudande och
avflyttning passerade.

Med syntetiska roller i Chromium på den lokala utvecklingsservern på port
3395 gick hyresgästens uppsägning och ägarens bekräftelse vidare till
publicering, ansökan, erbjudande och acceptans på samma objekt. Den sökande
signerade avtalsfilen med den lokalt fångade koden. Ägaren kontrasignerade och
aktiverade det framtida avtalet. Det tidigare avtalet var fortfarande
gällande för den befintliga hyresgästen. Mina sidor visade en framtida
avtalsperiod för den nästa hyresgästen, som ännu saknade aktuell hyresrätt
för objektet.

Två samtidiga PostgreSQL-sessioner verifierade båda ordningsföljderna för
acceptans och återtagande. När acceptansen sparades först bevarades
avtalsperioderna och ett senare återtagande nekades. När återtagandet sparades
först väntade acceptansen på enhetslåset och avvisades därefter utan
nytt avtal eller reservation.

Kör den skrivskyddade kontrollen `supabase/release/check-reletting-binding-periods.sql`
före schemaändringen. Efter det lokala samtidighetsprovet räknade den noll
överlapp enligt nya villkoret och ett par som det äldre villkoret hade
avvisat. Samma RPC-signaturer kan användas av ett tidigare appbygge.
Schemaåterställning kräver hantering av eventuella träffar i
`legacy_overlap_pairs` innan det tidigare GiST-villkoret läggs tillbaka.

## FV-GR-117 · Annons efter avbruten signering

På `759c49f06efd23938a9c7e664afd5bc0b4213c23` kunde den nya reservationen
förfalla medan det tidigare avtalet fortfarande gällde fram till det bekräftade
utflyttningsdatumet. Den nya ansökan gick tillbaka till granskning, men objektet
stod kvar som Avtal skickat. Annonsen saknades i katalogen och länken visade
att annonsen inte var tillgänglig. Både automatisk utgång och manuellt avslut
av delvis signerade avtal krävde tidigare att det saknades kvarvarande
gällande avtal innan objektstatusen återställdes.

Migration `20261203123200` återställer objektstatusen i båda kommandona.
Objektet återgår till Uthyrd när ett äldre avtal står kvar. Befintliga regler
för publicering avgör om den framtida annonsen får visas från den annonserade
tillträdesdagen. En aktiv reservation, ett annat avtal i signeringsflödet
eller en manuell spärr fortsätter att hindra publicering. De befintliga
RPC-signaturerna fungerar med tidigare apprevisioner.

Lokalt återkom annonsen efter att den utgångna reservationen stängts och
visade samma första lediga dag som före reservationen. Två samtidiga
PostgreSQL-sessioner verifierade att samma reservation bara stängdes en
gång och att en samtidig manuell spärr bevarades. SQL-prov med approller
verifierade även manuellt avslut med bevarad signatur och ett senare
bindande avtal som fortsatt höll katalogen stängd.
