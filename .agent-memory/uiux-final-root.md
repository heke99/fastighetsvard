# Original UI/UX findings — root completion evidence

Branch `completion/uiux-final-20261128`, baseline main `42d47e49c4fda4ad676d66bebb3aa9a31bd08b1f`.

## Status

All122 root-owned rows are locally accepted with row-specific source/evidence mapping. All seven root browser scenarios passed on build261 (`XMM1wM9PbOHsIvK4TvGrh`); final focused four-file semantic/calendar acceptance passed on277 (`yLF6IgLUin5vo6TEfqSBy`). Hosted release is recorded separately in the canonical PR20 journal. The original detailed criteria were unavailable: titles are recovered originals and the acceptance below is explicitly derived.

## Executed checks

- **809/809 unit tests in107 files PASS**, full TypeScript PASS,126 canonical migrations linted,55 account/login/consistency checks PASS. Static ACL gate:83 referenced RPC names,63 authenticated allowlist names,69 service-only names and0 anonymous RPCs.
- Fresh canonical126-migration chain and all47 SQL suites PASS, including verified identity synchronization, old OTP challenge invalidation, conflict rollback, no reactivation,1201 choices/occupied exclusion, own application prefill and denied foreign/anonymous reads. Eleven genuine overlapping transaction scenarios PASS.
- All seven root browser scenarios in job265 PASS: listing prefill/publish/duplicate/media; profile validation/transport/focus/email/export; CSV mapping/server preview/error download/stale proof; account password/validation retention; application conditions/expired session; public applied/share/gallery/unavailable states including actual Chromium touch gestures; QueryForm URL/scroll/history without document reload.
- All34 grouped functional scenarios are accepted on261 after one fixture-only admin rerun. All8 inherited scenarios are accepted after two fixture/selector corrections, including autosave conflict, media ordering, public mobile filters/gallery, complete scoped search, foreign-resource denial and three maintenance workflows. Exact scenario-level receipts are in the runtime report. This is not280 independent E2E executions.
- Durable work-order receipt tests3/3 PASS and real admin browser PASS. Durable own-party signing receipt tests4/4 PASS; real two-party signing, expired-session recovery, partial/final canonical readback and reload PASS.
-82 role/routes ×seven widths at320/375/390/768/900/1024/1440 and200% root text were audited. The only remaining true issue on261 was narrow mobile calendar links. Final277 focuses on that corrected calendar and three shared semantic role/nav labels; all other application files are byte-identical. Final contrast review completed44 measured representatives covering142 original color-contrast nodes; all numerical bounds passed. All six flagged card-badge hit tests resolve to the intended transparent card link and were visually reviewed. The149 semantic-label incomplete nodes map to the four corrected shared labels; focused282 has zero incomplete results.
- The actual emitted renderer fix resolves the report soft-navigation stall in102ms with0 pending requests/JavaScript errors. Source hashes, dependency-cache identity,57 dedicated tests and emitted-function behavior verification prevent stale or unknown renderer code from passing the build.
- Same isolated1201-row scale fixture was measured before and after. Tenant list DOM1634→899 and inputs351→2; warm page-ready median124.8→92.0ms, p95(max of five measured samples)137.8→101.5ms. Unit-list navigation was slightly slower; the runtime report preserves it. These are local scripted measurements, not production latency or Core Web Vitals claims.
- `uiux-final-root.json` maps all122 rows to concrete source/test paths, named grouped scenarios and rendered role/routes. Layout/source/performance evidence remains separate from transaction E2E proof.

## Row-level acceptance and source review

