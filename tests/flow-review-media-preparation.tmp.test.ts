import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readdirSync, rmSync, copyFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
it("generates canonical isolated media migration filename",()=>{
 const root=mkdtempSync(join(tmpdir(),"faddebo-media-migration-"));
 try {
  mkdirSync(join(root,"supabase","migrations"),{recursive:true});
  const cli=resolve("node_modules/.bin/supabase");
  const options={cwd:root,encoding:"utf8" as const,timeout:15000};
  execFileSync(cli,["--help"],options);execFileSync(cli,["migration","--help"],options);execFileSync(cli,["migration","new","--help"],options);
  execFileSync(cli,["migration","new","flow_review_isolated_listing_media"],options);
  const names=readdirSync(join(root,"supabase","migrations"));expect(names).toHaveLength(1);console.log("FLOW_MEDIA_MIGRATION_FILENAME "+names[0]);
 } finally {rmSync(root,{recursive:true,force:true});}
},60000);
it("generates a pinned lockfile entry for local HEIC decoder",()=>{
 const root=mkdtempSync(join(tmpdir(),"faddebo-heic-lock-"));
 try {
  for(const name of ["package.json","package-lock.json"])copyFileSync(resolve(name),join(root,name));
  const before=JSON.parse(readFileSync(join(root,"package-lock.json"),"utf8"));
  execFileSync("npm",["install","--package-lock-only","--ignore-scripts","--save-exact","--no-audit","--no-fund","heic-to@1.6.7"],{cwd:root,encoding:"utf8",timeout:60000});
  const after=JSON.parse(readFileSync(join(root,"package-lock.json"),"utf8"));
  const changes=Object.keys(after.packages).filter(k=>k!==""&&JSON.stringify(before.packages[k])!==JSON.stringify(after.packages[k]));
  expect(changes).toEqual(["node_modules/heic-to"]);
  console.log("FLOW_HEIC_LOCK_ENTRY "+JSON.stringify(after.packages["node_modules/heic-to"]));
 }finally{rmSync(root,{recursive:true,force:true});}
},90000);
