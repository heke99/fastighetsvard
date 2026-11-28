import { readFileSync } from "node:fs";
function findings(path) {
  const report = JSON.parse(readFileSync(path, "utf8"));
  if (report.error || !report.vulnerabilities || !report.metadata?.vulnerabilities) throw new Error("Dependency audit result missing or invalid");
  const result = new Set();
  for (const [name, entry] of Object.entries(report.vulnerabilities)) {
    if (!["high", "critical"].includes(entry.severity)) continue;
    for (const via of entry.via ?? []) {
      const advisory = typeof via === "string" ? via : via.url ?? via.source;
      if (!advisory) throw new Error("Missing advisory identifier");
      result.add(JSON.stringify([name,entry.severity,advisory]));
    }
  }
  return result;
}
const base = findings(process.argv[2]);
const head = findings(process.argv[3]);
const introduced = [...head].filter(id => !base.has(id));
if (introduced.length) { console.error("New high or critical dependencies:", introduced); process.exit(1); }
console.log("No newly introduced high/critical dependency advisories.");
