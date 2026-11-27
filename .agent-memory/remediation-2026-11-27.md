# FaddeBo remediation checkpoint

Base commit `3345908b64154f008df9d84ac45b450aa9c87e6b` on main. The working tree contains all four implementation batches. Production data and configuration were untouched. The master list is `FaddeBo_atgardsplan_Engineering_Startkit_3.1_2026-11-27.md`. FAD-01 remains paused.

| Area | Implementation in this checkout |
| --- | --- |
| First batch | FAD-03, 04, 07, 08, 17–20, 22, 48, 52–53, 69–70, 72, 81, 93, 98, 102, 109–112, 115–116, 118, 123–125, 130 and 134. |
| Listings and public pages | FAD-26, 31, 37–38, 40, 49, 55, 90, 101, 105 and 127. Publishing is manual. Existing scheduled records remain manageable. Stockholm deadlines apply to dates entered after the fix. The catalog accepts genuine future availability under an existing tenancy with a compatible dated end. The offer workflow still requires the previous active tenancy to be closed. |
| Applications, favorites and searches | FAD-21, 24, 27, 35, 61, 82, 84, 106 and 121. Private applicant details remain accessible after delisting. A submitted offer is handled before an application can be withdrawn. Previously duplicated saved searches are preserved. |
| Tenant portal and API | FAD-41 field associations and focus, FAD-59, 60, 89 and 122. |
| Third batch, owner and media | FAD-02 direct listing and maintenance uploads via private staging; FAD-96 and FAD-99 operational owner and explicit listing/application/offer scope; FAD-117 editable alt text with non-filename default for new media. Existing captions are preserved. Scoped assignments do not automatically authorize unrelated administration. |
| Third batch, rental and portal | FAD-29 authorized document links for rows with known bucket metadata; FAD-39 and FAD-92 Stockholm termination month and public visibility; FAD-42, 44–45 import identity and review validation; FAD-74 and FAD-104 contract activation and tenancy access; FAD-80 invitation revocation; FAD-91 contract type mapping. |
| Third batch, maintenance | FAD-63–65 linked order transaction and lifecycle; FAD-73 Stockholm booking time; FAD-133 idempotent maintenance receipt. |
| Third batch, queues and billing | FAD-13 inbound retries; FAD-14, 108 and 131 atomic fan-out of newly committed application, contract activation and listing publication webhooks; FAD-46 sync review resolution, FAD-56 matching currencies and FAD-97 migration ledger reconciliation. Historic queued events are retained without automatically replaying into integrations. |
| Partial | FAD-06 public gallery and cover selection are implemented, property photos remain open. FAD-11 copy now reflects actual behavior, background notifications remain open. FAD-28 exact signing artifact still requires source PDF/version/attachment binding, separately from viewing general documents. |

## Omgång 4

41 av de ursprungliga punkterna implementerades i denna omgång. Totalt finns ändringar för 123 av 134 ursprungliga punkter i arbetskopian. Verifieringen i en driftsatt testmiljö återstår.

| Område | Implementerade punkter i omgången |
| --- | --- |
| Annonser, fastigheter och bilder | FAD-05, 51, 54, 68, 100, 132 |
| Ansökan, erbjudande, hyresperiod och inflyttning | FAD-16, 83, 94, 95, 103, 107, 119, 129 |
| Konton, integritet, signering och revisionslogg | FAD-43, 62, 79, 87, 114 |
| Felanmälan, portal och entreprenörer | FAD-15, 30, 33, 50, 66, 76, 77 |
| Rapporter, ekonomi och API | FAD-09, 10, 47, 57, 58, 67, 71, 75, 78, 113, 120 |
| Registrering och tillgänglighet | FAD-23, 25, 32, 86 |

FAD-06, 36, 85 och 128 har delåtgärder. Fastighetsfoto kan anges av ägaren, men de befintliga fastigheterna behöver faktiska bilder. Utgångna osignerade reservationer kan frigöras, medan delvis signerade och signerade ärenden kräver egen hantering. Formuläret förklarar begränsningen kring medsökande, men den digitala funktionen återstår. Avslutade webhookprenumerationer bevarar historiken, men en beslutad gallringstid saknas. FAD-11, 12, 28, 34, 88 och 126 är fortsatt öppna. FAD-01 är pausad.

**Nytt fynd FAD-135.** Backendens rollkontroller och sessionskontext kunde tidigare använda samma tekniska namn för egna roller och systemroller. Databasändringen reserverar systemrollernas namn och skiljer befintliga egna roller från systemroller. Ett återställningsbart databastest verifierar att en äldre egen roll med samma namn inte får ägarens behörighet.

## Database verification

All 90 migrations applied to embedded PostgreSQL with compatible local Auth and Storage schema fixtures. All 24 SQL suites passed, including schema, RLS, runtime function grants and table grants/guards, plus targeted checks for listing availability and termination, owner/property boundaries, favorite state, work orders, maintenance replay, webhook fan-out and inbound retries, tenant import identity, invitation revocation, payment currency, portal document access and co-tenant access. Favorite state was a separate synthetic database fixture.

Clean-install replay needed a narrow change to the historical `20260814083604_foreign_key_indexes.sql` migration. Its optional index is still created where the legacy `PasswordResetToken` table exists. The production migration ledger contains `20260814092840_note_permission_realignment`. Its actual grant statement and effective ACL were checked with read-only SQL. The local chain now includes that version with an enum-existence guard for clean replay and retains the later idempotent reconciliation. No migration was applied to production.

