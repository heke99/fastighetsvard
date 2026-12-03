const baseUrl = (process.env.E2E_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const pages = [
  ["/", "Din hyresvärd i Östergötland"],
  ["/lediga-bostader", "Lediga bostäder"],
  ["/lokaler", "Lediga lokaler"],
  ["/lediga-objekt", "Lediga bostäder och lokaler"],
  ["/felanmalan", "Felanmälan"],
  ["/kontakt", "Kontakta oss"],
  ["/bildkallor", "Bildkällor"],
  ["/vanliga-fragor", "Vanliga frågor"],
  ["/boenderegler", "Boenderegler och praktiska råd"],
  ["/intresseanmalan", "Intresseanmälan"],
  ["/logga-in", "Logga in"],
  ["/skapa-konto", "Skapa konto"],
];
let failed = false;
for (const [path, heading] of pages) {
  try {
    const response = await fetch(`${baseUrl}${path}`, { redirect: "manual", signal: AbortSignal.timeout(15000) });
    const html = await response.text();
    const headings = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)]
      .map((match) => match[1].replace(/<[^>]*>/g, "").trim());
    if (path === "/" && ((html.match(/href="\/bildkallor"/g)||[]).length < 2 || html.includes("Bearbetad bild") || html.includes("Foto: Dvortygirl"))) { console.error("Startsidan ska ha diskreta bildkällslänkar utan långa fotokrediter"); failed = true; }
    if (path === "/") {
      const hero = html.match(/<section\b[^>]*>[\s\S]*?<\/section>/g)
        ?.find(section => section.includes("Din hyresvärd i Östergötland")) ?? "";
      if ((hero.match(/<picture\b/g) ?? []).length !== 4 || /bildspel|föregående bild|nästa bild/i.test(hero)) {
        console.error("Startsidan ska visa alla fyra herobilder utan bildspelskontroller");
        failed = true;
      }
      const quickLinks = html.match(/<section\b[^>]*aria-label="Snabblänkar"[^>]*>[\s\S]*?<\/section>/)?.[0];
      const maintenanceLink = quickLinks?.match(/<a\b[^>]*href="\/felanmalan"[^>]*>[\s\S]*?<\/a>/)?.[0];
      if (!maintenanceLink?.includes("Anmäl fel i ditt boende</span>")) { console.error("Startsidans felanmälningslänk ska visa den korta beskrivningen"); failed = true; }
    }
    if (path === "/felanmalan") {
      const guidance = html.indexOf("Vid akuta fastighetsfel");
      const emergencyPhone = html.indexOf('href="tel:112"', guidance);
      const guestForm = html.indexOf('name="operationId"');
      if (guidance < 0 || emergencyPhone < guidance || guestForm < emergencyPhone) {
        console.error("Publik felanmälan ska visa akutvägledning före formuläret");
        failed = true;
      }
    }
    if (path === "/bildkallor" && (!["Jan Andersson (Janbanananas)","Dvortygirl","Thuresson","Fanny Schertzer","creativecommons.org/licenses/by/4.0/","creativecommons.org/licenses/by-sa/3.0/","creativecommons.org/licenses/by-sa/2.5/","commons.wikimedia.org/wiki/File:","Bearbetad bild"].every(value=>html.includes(value)) || (html.match(/<figure\b/g)||[]).length!==4)) { console.error("Fullständig bildattribution saknas"); failed = true; }
    if (path === "/kontakt") {
      const leasing = html.match(/<section id="uthyrning"[^>]*>[\s\S]*?<\/section>/)?.[0];
      const maintenance = html.match(/<section id="felanmalan"[^>]*>[\s\S]*?<\/section>/)?.[0];
      if (!leasing || !["/intresseanmalan","/lediga-bostader","/lokaler"].every(href => leasing.includes('href="' + href + '"')) || !html.includes("tel:112") || !maintenance || !["/felanmalan","/boenderegler","/mina-sidor/felanmalan"].every(href => maintenance.includes('href="' + href + '"'))) {
        console.error("Kontaktsidans direkta länkar saknas"); failed = true;
      }
    }
    if (path === "/vanliga-fragor" && !["/intresseanmalan","/felanmalan","/boenderegler"].every(href=>html.includes('href="' + href + '"'))) { console.error("Vanliga frågor saknar nya kontaktvägar"); failed = true; }
    if (path === "/boenderegler" && ([...html.matchAll(/<details\b/g)].length < 21 || !html.includes("Sök i boendehandboken") || !html.includes("tel:112"))) { console.error("Boendehandbokens innehåll eller kontaktvägar saknas"); failed = true; }
    if (response.status !== 200 || !headings.includes(heading)) {
      console.error(`${path}: expected HTTP 200 and heading "${heading}", received HTTP ${response.status}`);
      failed = true;
    } else {
      console.log(`${path}: ${response.status}`);
    }
  } catch (error) {
    console.error(`${path}: ${error instanceof Error ? error.message : String(error)}`);
    failed = true;
  }
}
for (const name of ["vadstena-vattern","skanninge-skenaan","skanninge-gamla-staden","sommen"]) {
  for (const size of [800,1600]) {
    try {
      const response = await fetch(baseUrl + "/hero/" + name + "-" + size + ".webp", { redirect: "manual", signal: AbortSignal.timeout(15000) });
      const bytes = Buffer.from(await response.arrayBuffer());
      if (response.status !== 200 || !response.headers.get("content-type")?.includes("image/webp") || bytes.subarray(0,4).toString() !== "RIFF" || bytes.subarray(8,12).toString() !== "WEBP") throw Error("invalid photo");
      console.log("Hero photo OK: " + name + "-" + size);
    } catch (error) { console.error("Hero photo failed",name,size,error);failed=true; }
  }
}
if (failed) process.exit(1);
