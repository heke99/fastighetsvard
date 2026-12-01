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

Aktivera Supabase PITR för produktion och dokumentera vald RPO/RTO. Storage måste säkerhetskopieras separat. Ett återställningstest ska verifiera databas, Storage-referenser, RLS, Auth-kopplingar, avtalsversioner och dokumenthashar.

I den lokala övningen den 1 december 2026 återställdes en logisk databasdump
till en separat databas. Två isolerade Auth- och Storage-tjänster kopplades till
målet. Efter återimport av en privat fil via Storage-API:t kunde ägaren logga in
och hämta samma dokument, medan en annan inloggad användare nekades. Filens
SHA-256 matchade originalet och en syntetisk post med fil som sparades 483 ms
efter ögonblicksbilden saknades i målet. Körningen tog 6,983 sekunder från
att måldatabasen började återskapas till verifierat resultat. Mätningen gäller den lokala
övningen. Produktions-PITR, större datavolymer och avtalsversioner behöver egna
mätningar mot valda mål för återställningstid och dataförlust.

För lokal filbaserad Storage ska återställningsmetoden bevara objektens utökade
filattribut. Ett vanligt tar-arkiv kunde återställa bytes men efterlämnade filen
oläsbar för Storage. Vid portabel export ska objektens bytes och metadata
sparas tillsammans och objekt återläsas via Storage-API:t. Kontrollera
behörighet och matchande SHA-256 efter återläsningen.

## Incidentrunbook

1. **Upptäck och klassificera:** dataläcka, felaktig RLS, kapat konto, komprometterad nyckel, dubbeluthyrningsförsök, felaktig aktivering, webhook/SSRF eller workerstopp.
2. **Isolera:** pausa berörd route/worker/integration, rotera nycklar, återkalla sessioner och blockera provideråtkomst.
3. **Bevara bevis:** exportera append-only audit, request IDs, providerreferenser och relevanta databassnapshots utan att exponera känsliga värden.
4. **Återställ:** använd verifierad backup/PITR, kör schema- och RLS-verifiering och jämför kontrakts-/dokumenthashar.
5. **Kommunicera:** utse incidentägare, dokumentera tidslinje och bedöm skyldighet att informera berörda och Integritetsskyddsmyndigheten.
6. **Efterarbete:** rotorsak, permanent fix, regressionstest, ny runbook och dokumenterad ansvarig.

### Särskilda första åtgärder

- Felaktig RLS eller Storage: stoppa utfärdandet av nya länkar och verifiera åtkomstloggar. Redan utfärdade länkar kan användas till sin utgångstid. Vid akut spärr av en enskild fil måste Storage-objektet göras oåtkomligt. Bedöm separat om en exponerad tjänstenyckel behöver roteras.
- Kapat administratörskonto: återkalla sessioner, återställ MFA, rotera credentials och granska audit.
- Felaktig kontraktsaktivering: blockera vidare statusändringar; ändra aldrig signerat dokument i efterhand.
- Dubbeluthyrningsförsök: behåll båda requests och databassvar som bevis; kringgå inte exclusion constraint manuellt.
- Worker/webhookstopp: stoppa nya claims, förläng inte leases blint, återspela idempotent från outbox efter fix.

## Uppföljning av köer

Logghändelsen `faddebo.cron.completed` visar cron-anropets HTTP-status, antal
misslyckade försök under körningen och ett separat `queueHealth` per kö.
`pending` omfattar väntande och pågående jobb, `retrying` anger hur många av dem
som redan har behövt återförsök, `oldestPendingAt` anger det äldsta jobbets
skapandetid och `terminalFailures` räknar jobb som har slutat försöka.

Följ upp varje ökning av `terminalFailures` och köer där det äldsta jobbet blir
äldre mellan körningar samtidigt som kön har kvarstående återförsök. Om
`queueHealth` saknas, kontrollera databasåtkomst innan frånvaron tolkas som att
kön är tom. Matcha tid och könamn med respektive workers loggar innan jobb
återspelas.

## Äldre tillfälliga annonsbilder

Databasmigrationen för äldre filer ska vara tillämpad och cron ska fungera.
Dränera samtliga appinstanser som kunde skapa uppladdningslänkar utan att
registrera skyddstid. Ta även bort dessa revisioner från tillåtna rollbackmål.
Kör därefter `confirm_legacy_listing_stage_retirement()` med tjänsterollen i
rätt miljö. Funktionen sparar databasens aktuella tid och en upprepning
behåller samma tidpunkt.

Efter tre timmar tar varje cron-körning in högst 25 objekt i befintlig
städprocess. Urvalet går vidare i namnordning med sparad position.
Giltiga äldre nycklar städas via Storage-API:t. En redan skyddad uppladdning
behåller sitt skydd. Bekräfta avslut med en skrivskyddad läsning av
`ListingStageAdoption.completedAt` och följ städningens utfall i driftloggen.

Om en äldre instans ändå har tagit trafik efter registreringen ska
adoptionskörningen pausas med `pause_legacy_listing_stage_adoption()`.
Registrera dräneringen på nytt när sista äldre instansen är borta. Aktuell uppladdningsväg kan
fortsätta när den skyddar nycklar före utfärdandet av uppladdningslänkar.

## Åtkomst till dokumentfiler

| Ingång | Behörighetskontroll | Giltighet |
| --- | --- | --- |
| Mina sidor → Dokument | Servern kontrollerar dokumentåtkomst för den inloggade personen vid varje begäran om en ny länk. | Storage-länken som lämnas ut gäller i 60 sekunder. |
| Admin → Felanmälan → Bilaga | Servern kontrollerar organisationsövergripande läsbehörighet och att bilagan hör till ärendet innan den utfärdar länken. | Storage-länken som lämnas ut gäller i 60 sekunder. |
| Arbetsorder → Foton | Servern kontrollerar arbetsorderns åtkomst och att fotot hör till den. | Storage-länken som lämnas ut gäller i 60 sekunder. |
| Annonsbilder och planritningar | Servern kontrollerar publik synlighet eller personalens fastighetsbehörighet vid varje hämtning. | Servern använder en Storage-länk på 30 sekunder internt och skickar endast filens innehåll till klienten. |
| Faktura-PDF och ZIP | Servern kontrollerar fakturaägaren vid varje anrop och returnerar filens innehåll. | Klienten får ingen länk till leverantörens PDF. |

För de tre första ingångarna kan en tidigare utfärdad länk fungera under sitt
giltighetsfönster även efter en ändrad behörighet i appen. Om en dokumentkategori
kräver omedelbar återkallelse efter en rolländring behöver varje hämtning gå via
en serverkontroll på samma sätt som för annonsmedia.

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
