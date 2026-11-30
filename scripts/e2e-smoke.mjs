const baseUrl = (process.env.E2E_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const pages = [
  ["/", "Hitta hem hos FaddeBo"],
  ["/lediga-bostader", "Lediga bostäder"],
  ["/felanmalan", "Felanmälan"],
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
if (failed) process.exit(1);
