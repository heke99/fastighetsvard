# FAD-146: aktivera den förberedda releasegrinden

## Verifierat nuläge 2026-12-01

GitHubs grenmetadata visar `main` som oskyddad, med statuskontroller avstängda.
Listan över regler, inklusive ärvda regler, är tom. Den anslutna GitHub-appen
saknar repository administration; läsning av branch protection ger HTTP 403.
Det finns ingen tillgänglig administrativ skrivoperation i anslutningen.

CI kör `verify`, `database`, `security` och `e2e` på PR och push till `main`.
Databasjobbet skapar en isolerad Supabase-instans och kör alla SQL-sviter.
`security` är oberoende av de övriga jobbens resultat. E2E startar efter
databasjobbet. Grönt CI innebär ännu inte att GitHub avvisar en röd merge.

## En konkret administratörsåtgärd

En redan inloggad administratör kör följande från repots rot, efter att ha
granskat `.github/main-release-ruleset.json`:

```bash
gh api --method POST repos/heke99/fastighetsvard/rulesets \
  -H 'Accept: application/vnd.github+json' \
  -H 'X-GitHub-Api-Version: 2026-03-10' \
  --input .github/main-release-ruleset.json
```

Payloaden aktiverar en regel för `refs/heads/main` med tom bypass-lista.
Den kräver PR, aktuell bas och alla fyra kontroller från GitHub Actions,
vars app-ID `15368` lästes från de verkliga kontrollresultaten. PR krävs utan
ytterligare krav på antal granskare. Force-push och radering av `main` blockeras.
Kommandot kräver GitHub-behörigheten **Administration: write**. Det är förberett,
inte utfört. Om regeln redan skapats ska dess befintliga ID användas för en
granskad uppdatering; skapa inte dubbletter.

API-format och behörigheter: [GitHubs dokumentation för repository rulesets](https://docs.github.com/en/rest/repos/rules#create-a-repository-ruleset).

## Verifiera aktiveringen och den faktiska spärren

Spara regel-ID och svaret från aktiveringen. Läs sedan regeln och
`GET /repos/heke99/fastighetsvard/rules/branches/main`; kontrollera aktiv
main-regel, samtliga fyra appbundna statuskrav och aktuell bas. Verifiera
bypass-listan med administratörens läsbehörighet: GitHub kan utelämna fältet
för läsare utan skrivbehörighet, vilket inte bevisar en tom lista.

Öppna därefter en tillfällig PR med ett avsiktligt felande, syntetiskt test.
Registrera dess exakta SHA, röda kontroll och GitHubs blockerade mergestatus.
Kontrollera samtidigt att det oberoende säkerhetsjobbet faktiskt kördes.
Försök inte framtvinga merge och låt aldrig det negativa testet nå `main`.
Stäng test-PR:n efter dokumenterat resultat. Ett verkligt grönt PR-huvud ska
kunna mergas med förväntad SHA och därefter få grön CI på exakt merge-SHA.

## Produktionsgrinden och återställningen återstår som egna bevis

Vercel måste kräva separat promotion och knyta kandidaten till samma merge-SHA
som klarade `verify`, `database`, `security` och `e2e` på `main`.
Läs aktuell projektinställning, kandidatens READY-status och commit före
promotion. Läs tillbaka samtliga avsedda alias efteråt. En preview-kontroll
eller grönt CI för en annan revision är otillräckligt.

Visa att en kandidat med röd eller saknad kontroll avvisas av det faktiskt
använda promoteflödet utan att produktionsalias ändras. Registrera dessutom en
genomförd rollbackövning med tidigare mål, återställd revision och kontroll av
återställd funktion. Om spärren bara utgörs av operatörens manuella kontroll,
eller rollback endast beskrivits, kvarstår den delen av FAD-146.

FAD-146 får inte markeras helt verifierad förrän aktiverat regelskydd, negativt
merge-/promotionprov, grön leverans och rollbackövning har egna utförda bevis.
