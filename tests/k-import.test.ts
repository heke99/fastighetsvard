import { expect, it } from "vitest";
import { importCorrectionPlan, decodeImportFile, importErrorCsvParts, importErrorCsv, parseImportSource, suggestImportMapping, mapImportSource, MAX_IMPORT_BYTES } from "@/lib/tenant-csv-ui";
import { prepareTenantImportRows, parseTenantCsv } from "@/lib/services/tenants";

const header = "firstName;lastName;unitNumber;contractStartDate;rent;phone";
const line = "Åsa;Öberg;1;2027-01-01;8000;+4670";
it("K26 requires explicit legacy decoding", () => {
  const latin = Uint8Array.from("Åsa Öberg", c => c.charCodeAt(0));
  expect(() => decodeImportFile(latin.buffer, "utf-8")).toThrow();
  expect(decodeImportFile(latin.buffer, "windows-1252")).toBe("Åsa Öberg");
  expect(decodeImportFile(new TextEncoder().encode("Åsa Öberg").buffer, "utf-8")).toBe("Åsa Öberg");
  expect(parseTenantCsv(header+"\n"+line.replace("Å","�")).errors).toHaveLength(1);
});
it("K24 proposes Swedish contact columns without choosing between duplicates", () => {
  expect(suggestImportMapping(["E-post","Telefon","Kundnummer"])).toMatchObject({email:"E-post",phone:"Telefon",externalCustomerId:"Kundnummer"});
  expect(suggestImportMapping(["E-post","email"]).email).toBe("");
});
it.each([0,1,49,50,51,2000,2001])("K28 enforces %i rows on both sides", count => {
 const csv = [header,...Array(count).fill(line)].join("\n");
 expect(Boolean(parseImportSource(csv).error)).toBe(!count || count > 2000);
 expect(Boolean(parseTenantCsv(csv).errors.length)).toBe(!count || count > 2000);
});
it("K60 K61 keeps all 2000 rows in readable parts and rejects broken controls", () => {
 const csv = [header,...Array(2000).fill(line+"0".repeat(300))].join("\n");
 const errors = Array.from({length:2000},(_,i)=>({row:i+1,status:"error",message:"Ö".repeat(120)}));
 const parts = importErrorCsvParts(csv,errors);
 expect(parts.length).toBeGreaterThan(1);
 const rows = parts.flatMap(part=>{
   expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(MAX_IMPORT_BYTES);
   const parsed=parseImportSource(part);
   expect(parsed.error).toBeUndefined();
   expect(mapImportSource(parsed,suggestImportMapping(parsed.headers)).error).toBeUndefined();
   return parsed.rows;
 });
 expect(rows.map(row=>Number(row[0]))).toEqual(errors.map(x=>x.row));
 expect(rows.every(row=>row.at(-1)?.startsWith("+46"))).toBe(true);
 const report = importErrorCsv(header+"\n"+line,errors.slice(0,1));
 expect(parseImportSource(report.replace(/;FaddeBoEscapedV1|;v1:5/g,"")).error).toBeTruthy();
});
it.each(["email","externalCustomerId"])("K22 K44 marks both conflicting %s rows across batches", key => {
 const csv=[header+";"+key+";externalSystem",...Array.from({length:51},(_,i)=>line.replace("Åsa",i===50?"Bo":"Åsa")+";"+(i===50?0:i)+"@example.invalid;source")].join("\n");
 const prepared=prepareTenantImportRows(parseTenantCsv(csv).rows);
 expect(prepared[0].inputError).toContain("51");
 expect(prepared[50].inputError).toContain("1");
 expect(prepared[49].inputError).toBeNull();
});

import { afterEach, vi } from "vitest";
import { parseContacts } from "@/lib/contact-import";
import { contactImportAllowed, assertContractImportRunning } from "@/lib/import-switches";
import { signTenantImportPreview, verifyTenantImportPreview } from "@/lib/services/tenants";
import { canRunImport } from "@/lib/tenant-import-limits";
afterEach(() => {vi.unstubAllEnvs();});

