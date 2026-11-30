const baseUrl = (process.env.E2E_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const pages = [
  ["/", "Hitta hem hos FaddeBo"],
  ["/lediga-bostader", "Lediga bostäder"],
  ["/felanmalan", "Felanmälan"],
  ["/kontakt", "Kontakta oss"],
  ["/boenderegler", "Boenderegler och praktiska råd"],
  ["/intresseanmalan", "Intresseanmälan"],
  ["/logga-in", "Logga in"],
  ["/skapa-konto", "Skapa konto"],
];
let failed = false;
for (const [path, heading] of pages) {
  try {
    const response = await fetch(`${baseUrl}${path}`, { redirect: "manual" });
    const html = await response.text();
    const headings = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)]
      .map((match) => match[1].replace(/<[^>]*>/g, "").trim());
    if (path === "/kontakt") {
      const cards = [...html.matchAll(/<div class="card p-5">([\s\S]*?)(?=<div class="card p-5">|$)/g)].map(match => match[1]);
      const leasing = cards.find(card => card.includes(">Uthyrning</h2>"));
      const maintenance = cards.find(card => card.includes(">Felanmälan</h2>"));
      if (!leasing || !["/intresseanmalan","/lediga-bostader","/lokaler"].every(href => leasing.includes('href="' + href + '"')) || !maintenance || !["/felanmalan","/boenderegler"].every(href => maintenance.includes('href="' + href + '"'))) {
        console.error("Kontaktsidans direkta länkar saknas"); failed = true;
      }
    }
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
      const response = await fetch(baseUrl + "/hero/" + name + "-" + size + ".webp");
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!response.ok || !response.headers.get("content-type")?.includes("image/webp") || bytes.subarray(0,4).toString() !== "RIFF" || bytes.subarray(8,12).toString() !== "WEBP") throw Error("invalid photo");
      console.log("Hero photo OK: " + name + "-" + size);
    } catch (error) { console.error("Hero photo failed",name,size,error);failed=true; }
  }
}
if (failed) process.exit(1);
