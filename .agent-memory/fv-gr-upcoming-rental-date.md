# FV-GR-094 – första lediga dag efter uppsägning

Avtalets sista dag ingår i avtalsperioden enligt den svenska kalenderdagen.
`20261203123110` härleder första lediga dag från kalenderdagen efter det
tidigaste av kontraktets slutdag och en godkänd uppsägnings slutdag. Ett senare
planerat objektdatum gäller. Utan uppsägning visas det manuellt angivna
datumet. En uppsägningsbegäran öppnar objektet för publik visning först när
den är godkänd.

`upcoming_unit_catalog` använder den effektiva tillgängligheten. Om objektet
har ett planerat överlämnande använder publiceringskontrollen samma undre
gräns. `current_listing_publication_readiness` i `20261203123120` ger den
interna förhandsvisningen det beräknade datumet.

På den lokala produktionsbyggnaden på port 3390 skickade en syntetisk
hyresgäst en uppsägning, och ägaren bekräftade den i admin. Startsidan höll
objektet dolt medan begäran väntade. Mina sidor visade avtalets sista dag
2026-12-31. Startsidan, förhandsvisningen och den publicerade annonsen visade
2027-01-01. Lokalt PostgreSQL bekräftade att den 31 december räknas som
belagd och den 1 januari som ledig. SQL-sviten täckte även ett senare manuellt
datum, ett saknat datum och ett separat objekt med manuellt datum.

FV-GR-113 / SYS-35 följs upp separat. `send_reviewed_rental_offer` nekade ett
erbjudande för exakt första lediga dagen när ett aktivt tillsvidareavtal hade
godkänd uppsägning. Det gav SQLSTATE `23P01` med `unit_not_available` och
sparade inget erbjudande. Det befintliga GiST-villkoret för bindande perioder
använder kontraktets `endDate`. En ändring av enbart erbjudandekommandona kan
därför inte leverera en accepterad reservation för detta fall. Utrullning av
ändrad avtalsperiod kräver separat verifiering av verkliga överlapp,
återtagna uppsägningar, pågående avflyttningar och återgång av appversion.