## Application verification

CI uses the repository's Node 22.16.0. The combined command passed lint, typecheck, 166 unit tests and the production build. The concurrency command passed static analysis. The final production build passed local HTTP checks for twelve public routes and returned 404 for unavailable listings and properties using synthetic Supabase responses. This does not exercise signed-in browser interactions or the actual Storage upload service.

## Remaining release gates

- The Supabase branch `release-verification-20261127` now has the release schema and all 27 SQL suites pass. The full browser journey still needs a Vercel preview connected to this branch and disposable owner, scoped employee, applicant and tenant accounts.
- Exercise real 15 MB listing and 10 MB maintenance uploads, media cache invalidation, email and webhook delivery. Validate desktop and mobile interaction and actual contention in the test environment.
- The signing source and finalization migrations cover document/version binding in the hosted SQL suite. Verify the signer and counter-signer journey, delivery and retrieval of the signed PDF and evidence report in the deployed application before sign-off (FAD-28, FAD-34).
- Review remaining findings against the master plan and distinguish code changes from hosted acceptance. Production deployment remains pending.

The release adds a forward migration moving `btree_gist` out of the public API schema and distinguishes the application migration role from Supabase's managed role when asserting default function privileges. The application function allowlists still cover all functions in `public`.

Hosted queue tests found that timestamp rounding at insert could delay a job's first claim in the same transaction. The queue defaults now truncate to millisecond precision and both hosted retry/dispatch suites pass. The Vercel production signing pepper is configured. Production app mail requires a verified FaddeBo sender and a Resend API key, and now fails explicitly without the key instead of logging the message as a substitute for delivery on Vercel production.

## Uppföljning på main

- FAD-01: Koden visar kontors- och journummer endast när ett matchande, konfigurerat nummer finns. De tidigare platshållarna filtreras bort på felanmälan, kontaktsidan och i sidfoten. Riktiga nummer behöver fortfarande bekräftas för att visas.
- FAD-11: Den alternativa acceptansen i åtgärdsplanen är uppfylld. Portalen visar Sparade sökningar och länkar till aktuella träffar. Aviseringsstatus har tagits bort.
- FAD-12: Bokning, väntelista, avbokning, schemaläggning och in-/utflyttningschecklistor finns i applikationen. SQL-sviten för visning och flyttflöde passerar. Inloggad acceptans i den driftsatta appen återstår.
- FAD-85: Formuläret anger uttryckligen att digital ansökan gäller en ensam sökande. Det uppfyller det dokumenterade alternativet för tydlighet. En verifierad digital medsökandeprocess återstår.
- FAD-06, 36, 88, 126 och 128 har kvarstående behov. Nästa steg är att komplettera verkliga fastighetsfoton och verifiera fastighetsidentiteter, fastställa hur signeringsbevis hanteras vid avbruten signering och fastställa vad som får gallras samt när.

- FAD-126: Den publika katalogen grupperar poster med samma gatuadress och ort. Namn, byggnadsår och individuella länkar finns kvar för varje post. Faktisk fastighetsidentitet behöver bekräftas innan några poster ändras i databasen.

- FAD-36: Admin kan öppna signeringsunderlaget även för delvis signerade avtal och se om den aktuella signeringsversionens tidsfrist har passerat. Underlaget och signaturerna bevaras. Ett delvis signerat ärende frisläpps fortfarande aldrig automatiskt. Nästa steg är att besluta om arbetsflödet för avslut eller förlängning av dessa ärenden.

- FAD-06: Fastighetsadmin kan ladda upp ett foto direkt. Bildformat kontrolleras mot filens innehåll, uppladdning kräver redigeringsbehörighet och bildrutten lämnar bara ut det foto som den publika fastighetsposten pekar på. Äldre HTTPS-adresser fortsätter att fungera. Faktiska foton behöver fortfarande laddas upp för de befintliga fastigheterna.

- FAD-36: Behörig avtalshandläggare kan ge återstående signatärer sju nya dagar när fristen för ett delvis signerat, reserverat avtal har gått ut. Databasen behåller signeringssessionen, dokumentversionen och befintliga signaturer, förlänger reservationen i samma transaktion och loggar ändringen. Avslut av delvis signerade avtal ingår fortfarande inte.

- FAD-85: Huvudsökanden kan skapa en engångskod för en medsökande innan ansökan går vidare till kvalificering eller erbjudande. Koden delas av huvudsökanden, gäller sju dagar och måste accepteras av ett konto i samma organisation med den verifierade e-postadress som koden gäller. Medsökanden får delad ärendemetadata och kan inte återkalla huvudsökandens ansökan. Koden skickas inte automatiskt med e-post.

- FAD-36: Avtalshandläggare kan avsluta en utgången, delvis signerad signering efter uttrycklig bekräftelse. Sessionerna stängs, aktiv reservation släpps och kopplad ansökan kan gå tillbaka till granskning. Signaturer och avtalsversion bevaras.
- FAD-88: Gallringsöversyn låter systemadministratör ta bort en enskild bilaga från ett avslutat eller avvisat felärende när det registrerade bevarandedatumet passerat. En pausad körning kan slutföras och dokumentraden tas bort först efter att filen försvunnit. Övriga dokument kräver separat hantering. Systemadministratören kan även gallra nyttolast och feltext för slutbehandlade leveranser från avslutade webhookprenumerationer före ett angivet brytdatum. Leveranshistorikens metadata finns kvar.
