# Drift, backup och incidenter

## Övervakning

Larma minst på dead-letter outboxjobb, återkommande RLS-fel, misslyckad signering, blockerad kontraktsaktivering, stoppad ekonomisynk, webhookfel och utebliven cron-körning. Loggar ska ha request/correlation ID och aldrig innehålla personnummer, OTP, tokens eller credentials.

## Ordinarie worker

`vercel.json` schemalägger GET `/api/internal/webhooks/process` var femte minut.
Efter ett behörigt avslutat anrop skriver routen en JSON-logg med händelsen
`faddebo.cron.completed`, HTTP-status, monotont uppmätt `durationMs`,
`queueResponseOk`, `cleanupOk` och explicita icke-negativa heltalsräknare.
Status 200/503 och JSON-svaret följer samma befintliga beslut som före loggen.
403-anrop avslutas före arbete och completion-logg. Loggen innehåller inga
köpayloads, adresser, post-ID:n, felobjekt, tokens eller OTP.

Efter en release: välj rätt produktionsdeployment i Vercels runtime-loggar,
sök på händelsen och invänta en ordinarie schemakörning. Bekräfta rätt
deployment/tid, status 200 och rimliga räknare. En tom loggsökning före den
nya versionen bevisar inte att cron saknades; äldre kod saknade success-logg.
Ett manuellt workeranrop kan skicka verkliga köade mejl eller radera korrekt
köade mediefiler och ska inte användas som en ofarlig läskontroll.

Vid återkommande 503 eller uteblivna normala körningar, kontrollera Vercels
schemaläggning, `CRON_SECRET`-konfiguration och respektive kö/cleanup-resultat
utan att skriva ut credentials eller personuppgifter. En process som kraschar
innan svaret produceras kan sakna completion-logg och måste utredas via
Vercels fel-/anropsloggar.

## Backup och återställning

Aktivera Supabase PITR för produktion och dokumentera vald RPO/RTO. Storage måste säkerhetskopieras separat. Ett återställningstest ska verifiera databas, Storage-referenser, RLS, Auth-kopplingar, avtalsversioner och dokumenthashar. Inget sådant verkligt återställningstest har genomförts i denna leveransmiljö.

## Incidentrunbook

1. **Upptäck och klassificera:** dataläcka, felaktig RLS, kapat konto, komprometterad nyckel, dubbeluthyrningsförsök, felaktig aktivering, webhook/SSRF eller workerstopp.
2. **Isolera:** pausa berörd route/worker/integration, rotera nycklar, återkalla sessioner och blockera provideråtkomst.
3. **Bevara bevis:** exportera append-only audit, request IDs, providerreferenser och relevanta databassnapshots utan att exponera känsliga värden.
4. **Återställ:** använd verifierad backup/PITR, kör schema- och RLS-verifiering och jämför kontrakts-/dokumenthashar.
5. **Kommunicera:** utse incidentägare, dokumentera tidslinje och bedöm skyldighet att informera berörda och Integritetsskyddsmyndigheten.
6. **Efterarbete:** rotorsak, permanent fix, regressionstest, ny runbook och dokumenterad ansvarig.

### Särskilda första åtgärder

- Felaktig RLS/Storage: stoppa publik trafik, återkalla signed URLs och service keys, verifiera åtkomstloggar.
- Kapat administratörskonto: återkalla sessioner, återställ MFA, rotera credentials och granska audit.
- Felaktig kontraktsaktivering: blockera vidare statusändringar; ändra aldrig signerat dokument i efterhand.
- Dubbeluthyrningsförsök: behåll båda requests och databassvar som bevis; kringgå inte exclusion constraint manuellt.
- Worker/webhookstopp: stoppa nya claims, förläng inte leases blint, återspela idempotent från outbox efter fix.

## Gallringsöversyn

En superadmin öppnar **Hyresgäster & personer → Gallringsöversyn** för att se
organisationens dokument med passerat registrerat bevarandedatum. Listan visar
dokument-ID, typ, datum och arkivstatus. Dokument utan bevarandedatum och
personuppgifter utanför dokumentregistret behöver inventeras separat.

1. Utgå från ett dokument-ID eller ett externt integritetsärende. Kontrollera
   vilka poster, filer, kopior och externa system ärendet omfattar.
2. Låt utsedd ansvarig fastställa fortsatt ändamål, bevarandekrav och eventuella
   pågående ärenden. Ett passerat datum tar upp dokumentet för granskning.
3. Dokumentera beslut, ansvarig, omfattning och tidpunkt i organisationens
   ärendehantering. Använd ärende-ID och dokument-ID när personuppgifter inte
   behövs för beslutet.
4. Verkställ en beslutad och godkänd åtgärd enligt organisationens fastställda
   rutin. Registrera utfallet och kontrollera att poster som ska bevaras finns
   kvar. Verifiera rutinen med syntetiska uppgifter innan den används för
   verkliga ärenden.

Gallringsöversynen är en läsvy. Godkända datakategorier, frister, undantag och
verkställighetsrutin behöver fastställas innan automatiserad gallring införs.
