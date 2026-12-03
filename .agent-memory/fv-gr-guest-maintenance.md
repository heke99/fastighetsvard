# Guest maintenance

## FV-GR-021 property selection

The ordinary guest case no longer serializes the entire property and unit catalogue into the detail page. Staff search by address and city in stable pages of 20, always limited to the case's organization and brand. Only choosing a property loads its registrable units. The operator must explicitly verify the address/location before saving. The existing locked database command continues validating the case version, organization, brand, unit membership and any master-key permission. Targeted query tests and typecheck cover page bounds and location authorization. The ordinary Chromium test passed on integrated revision 942c62f with a synthetic 20+1 result set, lazy units, a manual confirmation and scoped saved property and unit.

## FV-GR-022 guest replies

The ordinary maintenance admin thread stores guest-visible comments and queue intent in one transaction. The authenticated command verifies role, organization and open guest case, and replays a durable receipt for the same operation and body. Internal notes never enter this flow. The maintenance outbox freezes provider input before sending, rechecks the guest recipient on retry, and distinguishes queued and final mail state on each rendered comment. A real provider is required to mark a guest reply handed over. PostgreSQL with authenticated app claims verifies role and organization denial, replay, changed-body conflict, single shared comment and single outbox row. Targeted worker tests cover escaped rendering, replay after uncertain delivery and recipient changes. The same authenticated Chromium run on 942c62f verified the visible pending reply and exactly one scoped queue row for the synthetic recipient. Real external provider delivery was not run.

## FV-GR-067 rolling deployment of the mail worker

A database-first rollout must leave the two-argument claim RPC on its historical event set. Earlier app workers cannot render newly introduced guest replies or maintenance status mail. The current worker explicitly uses a new three-argument overload that permits these event types. The original signature delegates with the extended set disabled, so that it remains safe if the application is rolled back. PostgreSQL verifies that only the extended worker can claim the synthetic guest reply.

## FV-GR-088 preparation retries and FV-GR-089 guest-created webhooks

The four-argument `claim_maintenance_mail` overload records `preparing` in the same row update as the first claim for a worker that opts into snapshot-based delivery. Legacy signatures keep their original event sets and leave delivery phase untouched. The current worker records the snapshot and `prepared` before the provider call. A lost claim or temporary snapshot write failure can retry while the job remains in `preparing`. Legacy retries without reliable preparation evidence or a complete provider snapshot remain subject to review. A prepared retry uses the original provider input and idempotency key within the existing time window.

`submit_public_intake` activates the transactional creation trigger for a new guest maintenance request and restores the caller's setting afterward. PostgreSQL verified one creation webhook for the same operation, ordinary mail intents for guest and interest forms, the public receipt and no delivery to a different organization. Rerun `verify_maintenance_mail_preparation.sql`, `verify_public_guest_intake.sql`, `verify_guest_maintenance_reply.sql`, `verify_portal_maintenance.sql` and `verify_function_grants.sql` after related changes. Apply `20261203123140` before deploying the worker with the new claim arguments.

## FV-GR-122 återläsning av en sparad felanmälan

I [CI-körningen för PR #96](https://github.com/heke99/fastighetsvard/actions/runs/47123804072/job/144316639087) misslyckades `current_staff_maintenance_queue` utan en databaskod. Next visade en felsida efter att den publika felanmälan hade sparats. Det gick att återskapa på `00cee18` med ett syntetiskt HTTP 502 från den lokala gatewayen. Dokumentet hade HTTP 200 och saknade fastighetssökningen.

`listAdminMaintenance` försöker läsa det enskilda ärendet en gång till efter ett nätverksfel, HTTP 502–504 eller PostgreSQL 57014. Samma roll, ärende och filter används i nästa anrop. En personfiltrerad läsning körs en gång eftersom den kan skriva åtkomstlogg. Ett kvarstående fel loggas med status och kod. Ingen databasmigration behövs.

Med ett injicerat HTTP 502 följt av riktig lokal PostgREST visade Chromium det sparade gästärendet för en inloggad ägare. Flödet sökte över två sidor, kopplade vald fastighet och lägenhet och köade gästsvar. Ett kvarstående 502 visade felsidan efter exakt två försök. `verify_maintenance_staff_state.sql`, `verify_public_guest_intake.sql` och `verify_guest_maintenance_reply.sql` passerade lokalt, liksom 39 fokuserade enhetstester, typkontroll och lint. Det ordinarie webbläsarprovet skiljer nu på omdirigering, felsida och saknat ärende innan det använder fastighetssökningen.

## FV-GR-123 jourväg och FV-GR-124 fältfel i publika formulär

Den publika felanmälan visar jourvägledningen före formuläret med samma
`EmergencyContact` som Mina sidor och kontaktsidan. Texten är en del av
sidans introduktion. Formulären för felanmälan och intresseanmälan ger
fältanpassade svenska meddelanden från en bestämd lista för respektive schema.
Interna fältnamn och råa valideringsmeddelanden skickas inte som fältfeedback.
Radioalternativens meddelanden kopplas till respektive fältgrupp.

29 riktade tester passerade lokalt. De visar rätt jourlänk och nödnummer före
formuläret samt svenska fel för ogiltigt telefonnummer, för kort beskrivning,
saknat nyckelval och fel i intresseformuläret. Valideringsfelen uppstår före
databasanrop. Ingen migration krävs. Kör samlat produktionsbygge och granska
den publika sidan efter integration med kvittensändringen.
