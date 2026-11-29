# FaddeBo: koppling av portalmejl

## Aktivering

`PORTAL_EMAIL_ENABLED` är `false` som standard. Nya händelser sparas ändå i
den befintliga `OutboxEvent`-kön. Sätt värdet till `true` först när avsändardomänen
är verifierad hos Resend och avsändarinställningarna är klara. Standardavsändaren
är `FaddeBo <info@faddebo.se>` med svar till `info@faddebo.se`.

Den vanliga schemalagda rutten `/api/internal/webhooks/process` kör portalkön
tillsammans med befintliga köer. Ingen ny cron behövs. Resultatet skiljer mellan
`enabled`, `sent`, `skipped` och `failed`. `sent` betyder att mejlleverantören
accepterade anropet, inte att inkorgsleverans har verifierats.

## Händelser som är kopplade

| Ursprung | Händelse | Mejl och länk |
|---|---|---|
| `Notification` | `application_received` | Ansökan mottagen → Mina ansökningar |
| `Notification` | `application_supplement_requested` | Uppdatering → Mina ansökningar |
| `Notification` | `offer_sent` | Uppdatering → Mina ansökningar |
| `Notification` | `contract_sent` | Uppdatering → Mina avtal |
| `Notification` | `maintenance_reply` | Nytt svar → det egna felärendet, när käll-ID finns |
| `Notification` | `viewing_waitlist_promoted` | Uppdatering → Mina visningar |
| `Message` | Nytt meddelande | Nytt meddelande → Inkorgen |
| `ViewingAttendee` | Bokad | Visningsbokning → Mina visningar |
| `ViewingAttendee` | Väntelista | Väntelista → Mina visningar |
| `ViewingAttendee` | Avbokad | Avbokning → Mina visningar |

Vissa befintliga notiser saknar en stabil relation till den ansökan, det erbjudande,
avtal eller den visning som skapade notisen. De skickar därför neutral information
om en uppdatering. Mejlet påstår inte att ett erbjudande fortfarande gäller eller
att en signering fortfarande väntar när kön har varit pausad. Ingen relation
härleds från fri text eller från andra aktuella ärenden för samma person.

## Leverans och dataskydd

En transaktionell trigger köar en separat mejlhändelse när den auktoritativa posten
skapas. Ursprungliga webhook- och in-app-händelser behåller sin betydelse. Gamla
notiser och meddelanden importeras aldrig. Triggrarna kopierar bara interna ID:n och
händelsetyp; mejl innehåller inte meddelandetext, interna anteckningar, namn,
personnummer, plats eller dokumentbilagor.

Före varje försök verifieras att källposten finns, mottagaren tillhör samma
organisation och har ett aktivt konto med bekräftad, aktuell e-postadress.
Anonymiserade personer och föråldrade bokningshändelser hoppas över. Valfria
meddelanden följer personens aktuella aviseringsval; viktiga servicemeddelanden
kan fortfarande levereras. Skyddade identiteter får samma generiska portalhänvisning
utan att namn eller skyddade uppgifter lämnar portalen.

Den fullständiga renderade mejltexten, avsändaren, mottagaren och svaradressen
krypteras före första sändningen. Förnyade försök använder samma oförändrade
underlag och leverantörsnyckel `portal-mail/<jobbid>`. Byte av mottagaradress efter
första försöket hoppar över jobbet; ett fryst mejl omdirigeras aldrig till en ny
adress. Försök stoppas efter sex fel eller innan 24-timmarsfönstret för leverantörens
idempotens går ut. Köarbetaren måste äga samma lease vid både frysning och kvittens.
Omedelbart före varje leverantörsanrop förnyas endast en ännu giltig lease som
tillhör samma arbetare och fortfarande har status `PROCESSING`. Det gäller även
frysta återförsök; utgångna, omfördelade och avslutade jobb skickas inte.

## Verifiering

- Enhetstester: `tests/portal-mail.test.ts`, `tests/portal-mail-context.test.ts`
  samt den utökade befintliga `tests/webhook-worker.test.ts`.
- SQL: `supabase/tests/verify_portal_transactional_mail.sql`, alltid i en
  transaktion som rullas tillbaka och bara med syntetiska adresser.
- SQL-filen kontrollerar framåtriktad köning, organisationsgräns, opt-out,
  separata webhookhändelser, bokningsreplay/ombokning, leasning och funktions-ACL.
- Ingen verklig mejlsändning krävs eller utförs av dessa tester.

Inaktivera endast `PORTAL_EMAIL_ENABLED` för att pausa den nya köarbetaren vid
återställning. Behåll köposterna och deras frysta underlag för säker återupptagning.