| ID | Recovered title | Derived acceptance |
|---|---|---|
| UX-001 | Separat rollanpassad dashboard för superadmin | Superadmin ser verksamhetsöversikt, behöriga systemkort och systemnavigation. |
| UX-002 | Separat dashboard för fastighetsägare | Fastighetsägaren får bestånds- och verksamhetsöversikt med relevanta nyckeltal och åtgärder. |
| UX-003 | Anpassa dashboarden för förvaltare och fastighetsskötare | Förvaltningsroller prioriterar arbetsuppgifter och förvaltning; ekonomiflöden visas endast med rätt behörighet. |
| UX-004 | Flytta tekniska funktioner till systeminställningar | Integrationer, webhooks, API-nycklar, användare och revisionslogg är samlade under Systeminställningar. |
| UX-005 | Gruppera statistikkorten efter verksamhetsområde | Nyckeltalen grupperas under Fastigheter och uthyrning, Förvaltning, Ekonomi och System. |
| UX-006 | Visa vad som kräver åtgärd högst upp | Behöver uppmärksamhet visas direkt efter sidhuvudet, före övriga översikter. |
| UX-007 | Lägg till direktknapp för ny annons | Behörig användare når Ny annons från dashboardens översta åtgärdsrad. |
| UX-008 | Lägg till snabbåtgärder för vanliga arbetsuppgifter | Dashboarden erbjuder behörighetsstyrda genvägar till hyresgästregistrering, annonser, ansökningar och ärenden. |
| UX-009 | Gör sidomenyn kompakt och utfällbar | Sidomenyn kan växla mellan kompakt och full text, sparar presentationens val och har separat mobilmeny. |
| UX-010 | Visa antal nya ärenden direkt i navigationen | Navigationen visar exakta nya ansökningar, ärenden och arbetsorder efter behörighets- och organisationsfiltrering. |
| UX-011 | Lägg till global sökning efter objekt, fastighet och ärende | Global sökning finns i adminhuvudet och separat söksida med resursfilter och fullständiga paginerade resultat. |
| UX-012 | Visa aktiv fastighet och möjliggör snabbt fastighetsbyte | Fastighetsöversikten visar vald fastighet, erbjuder byte och länkar till samma fastighets filtrerade objekt/annonser/ärenden. |
| UX-013 | Lägg till tydliga brödsmulor i hela administrationen | Gemensamma svenska brödsmulor visar administrationens placering och återlänk till filtrerad lista. |
| UX-014 | Länka varje statistikkort till exakt filtrerat resultat | Statistikkort går till motsvarande urval, inklusive signering, inflyttning, förfallen faktura, akuta order och övriga objektstatusar. |
| UX-015 | Standardisera svenska benämningar, exempelvis Dashboard → Översikt | Dashboard kallas Översikt i användargränssnittet; statusetiketter och benämningar är svenska. |
| UX-016 | Placera knappen Ny annons högst upp | Ny annons finns överst i annonslistan för behöriga användare. |
| UX-017 | Skapa en separat sida för annonsskapande | vy=ny visar en separat skapandevy utan annonslistan och utan muterande GET-anrop. |
| UX-018 | Förifyll information från objektet | Valt objekt förifyller adressrubrik, publik beskrivning, hyra/pris; användarens egna ändringar bevaras vid byte. |
| UX-019 | Visa endast fält relevanta för vald annonstyp | Vald annonskategori avgör relevanta beloppsfält och objektets typ ger lämpligt grundval. |
| UX-020 | Dölj försäljningspris vid uthyrning och vice versa | Försäljning visar pris, övriga kategorier hyra; inmatade värden bevaras när kategorin växlas. |
| UX-021 | Gör kontaktuppgifter förifyllda när möjligt | Kontaktperson och kontaktmejl förifylls från organisationens verifierade inställningar; telefon bara när konfigurerad. |
| UX-022 | Lägg till sökbart objektval | Objektval söker på adress/nummer i behörigt bestånd, har exakta träffar och 50-raders sidindelning. |
| UX-023 | Automatiskt sparande av annonsutkast | Giltiga annonsutkast autosparas med versionskontroll och synlig sparstatus; konflikter behåller lokal text. |
| UX-024 | Förhandsvisa bilder innan uppladdning | Valda bildfiler förhandsvisas lokalt före uppladdning och kan tas bort från urvalet. |
| UX-025 | Visa uppladdningsprogress per bild | Varje bild visar väntar/laddar upp/uppladdad/fel med riktig pågående indikator och fullföljd markering; inga påhittade byteprocent. |
| UX-026 | Möjliggör enkel omslagsbild och bildsortering | Omslagsbild och bildordning ändras med tillgängliga ordningsknappar och versionsskyddad canonical lagring. |
| UX-027 | Visa vilka uppgifter som saknas före publicering | Publiceringskontrollen listar saknad rubrik, beskrivning och belopp, samt upplyser om bilder/kontaktuppgifter. |
| UX-028 | Samla redigering på en separat detaljsida | Redigering, mediehantering och publicering sker på vald annonsdetalj, inte som formulär i varje listrad. |
| UX-029 | Lägg till duplicering av befintlig annons som utkast | Duplicera öppnar förifylld skapandevy; bekräftelse skapar ett nytt DRAFT med egen slug och nytt försök, utan att kopiera processhistorik. |
| UX-030 | Filtrera annonser efter status, kategori och fastighet | Annonslistan kan filtreras på status, kategori och synlig sökbar/paginerad fastighetsväljare inom listings:read-scope. |
| UX-031 | Visa tydliga flikar för utkast, publicerade och avslutade | Flikar för Alla, Utkast, Publicerade och Avslutade behåller övriga filter och återgår till första sidan. |
| UX-032 | Gör annonslistan till kortvy på mobil | Annonsrader blir etiketterade kort i smala vyer utan att tappa åtgärder eller status. |
| UX-033 | Placera visningar och ansökningar på annonsens detaljsida | Annonsdetaljen samlar visningshantering och behöriga länkar till ansökningar och deltagare. |
| UX-034 | Visa tydlig bekräftelse efter publicering med publik länk | Efter bekräftad publicering visas publicerad status med direktlänk till den publika annonsen. |
| UX-113 | Gör bostadsannonsernas filter enklare på mobilen | Publika filter öppnas i en begriplig mobilpanel och fungerar med tangentbord och smal skärm. |
| UX-114 | Visa antal aktiva filter | Aktiva filter räknas och visas vid filterkontrollen. |
| UX-115 | Visa aktiva filter som enkelt kan tas bort | Aktiva filter visas som namngivna borttagningslänkar som bevarar övriga val. |
| UX-116 | Visa antal sökresultat tydligt | Träffantal och aktuellt urval visas före resultatlistan. |
| UX-117 | Gör bildgalleriet enklare att använda | Galleri har förstoring, föregående/nästa, tangentbord, räknare, stängning och återställt fokus. |
| UX-118 | Standardisera annonskortens information och utseende | Gemensam ListingCard visar konsekvent bild, kategori, plats, yta/rum och relevant pris/hyra. |
| UX-119 | Gör ansökningsknappen lättillgänglig på mobilen | Ansökningsåtgärden är åtkomlig i fast mobilrad med hänsyn till sista datum och befintlig ansökan. |
| UX-120 | Förifyll tidigare registrerade uppgifter vid ansökan | Profiluppgifter används från aktuell person; tidigare egna huvudansökningssvar förifylls från uttryckligt tillåtna snapshotfält. |
| UX-121 | Dela upp långa ansökningsformulär i begripliga sektioner | Ansökan delas upp i tillträde, nuvarande boende, sysselsättning/inkomst, övrigt och samtycke. |
| UX-122 | Visa endast frågor som är relevanta för ansökan | Hyresvärd och anställningsfält visas endast när relevanta; tidigare inmatning bevaras vid valbyte. |
| UX-123 | Visa vad som händer efter skickad ansökan | Skickad ansökan ger kvitto och beskriver fortsättningen samt länk till Mina ansökningar. |
| UX-124 | Visa ansökningens status på ett begripligt sätt | Gemensamma svenska ansökningsstatusar och uppföljningsvy beskriver aktuellt processläge. |
| UX-127 | Minst 44 × 44 px klickyta för viktiga mobila kontroller | Viktiga mobila knappar, navigation, dokumentåtgärder och val har minst 44×44 px klickyta; inline brödtextlänkar granskas i sitt sammanhang. |
| UX-128 | Standardisera primära och sekundära knappar | Gemensamma btn-primary/btn-secondary definierar konsekvent utseende, fokusring, laddning och inaktivering. |
| UX-129 | Standardisera knappar för radering och riskfyllda åtgärder | Riskfyllda åtgärder använder tydlig text, bekräftelse, återställbart fokus och verklig serverbekräftelse. |
| UX-130 | Enhetliga ikoner genom hela systemet | Ikoner använder sammanhängande monokrom SVG-stil och textetiketter; dekorativa ikoner är dolda för hjälpmedel. |
| UX-131 | Standardisera rubriker och textstorlekar | Sidor använder gemensamma h1/h2/h3-nivåer och textskalor; förstoring får inte göra innehållet oåtkomligt. |
| UX-132 | Enhetliga färger för status och prioritet | Delade status- och prioritetsetiketter används i administration, portal och entreprenörsvy. |
| UX-133 | Säkerställ att status inte enbart visas genom färg | Status och prioritet uttrycks med text utöver färg. |
| UX-134 | Kontrollera kontrast för text, knappar och länkar | Text, kontroller och länkar kontrolleras med axe och visuell granskning på sammanbyggd version. |
| UX-135 | Eliminera oavsiktlig horisontell scroll på mobilen | Sidor och viktiga tillstånd kontrolleras vid smala vyer och 200% text; identifierad header/tabell/filter-overflow rättas. |
| UX-136 | Responsiva tabeller med alternativa kortvyer | Administrationens tabeller har namngivna kortceller på mobil; portalens dokument och fakturor har anpassad presentation. |
| UX-137 | Enhetliga sökfält och filter | Sök- och filterfält har tydliga svenska etiketter, aktiva värden, exakta resultat och konsekvent återställning av sidnummer. |
| UX-138 | Enhetliga bekräftelsedialoger | Bekräftelser använder namngivna dialoger med stanna/avbryt, tydligt slutsteg och fokushantering. |
| UX-139 | Enhetliga felmeddelanden på svenska | Validerings-, transport- och behörighetsfel ger begriplig svensk återkoppling. |
| UX-140 | Visa formulärfel direkt vid relevant fält | Fältfel kopplas med aria-invalid/aria-describedby och fokus flyttas till fel eller felsammanfattning. |
| UX-141 | Behåll formulärdata vid misslyckade anrop | Valideringsfel, avbrutna svar och utgången session bevarar inmatning, samtycke och valda filer i aktuell flik. |
| UX-142 | Tydliga laddningsindikatorer | Laddningsstatus visas för sökning, sparande, filuppladdning och andra fördröjda operationer. |
| UX-143 | Förhindra dubbla inskick | Pågående operation låser upprepat inskick; kritiska domänåtgärder behåller canonical idempotensnyckel. |
| UX-144 | Visa bekräftelse efter sparade ändringar | Sparat tillstånd bekräftas först efter lyckat serversvar; osäkra svar beskrivs som osäkra. |
| UX-145 | Tydliga tomma listor med relevanta nästa steg | Tomma listor förklarar urvalet och erbjuder relevant nästa steg eller återställning av filter. |
| UX-146 | Varna innan användaren lämnar osparade ändringar | Kostsamma formulär varnar vid osparade ändringar; flera samtidiga formulär skyddas utan överlappande dialoger. |
| UX-147 | Standardisera datum, valuta och belopp | Datum visas i svensk kontext, tidpunkter i Europe/Stockholm där relevanta; fakturabelopp hålls per valuta. |
| UX-148 | Kontrollera tangentbordsnavigation och fokus | Tangentbord, synlig fokusindikering, dialoger, Escape och återgång till utlösande kontroll verifieras. |
| UX-149 | Kontrollera samtliga länkar och navigationsvägar | Rollernas tillåtna länkar, detaljer, återvägar, skyddade resurser och publika sidor verifieras på sammanbyggd version. |
| UX-150 | Testa gränssnittet systematiskt med olika skärmstorlekar | Systematisk viewportgranskning omfattar 320/375/390/768/900/1024/1440 px och förstorad text. |
| UX-151 | Hämta endast dashboarddata som är relevant för rollen | Dashboarden läser endast resurser aktörens roll har organisationsbehörighet till; otillåtna data hämtas inte. |
| UX-152 | Ladda detaljer först när ett ärende eller objekt öppnas | Detaljer, redigering och intern historik hämtas vid vald detalj; listor visar översikt och länkar. |
| UX-153 | Undvik att rendera omfattande redigeringsformulär i varje tabellrad | Personlistan och övriga administrativa listor undviker omfattande redigeringsformulär per rad. |
| UX-154 | Optimera annonsbilder och miniatyrbilder | ListingPhoto använder Next-bildoptimering för tillåtna bilder, rätt sizes och prioritet/lazy loading; galleri original laddas vid öppning. |
| UX-155 | Använd sökbara, paginerade objektväljare vid stora bestånd | Annons- och hyresgästregistrering använder sökning och riktig sidindelning; ingen 1000-objektsgräns. |
| UX-156 | Undvik onödiga omladdningar vid filterändringar | Gemensam QueryForm använder Next15 Form för GET-filter så att appskalet återanvänds och hela dokumentet inte laddas om. |
| UX-157 | Behåll scrollposition där det är lämpligt | Filter använder scroll=false; länkar och browserhistorik bevarar relevant urval och naturlig återgång. |
| UX-158 | Visa laddningsskelett när data hämtas | Publik sida, administration, Mina sidor och entreprenör har egna loading-skelett. |
| UX-159 | Kontrollera prestandan vid stora mängder fastigheter och hyresgäster | Prestanda och paginering verifieras mot separat lokal fixture med 1201 fastigheter, objekt, hyresgäster och avtal. |
| UX-160 | Mät laddningstider och interaktionsfördröjningar före och efter ändringar | Samma metod mäter före/efter DOM-ready och hydrerad klick-till-resultat; lokala resultat presenteras inte som produktionens Core Web Vitals. |
| UX-165 | Profilfel saknar fältspecifik återkoppling | Profilformulär kopplar varje valideringsfel till rätt fält och bevarar övrig inmatning. |
| UX-166 | E-post kan inte ändras direkt i profil | E-postbyte begärs via Auth-verifiering; användar-/personidentitet uppdateras atomiskt först vid verifierat byte. |
| UX-167 | Registerutdrag som teknisk JSON | Läsbart, escapad HTML-registerutdrag innehåller hela den auktoriserade exporten; JSON finns fortsatt som alternativ. |
| UX-168 | Administrativa listor fast sidstorlek 50 | Administrativa huvudlistor erbjuder sidstorlek 10/25/50/100 där anropet stöder det, med samma scope och filter. |
| UX-169 | Sidindelning visar bara föregående/nästa | Sidindelning visar exakta rader, sidnummer, första/sista samt föregående/nästa. |
| UX-175 | Samtliga personalroller dirigeras till `/admin` | Rollrouter leder till respektive arbetsyta för ägare, ekonomi, förvaltning, uthyrning och portal; behörighet styr faktiska resurser. |
| UX-176 | Formulärfält använder genomgående liten text i gemensam CSS | Gemensamma mobilfält använder läsbar 16 px text och minst 44 px höjd. |
| UX-189 | Bygg ett komplett personkort med samlad kundinformation | Personkort samlar behörig kontakt-, konto-, avtals-, ekonomi-, ärende-, ansöknings- och meddelandehistorik. |
| UX-190 | Visa personens aktuella och tidigare boenden | Aktuella och tidigare avtal visar boendeadress och tidsperiod; full historik nås via personfiltrerad lista. |
| UX-191 | Visa avtal direkt på personkortet | Personkortet länkar direkt till personens avtal och avtalsdetaljer. |
| UX-192 | Visa betalningshistorik och eventuella skulder för behöriga användare | Fakturor och obetalda belopp visas endast med ekonomibehörighet, per valuta och utan att räkna kreditfakturor som skuld. |
| UX-193 | Visa personens felanmälningar | Personkortet visar senaste felanmälningar och full personfiltrerad ärendelista. |
| UX-194 | Samla kommunikationshistorik | Personens skickade/mottagna meddelanden visas paginerat; extern mejl-/telefonhistorik påstås inte vara importerad. |
| UX-195 | Lägg till snabbknappar för kontakt | Tillåtna kontaktuppgifter ger snabbknappar för mejl och telefon. |
| UX-196 | Visa konto- och aktiveringsstatus | Kontoaktivitet, verifiering, senaste inloggning och inbjudningsläge visas; behörig personal når inbjudningsåtgärd. |
| UX-197 | Gör interna anteckningar lättillgängliga för behörig personal | Interna personanteckningar har egen sektion, behörighetsstyrd redigering och full sidindelning. |
| UX-198 | Visa fullständig ansökningshistorik med sidindelning | Ansökningshistoriken har exakt antal, sidindelning och personfiltrerad fortsättning. |
| UX-199 | Skilj mellan bostadssökande, hyresgäster och tidigare hyresgäster | Personroller skiljer sökande, hyresgäst, medhyresgäst och tidigare hyresgäst från personalroller. |
| UX-200 | Lägg till tydlig information om åtkomstbegränsningar vid skyddade personuppgifter | Skyddade personkort kräver superadmin med loggad åtkomst; varning och kontaktbegränsningar visas tydligt. |
| UX-241 | CSV-importen använder ett textfält för CSV-innehåll | CSV-import erbjuder filval med storleksgräns och bibehåller innehållet för granskning; inklistring finns som alternativ. |
| UX-242 | Lägg till nedladdningsbar importmall | En nedladdningsbar syntetisk CSV-mall innehåller canonical fältnamn och exempelvärden. |
| UX-243 | Visa importerade kolumner och möjliggör enkel kolumnmatchning | Importerade kolumner visas och kan kopplas till canonical fält; saknade eller dubbla obligatoriska fält blockeras och ändring ogiltigförklarar tidigare previewProof. |
| UX-244 | Gör det möjligt att exportera felaktiga importrader för korrigering | Felaktiga rader kan laddas ner med felorsak och kalkylbladsescaping utan att indata för validering ändras. |
| UX-265 | Visa annonsbilder i ett svepbart galleri på mobilen | Bildgalleriet hanterar horisontell svepning utan att kapa vertikal scroll eller pinch-to-zoom. |
| UX-266 | Gör planritningar förstoringsbara | Planritning/bild öppnas i förstoring med synlig stängning och original-länk. |
| UX-267 | Visa bildantal och aktuell bild | Öppet galleri anger aktuell bild och totalt bildantal. |
| UX-268 | Placera de viktigaste bostadsuppgifterna direkt under huvudbilden | Pris/hyra, rum/yta, tillträde och sista ansökningsdag visas direkt under huvudbilden när uppgifter finns. |
| UX-269 | Visa vad som ingår i hyran när information finns | Canonical information om vad hyran omfattar visas utan antaganden när sådan data är registrerad. |
| UX-270 | Visa tydlig tillgänglighet och sista ansökningsdag | Tillträde, ansökningsfrist och stängd ansökningstid framgår tydligt. |
| UX-271 | Lägg till möjlighet att dela annonsen | Dela använder native delning eller kopierad canonical länk, med manuell kopieringsreserv. |
| UX-272 | Visa tydlig information när ett objekt inte längre är sökbart | Avpublicerad/okänd annons visar tydlig otillgänglighetsvy och nästa steg utan att exponera utkast. |
| UX-273 | Visa om användaren redan har ansökt | Inloggad person ser att en aktiv ansökan redan finns och får direktlänk till uppföljning. |

