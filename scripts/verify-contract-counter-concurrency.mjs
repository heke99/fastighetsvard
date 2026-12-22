/** K42. Loopback-only test of the allocator shared by registration and offer acceptance. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { requireLocalDatabaseUrl } from "./lib/local-db-url.mjs";

const database = requireLocalDatabaseUrl(process.env.SUPABASE_DB_URL);
const requireExtra = createRequire(resolve(process.env.FADDEBO_TEST_NODE_MODULES ?? "node_modules", "counter-test.cjs"));
const { Client } = requireExtra("pg");
const connections = Array.from({length:3}, () => new Client({connectionString:database.href}));
const [owner, first, second] = connections;
const org = "k42-" + randomUUID();
const job = randomUUID();
let created = false;
try {
  await Promise.all(connections.map(client => client.connect()));
  await owner.query('INSERT INTO public."Organization"(id,name,"legalName") VALUES ($1,$2,$2)', [org,"Synthetic counter test"]);
  created = true;
  const prefix = (await owner.query("SELECT 'HK-'||to_char(CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm','YYYY')||'-' AS prefix")).rows[0].prefix;
  await owner.query(`INSERT INTO public."ImportJob"(id,"organizationId","importType",status,"totalRows","sourceRows","sourceExpiresAt")
    VALUES($1,$2,'tenants','RUNNING',1,$3,now()+interval '10 minutes')`,
    [job,org,JSON.stringify([{payload:{contractNumber:prefix+"1"}}])]);
  await Promise.all([first,second].map(client=>client.query("BEGIN; SET LOCAL statement_timeout='15s'")));
  const command = 'SELECT public.allocate_contract_number($1) AS number';
  const a = await first.query(command,[org]);
  assert.equal(a.rows[0].number, prefix + "000002");
  const pending = second.query(command,[org]).catch(error=>({error}));
  let blocked = false;
  const deadline = Date.now()+5000;
  while (Date.now()<deadline) {
    const state = await owner.query("SELECT $1::integer=ANY(pg_blocking_pids($2::integer)) AS waiting",[first.processID,second.processID]);
    if (state.rows[0].waiting) { blocked = true; break; }
    await delay(25);
  }
  assert.ok(blocked, "Second transaction must wait for the first allocation");
  await first.query("COMMIT");
  const b = await pending;
  if (b.error) throw b.error;
  assert.equal(b.rows[0].number,prefix+"000003");
  await second.query("COMMIT");
  const counter = await owner.query('SELECT value FROM public."Counter" WHERE "organizationId"=$1 AND key=$2',[org,"contract"]);
  assert.equal(Number(counter.rows[0].value),3);
  console.log("K42 passed. Two concurrent transactions waited and allocated distinct numbers after a manual reservation.");
} finally {
  await Promise.allSettled([first,second].map(client=>client.query("ROLLBACK")));
  try {
    if (created) {
      await owner.query('DELETE FROM public."ImportJob" WHERE id=$1 AND "organizationId"=$2',[job,org]);
      await owner.query('DELETE FROM public."Counter" WHERE "organizationId"=$1 AND key=$2',[org,"contract"]);
      await owner.query('DELETE FROM public."Organization" WHERE id=$1',[org]);
    }
  } finally {
    await Promise.allSettled(connections.map(client => client.end()));
  }
}
