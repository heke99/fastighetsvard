/** Consolidated original UI/UX acceptance. Isolated local services only. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {requireLocalDatabaseUrl} from './lib/local-db-url.mjs';

const requireExtra=createRequire(`${process.env.FADDEBO_TEST_NODE_MODULES??resolve('node_modules')}/uiux-loader.cjs`);
const {chromium}=requireExtra('playwright-core'),{Client}=requireExtra('pg');
const base=new URL(process.env.E2E_BASE_URL),api=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL),database=requireLocalDatabaseUrl(process.env.SUPABASE_DB_URL);
for(const url of [base,api])assert.ok(url.protocol==='http:'&&url.hostname==='127.0.0.1');
assert.ok(!process.env.VERCEL&&!process.env.VERCEL_ENV&&!process.env.RESEND_API_KEY?.trim(),'Hosted services and external mail are forbidden.');
const directory=process.env.FADDEBO_E2E_DIR??resolve('test-results/uiux-final'),evidence=`${directory}/uiux-final-evidence`;
mkdirSync(evidence,{recursive:true});
const fixtures=JSON.parse(readFileSync(`${directory}/fixtures.json`,'utf8'));
for(const account of Object.values(fixtures.accounts))assert.ok(account.email.endsWith('@example.invalid'),'Only synthetic accounts are allowed.');
const buildId=readFileSync('.next/BUILD_ID','utf8').trim();
assert.ok(process.env.FADDEBO_UIUX_EXPECTED_BUILD_ID&&buildId===process.env.FADDEBO_UIUX_EXPECTED_BUILD_ID,'An explicit accepted candidate build identity is required.');
const selected=new Set(process.argv.slice(2));
const db=new Client({connectionString:database.href});await db.connect();await db.query("SET TIME ZONE 'UTC'");
const browser=await chromium.launch({...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const sessions=new Map(),results=[],pageErrors=[],transportEvents=[];
const moduleSources=[];let activeModule=null;
const output=process.env.FADDEBO_UIUX_RESULT_FILE??`${directory}/uiux-final-functional.json`;
function save(){writeFileSync(output,JSON.stringify({at:new Date().toISOString(),buildId,moduleSources,results,pageErrors,transportEvents},null,2));}
function observe(page,role){
 page.on('pageerror',error=>pageErrors.push({role,message:error.message.slice(0,500)}));
 page.on('requestfailed',request=>transportEvents.push({role,event:'failed',method:request.method(),path:new URL(request.url()).pathname,error:request.failure()?.errorText}));
 page.on('response',response=>{if(response.status()>=400)transportEvents.push({role,event:'http',status:response.status(),path:new URL(response.url()).pathname});});
}
async function session(role){
 if(sessions.has(role))return sessions.get(role);
 assert.ok(fixtures.accounts[role],`Missing synthetic actor ${role}`);
 const context=await browser.newContext({baseURL:base.origin,viewport:{width:1440,height:1000},locale:'sv-SE',timezoneId:'Europe/Stockholm'});
 const page=await context.newPage();page.setDefaultTimeout(15000);observe(page,role);
 await page.goto('/logga-in',{waitUntil:'networkidle'});
 const form=page.locator('form').filter({has:page.getByLabel('Lösenord',{exact:true})});
 await form.getByLabel('E-postadress',{exact:true}).fill(fixtures.accounts[role].email);await form.getByLabel('Lösenord',{exact:true}).fill(fixtures.accounts[role].password);
 await form.getByRole('button',{name:'Logga in',exact:true}).click();await page.waitForURL(url=>!url.pathname.startsWith('/logga-in'),{timeout:30000});await page.waitForLoadState('networkidle');
 const value={page,context};sessions.set(role,value);return value;
}
async function visit(page,path){
 // An explicit fixture reset may leave a failed draft. Tests of the actual
 // unsaved-navigation interaction use click/back directly instead.
 const resetDialog=dialog=>dialog.type()==='beforeunload'?dialog.accept():dialog.dismiss();
 page.on('dialog',resetDialog);let response;
 try{response=await page.goto(path,{waitUntil:'networkidle',timeout:45000});}finally{page.off('dialog',resetDialog);}
 assert.equal(response?.status(),200,`${path}: expected HTTP200`);
 await page.locator('main').getByRole('heading',{level:1}).first().waitFor();
 // Automation must wait for the actual React host bindings before the first
 // controlled-input edit; an SSR field can be visible before it is interactive.
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('main input:not([type="hidden"]),main select,main textarea,main button')).filter(node=>{const r=node.getBoundingClientRect(),s=getComputedStyle(node);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}).every(node=>Object.keys(node).some(key=>key.startsWith('__reactProps$'))));
 const text=await page.locator('body').innerText();
 assert.ok(!/Application error:|Internal Server Error|Sidan kunde inte hämtas|Sidan kunde inte hittas/.test(text),`${path}: error UI`);
 return text;
}
async function poll(read,predicate,label,timeout=15000){const started=Date.now();let value;do{value=await read();if(predicate(value))return value;await new Promise(resolve=>setTimeout(resolve,150));}while(Date.now()-started<timeout);throw new Error(`${label}: expected state did not arrive`);}
async function scenario(name,run){
 if(selected.size&&![...selected].some(value=>name===value||name.startsWith(value)))return;
 const started=Date.now();
 try{const details=await run();results.push({name,result:'PASS',ms:Date.now()-started,harness:activeModule,details:details??null});console.log(`PASS ${name}`);}
 catch(error){results.push({name,result:'FAIL',ms:Date.now()-started,harness:activeModule,error:String(error.message).slice(0,1600)});console.log(`FAIL ${name}: ${String(error.message).slice(0,1200)}`);
  for(const [role,{page}]of sessions){await page.screenshot({path:`${evidence}/${name}-${role}-failure.png`,fullPage:true}).catch(()=>{});writeFileSync(`${evidence}/${name}-${role}-failure.txt`,`URL: ${page.url()}\n`+(await page.locator('body').innerText().catch(()=>'')));}
 }
 save();
 for(const {context}of sessions.values())await context.close().catch(()=>{});sessions.clear();
}
const context={scenario,session,visit,poll,db,fixtures,evidence,base:base.origin,api:api.origin};
try{
 for(const [file,entry]of [['e2e-uiux-runtime.mjs','runUiuxRuntimeScenarios'],['e2e-uiux-root.mjs','runUiuxRootScenarios'],['e2e-uiux-admin.mjs','runUiuxAdminScenarios'],['e2e-uiux-portal.mjs','runUiuxPortalScenarios']]){
  const path=resolve('scripts',file);if(!existsSync(path))throw new Error(`Required scenario module missing: ${file}`);
  activeModule={path:`scripts/${file}`,sha256:createHash('sha256').update(readFileSync(path)).digest('hex'),loadedAt:new Date().toISOString()};moduleSources.push(activeModule);
  const module=await import(path);await module[entry](context);
 }
}finally{save();for(const {context}of sessions.values())await context.close();await browser.close();await db.end();}
console.log(JSON.stringify({buildId,pass:results.filter(r=>r.result==='PASS').length,fail:results.filter(r=>r.result!=='PASS').length,pageErrors:pageErrors.length}));
if(results.some(result=>result.result!=='PASS')||pageErrors.length)process.exitCode=1;
