# FaddeBo – Supabase Auth, SMTP och e-postmallar

## Aktuellt upplägg, 2026-11-29

Den samlade mall- och anslutningsguiden finns i [FADDEBO_EMAILS.md](FADDEBO_EMAILS.md).
Avsändaren är **FaddeBo <info@faddebo.se>**, med Resend för plattformens API-utskick
och befintlig Strato-SMTP för Supabase Auth. `felanmalan@faddebo.se` är
mottagare för interna felanmälningar. Dessa adresser måste ha fungerande
inkorgar eller vidarebefordran hos mejlleverantören; att verifiera en avsändardomän
i Resend skapar ingen inkorg.

Det finns 13 Auth-mallar i `supabase/templates/manifest.json`. Den manifestfilen
och de genererade HTML-filerna är aktuella; de äldre fem mallarna har ersatts.
Alla 13 mallars HTML och ämnesrader är sparade och jämförda efter omladdning i
Hosted Supabase den 2026-11-29. Framtida malländringar behöver också läggas in där
separat från en Vercel-deployment. Samtliga sju säkerhetsaviseringar är aktiva.

## Vad som använder vilken nyckel

Vanlig registrering, e-postbekräftelse, glömt lösenord och vanlig inloggning använder
`NEXT_PUBLIC_SUPABASE_URL` och `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.

`SUPABASE_SECRET_KEY` (eller äldre `SUPABASE_SERVICE_ROLE_KEY`) används endast i
serverkod för:

- att skapa och bjuda in ägare, admin, fastighetsvärdar och entreprenörer;
- att tilldela roller och skapa app-profiler;
- bootstrap/reparation av ett verifierat Auth-konto.

En saknad secret/service-role-nyckel orsakar alltså inte felaktigt lösenord vid vanlig
inloggning. Den gör däremot att Admin → Användare & roller inte kan skicka inbjudningar.
Nyckeln får aldrig heta `NEXT_PUBLIC_*` eller skickas till webbläsaren.

## Vercel – värden utan citattecken

I Vercels Environment Variables ska värdet skrivas direkt. Skriv exempelvis:

```text
APP_URL = https://www.faddebo.se
```

Skriv inte:

```text
APP_URL = "https://www.faddebo.se"
```

Projektet normaliserar nu av misstag inklistrade citattecken, men de ska ändå tas bort i
Vercel. Samma regel gäller Supabase-URL och nycklar.

Obligatoriska produktionsvariabler:

```text
APP_URL=https://www.faddebo.se
NEXT_PUBLIC_SUPABASE_URL=https://DIN_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...
SUPABASE_PROJECT_REF=DIN_PROJECT_REF
```

Äldre projekt kan använda `SUPABASE_SERVICE_ROLE_KEY` i stället för
`SUPABASE_SECRET_KEY`. Lägg endast in en av dem.

## Databas

Använd den kanoniska framåtriktade migrationskedjan i `supabase/migrations`.
De gamla manuella reparationsfilerna i `supabase/manual` hör till äldre
installations-/reparationsärenden och ska inte köras om på den aktuella
produktionsdatabasen för att uppdatera mejlmallar. Auth-mallar är konfiguration
i Supabase, inte SQL-tabeller.

Koden i detta repo förutsätter tabeller som `public."Organization"`, `public."User"`
och `public."Role"`. Om Vercel pekar på ett annat Supabase-projekt med ett annat schema
kommer Auth-lösenordet eventuellt att godkännas, men FaddeBo-profilen kan inte läsas.
Kör `npm run verify:auth` för att upptäcka fel projekt och saknade migrationer.

## Anpassad SMTP i Supabase

Supabase Dashboard → Authentication → SMTP Settings använder redan Custom SMTP
hos Strato. Behåll det befintliga kontot och dess sparade lösenord när mallarna
uppdateras. Följande konfiguration är återläst den 2026-11-29:

```text
Sender name: FaddeBo
Sender email: info@faddebo.se
Host: smtp.strato.com
Port: 465
Username: befintligt konfigurerat Strato-konto
Password: befintlig sparad Strato-hemlighet
```

Kontrollera att SMTP-kontot eller domänen verkligen får skicka som
`info@faddebo.se`. Konfigurera SPF, DKIM och DMARC enligt leverantörens instruktioner.

Supabase Auth är konfigurerat att skicka följande mejl via denna SMTP-anslutning:

- bekräftelse efter självregistrering;
- nytt bekräftelsemejl;
- personal- och entreprenörsinbjudan;
- återställning av lösenord;
- e-poständring och eventuell magic link.

Vercels `RESEND_API_KEY` behövs för plattformens Resend-API-utskick och används
inte av Supabase Auths Strato-SMTP. Ingen Auth Hook var konfigurerad vid kontrollen.
En faktisk testleverans till en inkorg har ännu inte genomförts i denna leverans.

## URL Configuration

Supabase Dashboard → Authentication → URL Configuration:

```text
Site URL: https://www.faddebo.se
```

Följande åtta redirect-poster är sparade och återlästa. Den befintliga callbacken
på rotdomänen bevarades:

```text
https://faddebo.se/auth/callback
https://www.faddebo.se/auth/callback
https://www.faddebo.se/auth/callback[?]next=**
https://www.faddebo.se/aterstall-losenord
https://www.faddebo.se/mina-sidor/profil
https://faddebo.se/auth/callback[?]next=**
https://faddebo.se/aterstall-losenord
https://faddebo.se/mina-sidor/profil
```

`[?]` matchar ett bokstavligt frågetecken i glob-mönstret. Syntaxen granskades
mot [gobwas/glob v0.2.3](https://pkg.go.dev/github.com/gobwas/glob@v0.2.3#Compile),
som anges i [Supabase Auths beroenden](https://github.com/supabase/auth/blob/master/go.mod).
Dashboard accepterade `[?]`; en bakstreckslösning avvisades av URL-valideringen.
De åtta posterna täcker de granskade `redirectTo`-/`emailRedirectTo`-anropen.
Callbacken filtrerar dessutom `next` genom `authReturnPath`, som avvisar absoluta
och protokollrelativa adresser, bakstreck och kontrolltecken. Detta är källgranskning
och återläsning av konfiguration; inget nytt skarpt Auth-mejl skickades för kontrollen.

Mallarnas direkta TokenHash-länk använder `{{ .SiteURL }}/auth/confirm`.
Kontrollerade preview- och localhost-adresser hanteras separat i rätt testmiljö.
Kravet på mejlbekräftelse och säkert adressbyte är aktiva och bevarade.

## FaddeBo-mallarna i Hosted Supabase

Hosted Supabase läser inte automatiskt mallfilerna från Git-repot. Installationen
är klar; vid framtida ändringar uppdateras Authentication → Email Templates med
innehållet från följande filer:

| Supabase-mall | Ämne | Fil |
|---|---|---|
| Confirm signup | Bekräfta ditt FaddeBo-konto | `supabase/templates/confirmation.html` |
| Invite user | Du är inbjuden till FaddeBo | `supabase/templates/invite.html` |
| Reset password | Återställ ditt lösenord hos FaddeBo | `supabase/templates/recovery.html` |
| Magic link | Din inloggningslänk till FaddeBo | `supabase/templates/magic_link.html` |
| Change email | Bekräfta ändringen av din mejladress hos FaddeBo | `supabase/templates/email_change.html` |
| Reauthentication | Din säkerhetskod för FaddeBo | `supabase/templates/reauthentication.html` |

De sju säkerhetsmallarna (ändrat lösenord, mejl eller telefon, tillagd/borttagen
inloggningsmetod och tillagd/borttagen MFA-faktor) finns också i manifestet.
Alla sju aviseringsflaggor aktiverades och lästes tillbaka separat den 2026-11-29.
Mallfilerna ändrar inte vilka autentiseringsmetoder produkten erbjuder.

`scripts/sync-auth-email-config.mjs --check` jämför driftens 26 ämnes-/HTML-fält
utan att skriva. `--apply` säkerhetskopierar bara tidigare mallfält, sparar
mallarna och läser tillbaka samtliga fält. Det ändrar inte SMTP, omdirigeringar,
verifieringskrav eller säkerhetsflaggor. `SUPABASE_ACCESS_TOKEN` tillförs via
lokal miljö, aldrig i kod, kommandoradsargument eller chatten.

Mallarna använder `TokenHash` och länkar till `/auth/confirm`. Den routen verifierar
engångstoken server-side, lagrar Supabase-sessionen i säkra cookies och skickar sedan
användaren till Mina sidor eller sidan där lösenord väljs.
Vid säkert adressbyte leder en lyckad första bekräftelse utan session till
`/auth/adressbyte`. Mottagaren ska då bekräfta även länken i den andra inkorgen.

Stäng av click tracking hos SMTP-leverantören för Auth-mejl om leverantören skriver om
länkarna.

## Flöden

### Bostadssökande

1. Personen skapar konto på `/skapa-konto`.
2. Supabase skickar FaddeBo-mallen Confirm signup via SMTP.
3. Länken verifierar e-postadressen via `/auth/confirm`.
4. Databastriggern skapar sökandeprofil och aktiverar kontot.
5. Personen kan logga in och öppna `/mina-sidor`.

### Admin eller fastighetsvärd

1. Ägaren öppnar Admin → Användare & roller.
2. Systemet använder secret/service-role-nyckeln och `inviteUserByEmail`.
3. Supabase skickar FaddeBo-mallen Invite user via SMTP.
4. En pending app-profil skapas med vald roll men är inaktiv.
5. Mottagaren klickar länken, verifieras och väljer lösenord.
6. Triggern aktiverar den redan tilldelade rollen. En publik registrering kan aldrig
   skapa admin- eller ägarbehörighet.

### Glömt lösenord

1. Personen anger e-post på sidan Glömt lösenord.
2. Supabase skickar Recovery-mallen via SMTP.
3. `/auth/confirm` skapar recovery-sessionen.
4. Personen väljer ett nytt lösenord på `/aterstall-losenord`.

## Verifiering

Lokalt, med `.env.local`:

```bash
npm run verify:auth
npm run lint
npm run typecheck
npm test
npm run build
```

Verifieringen visar uttryckligen om secret/service-role-nyckeln är ogiltig, om fel
Supabase-projekt används eller om FaddeBos PascalCase-tabeller/migrationer saknas.
