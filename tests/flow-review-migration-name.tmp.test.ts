import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
it("generates the next flow-review migration filename with the repository's pinned Supabase CLI",()=>{
 const root=mkdtempSync(join(tmpdir(),"faddebo-migration-name-"));
 try {
  mkdirSync(join(root,"supabase","migrations"),{recursive:true});
  const cli=resolve("node_modules/.bin/supabase");
  const options={cwd:root,encoding:"utf8" as const,timeout:15000};
  execFileSync(cli,["--help"],options);
  execFileSync(cli,["migration","--help"],options);
  execFileSync(cli,["migration","new","--help"],options);
  execFileSync(cli,["migration","new","flow_review_listing_and_interest"],options);
  const names=readdirSync(join(root,"supabase","migrations"));
  expect(names).toHaveLength(1);
  console.log("FLOW_REVIEW_MIGRATION_FILENAME "+names[0]);
 } finally {rmSync(root,{recursive:true,force:true});}
},60000);
