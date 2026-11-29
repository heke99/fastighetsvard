# FaddeBo – mejlmallar och anslutning

## Adresser

| Användning | Adress/namn |
|---|---|
| Supabase Sender email | `info@faddebo.se` |
| Supabase Sender name | `FaddeBo` |
| Plattformens avsändare | `FaddeBo <info@faddebo.se>` |
| Svar och support | `info@faddebo.se` |
| Intern mottagare för felanmälningar | `felanmalan@faddebo.se` |

Använd befintliga inkorgar eller vidarebefordran hos domänens mejlleverantör.
Resend verifierar rätten att skicka från domänen men skapar inte dessa inkorgar.
Supabase Auth använder den befintliga Strato-anslutningen på `smtp.strato.com`,
port `465`. Det sparade SMTP-kontot och lösenordet har bevarats. Avsändaradressen
är en separat inställning: `info@faddebo.se`, med avsändarnamnet `FaddeBo`.

## Vilken tjänst skickar vad?

Supabase Auth skapar engångstoken och skickar kontobekräftelse, personalinbjudan,
återställning, magic link, adressbyte och återautentisering via sin egen Custom
SMTP-konfiguration hos Strato. Alla 13 mallars HTML och ämnesrader sparades och
jämfördes efter omladdning i Hosted Supabase den 2026-11-29. De sju separata
säkerhetsaviseringarna aktiverades och lästes tillbaka samma dag.

FaddeBo renderar övriga mejl på servern i `src/lib/email-templates.ts` och skickar
HTML och ren text via Resends API. Den kanoniska mallen följer den granskade
programversionen. Detta gör att ett köat mejl kan behålla exakt samma innehåll
och idempotensnyckel vid ett nytt leveransförsök. Inga manuellt underhållna
Resend Dashboard-mallar krävs för dessa utskick.

## Mallar och faktiska kopplingar

| Grupp | Mallar | Koppling |
|---|---|---|
| Supabase Auth | Kontobekräftelse, inbjudan, lösenordsåterställning, inloggningslänk, adressbyte, säkerhetskod | 6 mallar sparade och återlästa i Hosted Supabase 2026-11-29 |
| Supabase säkerhet | Ändrat lösenord, mejl, telefon; tillagd/borttagen inloggningsmetod; tillagd/borttagen verifieringsfaktor | 7 mallar sparade och återlästa; alla sju aviseringsflaggor aktiva |
| Befintlig hyresgäst | Inbjudan till Mina sidor | Befintligt inbjudningsflöde och dess 14-dagars giltighet |
| Signering | Engångskod för avtal | Befintligt signeringsflöde; 10 minuter, samma dokumentbundna kontroll |
| Felanmälan | Mottagningskvitto, internt larm, status | Befintlig kö respektive befintligt statusflöde |
| Portal | Ansökan mottagen, komplettering, erbjudande, avtal att signera, svar på felanmälan, köplats till visning | Nya händelser i den kanoniska Notification-tabellen skapar separata mejljobb |
| Meddelanden | Nytt meddelande | Nya Message-poster; valfria aviseringar följer mottagarens inställning |
| Visning | Bokad plats, väntelista, avbokning | Nya verkliga statusövergångar i ViewingAttendee |
| Generisk uppdatering | Det finns en uppdatering i FaddeBo | Används när källnotisen saknar ett säkert samband med en specifik aktuell åtgärd |
| Förberett för vidare funktioner | Generell ansökningsstatus, ändrad visning, registrerad signering, tillgänglig avi | Mallar finns, men ingen ny automatisk affärshändelse aktiveras enbart genom att mallen skapas |

Legacy-hjälparna för personalkonto och lösenordsåterställning använder också den
gemensamma formgivningen. Den aktiva Supabase-kopplingen för dessa kontohändelser
förblir den aktuella vägen; de dubbelsänds inte via apphjälparna.

Portalkön importerar inga gamla notiser eller meddelanden. Varje försök kontrollerar
källpost, organisation, aktivt verifierat konto och aktuell mottagaradress. Ett
adressbyte skickar inte om en tidigare fryst leverans till en annan adress.
Meddelandetext, personnummer, avtalsinnehåll och fakturabelopp läggs inte i de nya
generiska portalaviseringarna. Detaljer visas efter inloggning.

Äldre notiser saknar ibland ett specifikt relaterat ID. Då beskriver mejlet en
uppdatering och länkar till rätt portalavsnitt, utan att påstå att ett gammalt
erbjudande fortfarande är öppet eller att ett redan färdigt avtal väntar på signering.

## Produktionsinställningar

Supabase-projekt: `Fastighetsvard`, ref `dmigdfbvudzexvdnbvrj`.
Repository: `heke99/fastighetsvard`. Vercel-projekt: `fastighetsvard`, team `div3rsa`.

| SMTP-fält | Värde |
|---|---|
| Leverantör | Befintlig Strato-anslutning |
| Host | `smtp.strato.com` |
| Port | `465` |
| Username | Befintligt Strato-konto; bevaras |
| Password | Befintlig sparad Strato-hemlighet; bevaras |
| Sender email | `info@faddebo.se` |
| Sender name | `FaddeBo` |

