/** Overlapping transactions for new UI/UX commands, disposable local DB only. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {requireLocalDatabaseUrl} from './lib/local-db-url.mjs';
const requireExtra=createRequire(`${process.env.FADDEBO_TEST_NODE_MODULES??resolve('node_modules')}/uiux-race-loader.cjs`),{Client}=requireExtra('pg');
const database=requireLocalDatabaseUrl(process.env.SUPABASE_DB_URL);assert.ok(database.pathname.startsWith('/faddebo_clean_'),'Use the separate clean verification database.');
const output=process.env.FADDEBO_E2E_DIR??resolve('test-results/uiux-final');mkdirSync(output,{recursive:true});
const db=new Client({connectionString:database.href});await db.connect();const results=[];
const org=`uiux-race-${randomUUID()}`,supplier=`${org}-supplier`,actor=`${org}-actor`,auth=randomUUID(),work=`${org}-work`,property=`${org}-property`,person=`${org}-person`,unit=`${org}-unit`,contract=`${org}-contract`;
async function connection(role='service_role'){
 const client=new Client({connectionString:database.href});await client.connect();await client.query("SET TIME ZONE 'UTC'; SET statement_timeout='15s'; BEGIN");await client.query(`SET LOCAL ROLE ${role}`);
 await client.query("SELECT set_config('request.jwt.claim.role',$1,true),set_config('request.jwt.claims',$2,true)",[role,JSON.stringify({role,...(role==='authenticated'?{sub:auth}:{})})]);return client;
}
async function contend(firstCommand,secondCommand,role='service_role'){
 const first=await connection(role),second=await connection(role);
 try{
  const a=await first.query(firstCommand);let settled=false;
  const pending=second.query(secondCommand).then(value=>({ok:true,value}),error=>({ok:false,code:error.code,message:error.message})).finally(()=>settled=true);
  let blocked=false;const started=Date.now();while(!settled&&Date.now()-started<5000){const state=(await db.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[second.processID])).rows[0];if(state?.wait_event_type==='Lock'){blocked=true;break;}await new Promise(resolve=>setTimeout(resolve,20));}
  assert.ok(blocked,'Second real transaction waits for the first uncommitted command');
  await first.query('COMMIT');const b=await pending;await second.query(b.ok?'COMMIT':'ROLLBACK');return{a,b,blocked};
 }finally{await first.query('ROLLBACK').catch(()=>{});await second.query('ROLLBACK').catch(()=>{});await first.end();await second.end();}
}
async function scenario(name,run){try{const details=await run();results.push({name,result:'PASS',details});console.log(`PASS ${name}`);}catch(error){results.push({name,result:'FAIL',message:error.message});console.log(`FAIL ${name}: ${error.message}`);}writeFileSync(`${output}/uiux-concurrency-results.json`,JSON.stringify({at:new Date().toISOString(),results},null,2));}
const photo=(phase,digest)=>({text:'SELECT public.register_contractor_work_order_photo($1,$2,$3,$4,$5,$6,$7,$8,$9) AS id',values:[org,actor,work,randomUUID(),phase,'race.png','image/png',100,digest]});
try{
 await db.query('INSERT INTO public."Organization"(id,name,"legalName") VALUES($1,$2,$2)',[org,'Isolated UIUX concurrency']);await db.query('INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES($1,$2,$1,$2,true)',[org,'Isolated UIUX concurrency']);
 await db.query('INSERT INTO public."Supplier"(id,"organizationId",name) VALUES($1,$2,$3)',[supplier,org,'Synthetic contractor']);await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',[auth,`${org}@example.invalid`]);
 await db.query('INSERT INTO public."User"(id,"authUserId","organizationId",email,"supplierId","emailVerifiedAt") VALUES($1,$2,$3,$4,$5,CURRENT_TIMESTAMP)',[actor,auth,org,`${org}@example.invalid`,supplier]);
 await db.query('INSERT INTO public."UserRole"("userId","roleId") SELECT $1,id FROM public."Role" WHERE slug=$2 AND "organizationId" IS NULL AND "isSystem"',[actor,'contractor']);
 await db.query('INSERT INTO public."WorkOrder"(id,"organizationId","supplierId","orderNumber",status,priority,title,description) VALUES($1,$2,$3,900001,$4,$5,$6,$6)',[work,org,supplier,'IN_PROGRESS','NORMAL','Isolated photo concurrency']);
 await db.query("SELECT set_config('request.jwt.claim.role','service_role',false),set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");
 await scenario('work-photo-quota-parallel',async()=>{
  for(let index=1;index<=4;index++)await db.query(photo('BEFORE',String(index).repeat(64)));
  const {a,b,blocked}=await contend(photo('BEFORE','5'.repeat(64)),photo('BEFORE','6'.repeat(64)));
  assert.ok(a.rows[0].id);assert.equal(b.ok,false);assert.equal(b.code,'PT409');assert.match(b.message,/work_order_photo_limit/);
  assert.equal((await db.query('SELECT count(*)::int n FROM public."Document" WHERE "workOrderId"=$1 AND "workOrderPhotoPhase"=$2',[work,'BEFORE'])).rows[0].n,5);
  return{blocked,documents:5,quotaEnforced:true};
 });
 await scenario('work-photo-identical-content-parallel',async()=>{
  const {a,b,blocked}=await contend(photo('AFTER','a'.repeat(64)),photo('AFTER','a'.repeat(64)));
  assert.equal(b.ok,true);assert.equal(a.rows[0].id,b.value.rows[0].id);
  assert.equal((await db.query('SELECT count(*)::int n FROM public."Document" WHERE "workOrderId"=$1 AND "workOrderPhotoPhase"=$2',[work,'AFTER'])).rows[0].n,1);
  assert.equal((await db.query('SELECT count(*)::int n FROM public."AuditEvent" WHERE "entityId"=$1 AND action=$2 AND "after"->>\'phase\'=$3',[work,'work_order_photo_added','AFTER'])).rows[0].n,1);
  return{blocked,documents:1,audits:1,sameReceipt:true};
 });
 await scenario('staff-message-send-replay-parallel',async()=>{
  await db.query('INSERT INTO public."Role"(id,"organizationId",name,slug) VALUES($1,$2,$3,$1)',[`${org}-sender-role`,org,'Synthetic sender']);
  await db.query('INSERT INTO public."RolePermission"("roleId",permission) VALUES($1,$2),($1,$3)',[`${org}-sender-role`,'messages:read','messages:create']);await db.query('INSERT INTO public."UserRole"("userId","roleId") VALUES($1,$2)',[actor,`${org}-sender-role`]);
  await db.query('INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES($1,$2,$3,$3,$3)',[property,org,'Synthetic property']);await db.query('INSERT INTO public."Person"(id,"organizationId","firstName","lastName") VALUES($1,$2,$3,$4)',[person,org,'Synthetic','Tenant']);
  await db.query('INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,status,address,city) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',[unit,org,property,'1','APARTMENT','RENTED','Synthetic']);
  await db.query(`INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",status,"startDate",rent) VALUES($1,$2,$3,$1,'ACTIVE',((CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date)-10,5000)`,[contract,org,unit]);await db.query('INSERT INTO public."ContractParty"("contractId","personId",role) VALUES($1,$2,$3)',[contract,person,'TENANT']);
  const previewConnection=await connection('authenticated');let preview;try{preview=(await previewConnection.query('SELECT public.preview_current_staff_message($1,false,1,NULL,$2,$3) AS value',[property,'Synthetic concurrent notice','This is an isolated in-app message only.'])).rows[0].value;await previewConnection.query('COMMIT');}finally{await previewConnection.end();}
  assert.equal(preview.recipientCount,1);const operation=randomUUID(),command={text:'SELECT public.send_current_staff_message($1,$2,$3,false,$4,$5) AS value',values:[property,'Synthetic concurrent notice','This is an isolated in-app message only.',preview.snapshot,operation]};
  const{a,b,blocked}=await contend(command,command,'authenticated');assert.equal(b.ok,true);assert.deepEqual(a.rows[0].value,b.value.rows[0].value);const batch=a.rows[0].value.batchId;
  assert.equal((await db.query('SELECT count(*)::int n FROM public."Message" WHERE "staffMessageBatchId"=$1',[batch])).rows[0].n,1);assert.equal((await db.query('SELECT count(*)::int n FROM public."AuditEvent" WHERE "entityId"=$1 AND action=$2',[batch,'staff_message_sent'])).rows[0].n,1);
  const events=(await db.query('SELECT status,"webhookEligible" FROM public."OutboxEvent" WHERE "aggregateId"=$1 AND "eventType"=$2',[batch,'staff_message.in_app_delivered'])).rows;assert.equal(events.length,1);assert.equal(events[0].status,'COMPLETED');assert.equal(events[0].webhookEligible,false);
  return{blocked,messages:1,audits:1,completedInAppReceipts:1,externalDelivery:false};
 });
}finally{await db.end();}
if(results.some(result=>result.result!=='PASS'))process.exitCode=1;