it("K01 keeps the channels separate and requires an explicit grant",()=>{
 vi.stubEnv("FADDEBO_CONTACT_IMPORT_ENABLED","false");
 expect(contactImportAllowed(["*"])).toBe(false);
 vi.stubEnv("FADDEBO_CONTACT_IMPORT_ENABLED","true");
 vi.stubEnv("FADDEBO_CONTRACT_IMPORT_PAUSED","true");
 expect(contactImportAllowed(["imports:*"])).toBe(false);
 expect(contactImportAllowed(["imports:contacts"])).toBe(true);
 expect(contactImportAllowed(["imports:create"])).toBe(false);
 expect(contactImportAllowed(["imports:contacts","imports:create"])).toBe(true);
 expect(assertContractImportRunning).toThrow(/pausad/);
 vi.stubEnv("FADDEBO_CONTRACT_IMPORT_PAUSED","false");
 expect(assertContractImportRunning).not.toThrow();
});
it("K01 permits only contact data and stable external references",()=>{
 const file = "Förnamn;Efternamn;E-post;Källsystem;Kundnummer;Telefon\nÅsa;Öberg;test@example.invalid;Test;123;+46";
 expect(parseContacts(file)).toEqual([{firstName:"Åsa",lastName:"Öberg",email:"test@example.invalid",externalSystem:"Test",externalCustomerId:"123",phone:"+46"}]);
 expect(()=>parseContacts(file.replace(";123;",";;"))).toThrow();
 expect(()=>parseContacts(file.replace("Telefon","Hyra"))).toThrow();
});
it("K23 K43 credentials bind operation and reviewed decisions",()=>{
 vi.stubEnv("SUPABASE_SECRET_KEY","test-key");
 const proof=signTenantImportPreview("org","actor","csv","retry:1:original");
 expect(verifyTenantImportPreview(proof,"org","actor","csv","retry:1:original")).toBe(true);
 for (const decision of ["retry:1:new","retry:2:original","contacts:original",""]) {
   expect(verifyTenantImportPreview(proof,"org","actor","csv",decision)).toBe(false);
 }
});
it("K28 suppresses import approvals when every row is skipped or invalid",()=>{
 expect(canRunImport([])).toBe(false);
 expect(canRunImport([{status:"skipped"},{status:"error"}])).toBe(false);
 expect(canRunImport([{status:"error"},{status:"created"}])).toBe(true);
});

it.each(["personalNumber","externalCustomerId","email"])("K44 holds even an identical repeated %s until the whole group is reviewed",key=>{
  const csv = [header+";"+key+";externalSystem",...["A","B"].map(unit=>line.replace(";1;",";"+unit+";")+";"+(key==="email"?"person@example.invalid":"123")+";test")].join("\n");
  const rows = prepareTenantImportRows(parseTenantCsv(csv).rows);
  expect(rows).toHaveLength(2);
  expect(rows.every(row=>row.inputError?.includes("1, 2"))).toBe(true);
});

import {tenantImportMessage} from "@/lib/tenant-import-progress";
it("K29 distinguishes pause, operator stop and source erasure",()=>{
 const checkpoint={id:"test",processedRows:50,totalRows:70,successRows:47,errorRows:3,skippedRows:0,rowResults:[],retainedUntil:"2030-01-01T10:00:00Z"};
 expect(tenantImportMessage({...checkpoint,complete:false,status:"RUNNING",pausedAt:"2029-12-30T10:00:00Z"})).toContain("Pausad. 50 av 70 rader klara. 20 obehandlade.");
 const stopped={...checkpoint,status:"FAILED",complete:true,finishReason:"operator" as const};
 expect(tenantImportMessage(stopped)).toContain("47 skapade, 20 obehandlade. Underlaget finns kvar");
 expect(tenantImportMessage({...stopped,retainedUntil:null})).toContain("har raderats");
});

it("K129 keeps a 750000 byte single-row correction importable without losing data", () => {
  const csv = '"firstName";"lastName";"unitNumber";"contractStartDate";"rent"\r\n"A";"' +
    "B".repeat(749907) + '";"C";"2026-01-01";"fel"';
  const errors = [{row:1,status:"error",message:"Ogiltig hyra. Använd exempelvis 8 500,50."}];
  expect(new TextEncoder().encode(csv).length).toBe(MAX_IMPORT_BYTES);
  const parts=importErrorCsvParts(csv,errors);
  expect(parts).toHaveLength(1);
  expect(new TextEncoder().encode(parts[0]).length).toBeLessThanOrEqual(MAX_IMPORT_BYTES);
  const source=parseImportSource(parts[0]);
  expect(source.error).toBeUndefined();
  expect(mapImportSource(source,suggestImportMapping(source.headers)).csv===csv).toBe(true);
});

it("K129 refuses unsafe compact files and never offers partial downloads", () => {
  const csv = header + "\nA;B;C;2026-01-01;fel;+4670\nA;" + "B".repeat(749850) + ";C;2026-01-01;fel;+4670";
  const errors = [1,2].map(row=>({row,status:"error",message:"Ö".repeat(100)}));
  expect(parseImportSource(csv).error).toBeUndefined();
  const plan=importCorrectionPlan(csv,errors);
  expect(plan.parts).toEqual([]);
  expect(plan.error).toContain("datarad 2");
});

it("K132 restores quoted whitespace in correction rows and escaped phone fields", () => {
  const csv = header + '\r\n" Åsa ";"Öberg ";1;2027-01-01;fel;" +4670 "';
  const [part]=importErrorCsvParts(csv,[{row:1,status:"error",message:"Ogiltig hyra"}]);
  expect(parseImportSource(part).rows[0].slice(2)).toEqual(parseImportSource(csv).rows[0]);
});
