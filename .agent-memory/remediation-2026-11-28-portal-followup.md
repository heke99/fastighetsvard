# Uppföljning för portal och katalog

FAD-162 delar favoritstatus och vänteläge mellan kort för samma annons.
FAD-163 visar antalet kommande visningar. Bokning av sjätte tiden återstår att prova.
FAD-236 länkar den redan behörighetskontrollerade ansökningskvittensen till rätt kort.

FAD-221 visar aktiva filter direkt, återger våningsgränsen och behåller vald ort även när den saknas i aktuell ortlista. Parkering visar enbart stödda filter. Renderingsprov täcker kataloganrop och paginering.
FAD-229 tillåter radbrytning även i obrutna felärendemeddelanden för hyresgäst och admin. Viewportprov återstår.
FAD-177 har nya renderingsprov för läs- och skrivläge. End-to-end-prov för åtkomst och ändringar återstår.

Webbläsaracceptans och leverans till main återstår för denna arbetskopia.

FAD-164 leder från Senast publicerade till en gemensam katalog för hyresbostäder och lokaler. Renderingsprov täcker kategorier och filtrerad paginering.
FAD-165 visar den tidiga primära ansökningslänken på mobil och sidopanelens primära länk på desktop. Viewportprov med representativ annons återstår.
FAD-191: Regressionstest täcker numeriskt noll, strängnoll och null i serializerade avtal, objekt och annonser. Prov genom autentiserad API-rutt återstår.

FAD-182: Prenumerationsstatus uppdateras med ett villkorat databasanrop. Regressionstest täcker upprepad avstängning, uttrycklig aktivering samt organisations- och pensionsfilter på anropet.
FAD-183: API-nyckelåtgärden validerar behörigheter och IP-adresser före skrivning. Regressionstest täcker ogiltiga värden, dubbletter samt giltig IPv4 och IPv6. Formulärprov återstår.
FAD-184: Kostnadsfältet tillåter decimalpunkt och decimalkomma. Parserprovet täcker ören och avvisad precision. Mobilacceptans återstår.

FAD-174: Detalj och lista hämtar plats från samma organisationskontrollerade läsmodell. Repositoryprov täcker historisk bostad och fastighet för gemensamt utrymme.
FAD-180: Admin och API använder samma utgångsgräns. Prov täcker före, vid och efter utgång samt separata avstängda och revokerade lägen.
FAD-186: Intern rapport tar decimalpunkt och decimalkomma för tid och kostnad. Parserprov täcker full rapport. Databasacceptans för avslut och upprepad insändning återstår.

FAD-176: Entreprenörsvyn visar platsbeskrivningen från felanmälan tillsammans med adressen. Relaterade objekt och fastigheter kontrolleras mot arbetsorderns organisation. Stagingresa för bokning och omfördelning återstår.
FAD-179: Avtalslistan länkar direkt till signeringsunderlag för de avtalsstatusar där behörighetskontrollerad läsning returnerar underlaget. Nedladdningsacceptans återstår.
FAD-193: Båda bokningsformulären förifyller aktuell tid i svensk lokal tid. Testet täcker sommar- och vintertid. Konkurrerande ombokningar behöver fortfarande provas och statuskontrollen ensam skiljer inte två samtidiga ändringar i BOOKED.

FAD-159: För högt sidnummer med befintliga träffar visar en återgång till första sidan med samma filter. Renderingsprov passerade.
FAD-166: Regressionstest skyddar kortens begränsade projektion och sitemappens ID- och slugprojektion. Mätning av faktiska nyttolaster återstår.
FAD-167: Verifierade separata fastighetstitlar och kanoniska URL:er samt noindex när fastighet saknas. Katalogprov täcker två fastighetsvägar i sitemap. Produktionsprov efter avpublicering återstår.
FAD-169 och FAD-170: Huvudsökanden kan se och besvara ett giltigt erbjudande med sparade villkor från ansökningsdetaljen. Samma komponent visar svensk svarstid i lista och detalj. Renderingsprov täcker fullständiga och ofullständiga villkor samt tidszon. Inloggat acceptansprov återstår.

