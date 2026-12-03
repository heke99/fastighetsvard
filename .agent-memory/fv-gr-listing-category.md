# Annonskategori från objekttyp

SYS-25 gäller att objektet kunde annonseras under fel kategori och därmed visa
fel ansökningsformulär. Chromium på exakt PR #92 visade ett kontor i **Lediga
bostäder**, ett obligatoriskt fält för månadsinkomst för den sökande och fel
förval när ägaren duplicerade annonsen.

`APARTMENT`, `STUDENT` och `SHORT_TERM` hör till `RENTAL`. `COMMERCIAL`,
`OFFICE`, `RETAIL` och `WAREHOUSE` hör till `COMMERCIAL`. Admin visar härledd
kategori för nya och kopierade utkast. `create_admin_listing_once` använder
en databasstyrd mappning under lås och bevarar redan sparade kvitton. Samma
mappning avgör om en annons kan publiceras och ta emot ansökningar.

Migration `20261203123080` rättar bara felkategoriserade DRAFT/SCHEDULED utan
tidigare publicering, visning eller ansökan. Den loggar gammal och ny kategori
i `AuditEvent`. Andra felpar flaggas för ägaren och utesluts från publikt
intag. Befintliga ansökningar och erbjudanden behåller annonsen och kan gå
vidare. Efter avslutat ärende kan ägaren duplicera till rätt kategori.
Försäljningsannonser, parkeringsannonser och avslutad historik skrivs inte om.

Chromium på den lokala produktionsbyggnaden på port 3389 verifierade att
ägaren ser **Lokal** för kontor, kan skapa ett rätt kategoriserat utkast från
den äldre flaggade annonsen och kan publicera i **Lokaler**. En inloggad
sökande fick företagsformuläret. Den äldre länken tog inte längre emot nya
ansökningar.

Lokalt SQL verifierade alla sju typ-/kategoripar, nya ansökningar i båda
kategorierna, nekad ny ansökan på felpar och skickat erbjudande på den äldre
annonsen. Ett separat schema-först-prov omfattade ett äldre kvitto, tre
felkategoriserade annonser, ett utkast som rättades och ett redan skickat
erbjudande som accepterades efter migreringen. Testerna återställdes.

Före release, kör den skrivskyddade kontrollen i
`supabase/release/check-listing-category-rollout.sql` på aktuell katalog.
Dokumentera hanteringen om någon synlig annons kommer att döljas. Lokalt fick
kontrollen fem nollor utan testdata, och med syntetiska rader räknade den
3 avvikelser, 1 rättat utkast, 1 synlig annons att dölja, 1 pågående ansökan och
1 skickat erbjudande. Produktionskontroll och utrullning återstår.