## Authentication and session rows

The following root-owned rows supplement the original table; actual external mail remains deferred.

| ID | Recovered title | Derived acceptance |
|---|---|---|
| UX-213 | Visa/dölj lösenord | Lösenordsfält kan visas och döljas med tydligt namngiven kontroll utan att värdet förloras. |
| UX-214 | Visa lösenordskrav medan användaren skriver | Krav på minst tio tecken visas medan användaren skriver och överensstämmer med servervalideringen. |
| UX-215 | Direkt återkoppling vid olika lösenord | Bekräftelsefält ger direkt besked när lösenorden skiljer sig; servern verifierar samma regel. |
| UX-216 | Behåll e-post vid misslyckad inloggning | Misslyckad inloggning bevarar e-postadress och visar begriplig svensk återkoppling. |
| UX-217 | Bekräftelse efter lösenordsåterställning | Lyckad lösenordsåterställning ger tydlig bekräftelse och nästa steg via inloggningssidan. |
| UX-218 | Rätt nästa steg efter kontoregistrering | Registrering ger nästa steg för e-postverifiering och återgång till avsedd tjänst utan att utlova verifierad extern leverans. |
| UX-219 | Förenkla återsändning av verifieringsmejl | Omsändning av verifieringsmejl erbjuds med begripligt resultat, pending-lås och bibehållen e-postadress. |
| UX-220 | Begriplig information om ej aktiverat konto | Ej verifierat konto förklaras med konkret nästa steg och länk till att skicka verifiering igen. |
| UX-221 | Visa vilken roll och portal användaren loggar in i när relevant | Inloggning och efterföljande navigation visar relevant roll och arbetsyta där rollkontexten är känd. |
| UX-222 | Förenkla hantering av utgångna sessioner utan att förlora osparat arbete | Utgången session ger återinloggning i separat flik så att osparade fält och filer ligger kvar i ursprungsfliken. |

## Delivery boundary

Resend DNS and external mail remain explicitly deferred. Verified Auth identity change is implemented; malformed/rejected requests and database sync are tested without sending real external email. Existing configured-only office/jour phone handling remains: no number is invented. Local scale timing is not a production latency promise. All role, RLS, Storage, canonical transition, immutable signing source and exact-snapshot receipt boundaries are retained.