FAD-142: Regressionstest för rapportens valutaindelning bekräftar separat EUR 123,49 och SEK 100,00. Prov med faktiska kredit- och annulleringsposter återstår.
FAD-158: Mobilmenyn renderas på dokumentnivå och stängs vid övergång till desktop. Viewport- och fokusprov återstår.
FAD-214: Admin visar antalet accepterade medsökande tillsammans med den befintliga listan. Roll- och inbjudningsacceptans återstår.
FAD-223: Förstorade klickytor för statusbyte av ansökan och utfällbara annonsåtgärder. Mätning i webbläsare återstår.
FAD-231: Gemensam typad etikett särskiljer två objekt på samma adress. Objekttyp, fastigheter med lika namn och native select behöver fortsatt följas upp.

FAD-202: Regressionstest verifierar att User och Person får samma normaliserade, bokstavliga e-postmönster. Databasprov med närliggande identiteter återstår.
FAD-224: Regressionstest bekräftar att adminmenyn startar stängd och ligger i normalt dokumentflöde. Hit-test på långa formulär återstår.
FAD-225: Responsiva adminrader gäller även på surfplatta under 1024 CSS-pixlar. Webbläsarprov med riktiga poster återstår.
FAD-228: Entreprenörens rubrik kan radbrytas och navigeringen får egen rad på smala skärmar. Webbläsarprov med lång branding återstår.
FAD-235: Bekräftelse flyttar fokus till Avbryt. Escape eller Avbryt återställer fokus till ursprungsknappen. Renderingsprov verifierar att första trycket inte är en formulärsubmit. Interaktivt prov och Storage-acceptans återstår.

FAD-175: Test av arbetsorderns skapandekontroll täcker avbruten och fakturerad historik samt fortsatt spärr för aktiva order och stängda ärenden. Fullt skapandeprov återstår.
FAD-216: Återtagen uppsägningsbegäran visas som status i portalen utan tidigare föreslaget slutdatum. Ny begäran och samtidig insändning behöver provas i testmiljön.
FAD-219: Regressionstest för privat bilaga verifierar ny signering per klick och avvisning om läsrätten försvinner. Långlivad flik och faktisk Storage behöver provas.
FAD-226: Kortet för publicerade annonser skickar med status till annonslistan. Filtret tillämpas före paginering och följer med mellan sidor. Övriga nyckeltalslänkar behöver fortsatt avstämning.
FAD-245: Senaste lyckade synktid ändras bara när sparad jobbstatus är COMPLETED. Riktat test täcker lyckad, misslyckad och delvis lyckad synk.

FAD-149: Mockade 500 prenumerationer med leveransräkning över tio sidor. Tre tabellanrop per sida, inga radvisa anrop. Databaslatens ej mätt.
FAD-161: Renderingsprov med avslutad hyra bekräftar menyåtkomst till fakturor och felärenden. Flödet med faktiska sluträkningar och behörighetskontroll av nytt ärende återstår.
FAD-168: Signeringsinstruktionen visas bara när signering är tillgänglig. Portalen ger nästa steg när underlag finns men signering är spärrad. Exakt orsak och inloggat acceptansprov återstår.
FAD-188: Köprov med 48 timmar gammalt jobb verifierar nytt försök efter första felet och spärr när själva första leveransförsöket är för gammalt.
FAD-242: Repositoryprov verifierar avtal med samma referens i båda fälten och tvetydighet mellan två avtal. Verklig fakturaimport återstår att prova.

Sju fynd verifierades med syntetiska SQL-fixtures i isolerad Supabase. Alla fyra sviter passerade och rullades tillbaka.
- FAD-212: Tidig bokning återanvänds och länkas till ansökan vid ny bokningsbegäran. Avbokning och väntelista ingår.
- FAD-213: Väntelista befordras vid giltig visning men inte efter att annonsen slutförts. Ingen ny notis skapas i det senare fallet.
- FAD-215: BLOCKED kvarstår efter slutförd utflyttning. Begäran, bekräftelse och RENOVATING behöver ytterligare prov.
- FAD-243: Giltig kredit länkas till ursprungsfakturan. Fel kund eller valuta går till granskning.
- FAD-248: Databasen binder signaturen till aktuell version med huvudfil och bilaga. Verkliga filbytes, saknade bilagor och kontrasignering kräver separat acceptans.
- FAD-249: Upprepad verifiering ger samma signatur-ID och posten förekommer exakt en gång. Webbläsarens kvittens vid förlorat svar återstår.
- FAD-250: Gemensam databaskvot gäller per person, stoppar sjätte utskicket och återställs efter fönstret. Parallelltest och återkoppling i formuläret återstår.