Avsändarnamn och avsändaradress är sparade och återlästa. Site URL är
`https://www.faddebo.se`. Åtta sparade redirect-poster täcker de granskade
kontoflödena; exakt lista och glob-syntax finns i
[SUPABASE_SMTP_AND_AUTH.md](SUPABASE_SMTP_AND_AUTH.md#url-configuration).
Behåll befintliga giltiga redirect-adresser vid framtida ändringar. Auth-mallarna
använder `{{ .SiteURL }}/auth/confirm` och serververifierade `TokenHash`-länkar.
Supabase sparar sessionen i SSR-cookies innan användaren skickas vidare. Signup
bevarar den ansökningssida som användaren kom från. Bekräftelsekravet för nya konton
och säkert byte av mejladress var aktiva och har bevarats.

Ingen Auth Hook var konfigurerad vid återläsningen. Om en Send Email Hook läggs
till framöver ersätter den SMTP-vägen och behöver granskas tillsammans med mallarna.
Resend-domänens open/click tracking var båda avstängda vid kontrollen 2026-11-29;
den inställningen tillhör plattformens separata Resend-anslutning.

### Uppdatera Auth-mallarna framöver

Installationen av samtliga 13 mallar är klar. Följande steg används vid kommande
malländringar; en Vercel-deployment uppdaterar inte Hosted Supabase automatiskt.

Via Dashboard: välj respektive mall under Authentication → Email och klistra in
HTML-filen och ämnet från `supabase/templates/manifest.json`.

Via Management API, med token i en säker lokal miljövariabel:

```bash
node scripts/sync-auth-email-config.mjs --check
node scripts/sync-auth-email-config.mjs --apply
```

Skriptet är låst till FaddeBos projektreferens, uppdaterar endast mallfält och
verifierar dem med en ny GET. Det säkerhetskopierar tidigare mallfält lokalt.
Det ändrar inte SMTP eller andra Auth-inställningar. Alternativ export för
granskning eller separat inläsning:

```bash
node scripts/export-auth-email-config.mjs --output /tmp/faddebo-auth-templates.json
```

### Aktivera nya portalutskick

`PORTAL_EMAIL_ENABLED` har standardvärdet `false`. Nya händelser köas men
leveransförsök påbörjas inte innan avsändardomänen fungerar. När Resend-domänen är
verifierad och plattformens Resend-API-anslutning har kontrollerats, sätt värdet
till `true` i produktion och driftsätt inställningen. Den befintliga schemalagda
arbetaren hanterar högst 10 portalmejl per körning. Den blandar inte dessa jobb
med webhookleveranser. Testa leverans endast till en uttryckligen vald testmottagare.

Vid produktionskontrollen 2026-11-29 saknades flaggan, så den nya portalutskickskön
var effektivt avstängd. Flaggan styr just den nya kön; befintliga inbjudnings-,
signerings- och felanmälningsutskick har sina egna etablerade anropsvägar.

## Observerad återstående extern konfiguration

Vid kontroll 2026-11-29 var `faddebo.se` registrerad i Resend-kontot `heke991` men
domänverifieringen hade status **failed**. De fyra poster som Resend visade var:

| Typ | Namn | Värde | Prioritet |
|---|---|---|---|
| TXT | `resend._domainkey` | Se komplett aktuell DKIM-nyckel i Resends domänvy | – |
| MX | `send` | `feedback-smtp.eu-west-1.amazonses.com` | 10 |
| TXT | `send` | `v=spf1 include:amazonses.com ~all` | – |
| CNAME | `rsend` | `send.forge.rmta.net` | – |

Resends aktuella domänvy är källan för exakt DNS-värde. Lägg inte till dessa
MX-poster på rotdomänen; `send` är avsändarens returdomän och ska inte ersätta
befintliga inkommande mejlservrar. DNS har inte ändrats av mallimplementationen.

Hosted Auth-konfigurationen är sparad och återläst via Supabase Dashboard.
Ingen verklig testleverans till en inkorg har genomförts för vare sig Strato eller
Resend i denna leverans. Driftbevis och verifieringsgränser finns i
[PR #33](https://github.com/heke99/fastighetsvard/pull/33) och
`.agent-memory/email-rollout-20261129.md`.

## Förhandsvisning och verifiering

Exportera en självständig HTML-katalog, enskilda HTML-/textmallar och manifest:

```bash
npx --no-install vite-node --config vitest.config.ts scripts/export-email-templates.ts /tmp/faddebo-email-preview
```

Exempeldata är syntetiska. Exporten skickar inga mejl. Mallarnas HTML använder
tabellbaserad layout, inlinestilar, tydliga rubriker, svensk språkmarkering och
reservlänkar. Plattformens mallar har även explicit ren text. Supabase ansvarar
för rendering och transport av Auth-mallarna.

Kör relevanta enhets-/SQL-tester, `node scripts/build-auth-email-templates.mjs --check`,
`node --test scripts/tests/auth-email-sync.node.mjs`, typkontroll, lint och build.
Verifiera faktisk inkorgsleverans separat för Supabase/Strato och plattformens
Resend-utskick. Resend-utskicken kräver att den kvarvarande domänverifieringen blir klar.

## Primärkällor

- [Supabase Email Templates](https://supabase.com/docs/guides/auth/auth-email-templates)
- [Supabase Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
- [Supabase Management API för Auth-konfiguration](https://supabase.com/docs/reference/api/v1-update-auth-service-config)
