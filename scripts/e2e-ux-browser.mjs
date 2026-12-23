/** Browser → server actions → local database acceptance. Requires e2e-ux-fixtures. */
import assert from 'node:assert/strict';
import { insertMaintenanceFixture } from "./lib/maintenance-fixtures.mjs";
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { requireLocalDatabaseUrl } from './lib/local-db-url.mjs';

const requireExtra=createRequire(`${process.env.FADDEBO_TEST_NODE_MODULES ?? resolve('node_modules')}/browser-loader.cjs`);
const { chromium }=requireExtra('playwright-core');
const { Client }=requireExtra('pg');
const base=new URL(process.env.E2E_BASE_URL);
const api=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const database=requireLocalDatabaseUrl(process.env.SUPABASE_DB_URL);
for(const url of [base,api])assert.equal(url.hostname,'127.0.0.1','Browser fixtures require an isolated local environment');
assert.equal(base.protocol,'http:');assert.equal(api.protocol,'http:');
const directory=process.env.FADDEBO_E2E_DIR ?? resolve('test-results/ux-e2e');
const fixtures=JSON.parse(readFileSync(`${directory}/fixtures.json`,'utf8'));
const evidence=`${directory}/evidence`;
mkdirSync(evidence,{recursive:true});
const selected=new Set(process.argv.slice(2));
const stageOReverify=process.env.FADDEBO_STAGE_O_REVERIFY==='true';
const db=new Client({connectionString:database.href});await db.connect();
await db.query("SET TIME ZONE 'UTC'");
const browser=await chromium.launch({...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const sessions=new Map(),results=[],pageErrors=[],transportEvents=[];
function observe(page,role){
 page.on('requestfailed',request=>transportEvents.push({role,event:'failed',method:request.method(),path:new URL(request.url()).pathname,error:request.failure()?.errorText}));
 page.on('response',response=>{if(response.status()>=400)transportEvents.push({role,event:'http',status:response.status(),path:new URL(response.url()).pathname});});
 page.on('console',message=>{if(message.type()==='error')transportEvents.push({role,event:'console',message:message.text().replace(/https?:\/\/[^\s]+/g,'[URL]').slice(0,500)});});
}

async function session(role){
 if(sessions.has(role))return sessions.get(role);
 const context=await browser.newContext({baseURL:base.origin,viewport:{width:1440,height:1000},locale:'sv-SE',timezoneId:'Europe/Stockholm'});
 const page=await context.newPage();page.setDefaultTimeout(15000);observe(page,role);
 page.on('pageerror',error=>pageErrors.push({role,message:error.message.slice(0,400)}));
 await page.goto('/logga-in',{waitUntil:'networkidle'});
 const form=page.locator('form').filter({has:page.getByLabel('Lösenord',{exact:true})});
 await form.getByLabel('E-postadress',{exact:true}).fill(fixtures.accounts[role].email);
 await form.getByLabel('Lösenord',{exact:true}).fill(fixtures.accounts[role].password);
 await form.getByRole('button',{name:'Logga in',exact:true}).click();
 await page.waitForURL(url=>!url.pathname.startsWith('/logga-in'),{timeout:30000});
 await page.waitForLoadState('networkidle');
 const value={page,context};sessions.set(role,value);return value;
}
async function visit(page,path){
 const response=await page.goto(path,{waitUntil:'domcontentloaded',timeout:45000});
 assert.ok(response&&response.status()===200,`${path}: HTTP ${response?.status()}`);
 await page.locator('main').getByRole('heading',{level:1}).first().waitFor();
 // Read-only hydration readiness: visible SSR controls must have their actual
 // React host bindings before automation edits a controlled value.
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('main input:not([type="hidden"]),main select,main textarea,main button')).filter(node=>{const r=node.getBoundingClientRect(),s=getComputedStyle(node);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}).every(node=>Object.keys(node).some(key=>key.startsWith('__reactProps$'))));
 const body=await page.locator('body').innerText();
 assert.ok(!/Application error:|Internal Server Error|Ett fel uppstod vid hämtning|Sidan kunde inte hämtas|Sidan kunde inte hittas/.test(body),`${path}: error UI`);
 return body;
}
async function poll(read,predicate,label,timeout=15000){
 const started=Date.now();let value;
 do {value=await read();if(predicate(value))return value;await new Promise(r=>setTimeout(r,150));}while(Date.now()-started<timeout);
 throw new Error(`${label}: expected database/UI state did not arrive`);
}
async function row(table,id){return (await db.query(`SELECT * FROM public."${table}" WHERE id=$1`,[id])).rows[0];}
async function insertLocalFixture(table,values){
 const names=Object.keys(values);
 return (await db.query(`INSERT INTO public."${table}" (${names.map(name=>`"${name}"`).join(',')}) VALUES (${names.map((_,i)=>`$${i+1}`).join(',')}) RETURNING *`,Object.values(values))).rows[0];
}
async function freshStageOApplication(){
 const tag=`${fixtures.prefix}-offer-${randomUUID().slice(0,8)}`;
 await db.query('BEGIN');
 try{
  const unit=await insertLocalFixture('Unit',{organizationId:fixtures.organizationId,propertyId:fixtures.propertyId,unitNumber:tag,type:'APARTMENT',status:'PUBLISHED',address:'Lokal offertgata 1',city:'Teststad',rent:7500,rooms:2,livingArea:55,availableFrom:new Date(Date.now()+40*86400000)});
  const listing=await insertLocalFixture('Listing',{organizationId:fixtures.organizationId,unitId:unit.id,title:tag,slug:tag,description:'Isolerad bostad för verklig erbjudandeacceptans efter integrerad portaländring.',category:'RENTAL',status:'PUBLISHED',rent:7500});
  const application=await insertLocalFixture('Application',{organizationId:fixtures.organizationId,listingId:listing.id,status:'UNDER_REVIEW',submittedAt:new Date(),consentGivenAt:new Date()});
  await insertLocalFixture('ApplicationMember',{applicationId:application.id,personId:fixtures.accounts.applicant.personId,role:'MAIN_APPLICANT'});
  await db.query('COMMIT');return application.id;
 }catch(error){await db.query('ROLLBACK');throw error;}
}
async function unavailable(response,label){
 const body=await response.text();
 assert.ok([403,404].includes(response.status())||body.includes('Sidan kunde inte hittas'),`${label}: expected denial, HTTP ${response.status()}`);
 return body;
}
async function openDetails(page,summary){
 const details=page.locator('details').filter({has:page.locator('summary').filter({hasText:summary})}).first();
 if(!await details.evaluate(element=>element.open))await details.locator(':scope > summary').click();
 return details;
}
async function createMaintenanceCase(label){
 const tenant=await session('tenant');const title=`${fixtures.prefix} ${label} ${Date.now()}`;
 await visit(tenant.page,`/mina-sidor/felanmalan/ny?objekt=${fixtures.tenantUnitId}`);
 await tenant.page.getByLabel('Var är felet?').selectOption(`unit:${fixtures.tenantUnitId}`);
 await tenant.page.getByRole('radio',{name:'VVS',exact:true}).check();
 await tenant.page.getByLabel('Rubrik').fill(title);await tenant.page.getByLabel(/^Beskrivning/).fill('Kranen droppar. Ett separat ärende för personlig läsning och vald servicefrist.');
 await tenant.page.getByLabel('Telefonnummer',{exact:true}).fill('0701234567');
 await tenant.page.getByRole('button',{name:'Skicka felanmälan',exact:true}).click();
 await tenant.page.getByRole('heading',{name:'Din felanmälan är mottagen',exact:true}).waitFor({timeout:30000});
 const rows=await poll(async()=>(await db.query('SELECT * FROM public."MaintenanceRequest" WHERE title=$1',[title])).rows,rows=>rows.length===1,'Fresh maintenance case created through UI');
 return rows[0];
}
async function residentReply(requestId,body){
 const tenant=await session('tenant');await visit(tenant.page,`/mina-sidor/felanmalan/${requestId}`);
 await tenant.page.getByLabel('Skriv till förvaltaren',{exact:true}).fill(body);
 await tenant.page.getByRole('button',{name:'Skicka svar',exact:true}).click();
 const rows=await poll(async()=>(await db.query('SELECT * FROM public."MaintenanceComment" WHERE "requestId"=$1 AND replace(body,chr(13)||chr(10),chr(10))=$2',[requestId,body])).rows,rows=>rows.length===1,'Resident reply saved with provenance');
 assert.equal(rows[0].authorPersonId,fixtures.accounts.tenant.personId);return rows[0];
}
async function maintenanceReceipts(requestId,role){
 return (await db.query('SELECT "commentId","snapshotHash" FROM public."MaintenanceCommunicationRead" WHERE "requestId"=$1 AND "userId"=$2',[requestId,fixtures.accounts[role].userId])).rows;
}
function actionReplayHeaders(request){
 const original=request.headers(),headers={origin:base.origin};
 for(const key of ['content-type','next-action','next-router-state-tree'])if(original[key])headers[key]=original[key];
 return headers;
}
async function scenario(name,run){
 if(selected.size&&!selected.has(name))return;
 const started=Date.now();
 try{await run();results.push({name,result:'PASS',ms:Date.now()-started});console.log(`PASS ${name}`);}
 catch(error){results.push({name,result:'FAIL',ms:Date.now()-started,error:String(error.message).slice(0,1600)});console.log(`FAIL ${name}: ${String(error.message).slice(0,1200)}`);
  for(const [role,{page}]of sessions){await page.screenshot({path:`${evidence}/${name}-${role}-failure.png`,fullPage:true}).catch(()=>{});writeFileSync(`${evidence}/${name}-${role}-failure.txt`,`URL: ${page.url()}\n`+(await page.locator('body').innerText().catch(()=>'')));}
 }
 writeFileSync(`${directory}/browser-results.json`,JSON.stringify({results,pageErrors,transportEvents},null,2));
 for(const {context}of sessions.values())await context.close().catch(()=>{});sessions.clear();
}

await scenario('owner-navigation',async()=>{
 const {page}=await session('owner');assert.equal(new URL(page.url()).pathname,'/admin');
 const paths=['/admin','/admin/fastigheter','/admin/objekt','/admin/annonser','/admin/felanmalan','/admin/arbetsorder','/admin/hyresgaster','/admin/ansokningar','/admin/avtal','/admin/fakturor','/admin/uppsagningar','/admin/entreprenorer','/admin/rapporter','/admin/revisionslogg','/admin/installningar','/admin/anvandare','/admin/integrationer','/admin/api-nycklar','/admin/webhooks'];
 for(const path of paths){await visit(page,path);assert.ok(await page.locator('h1').count(),`${path}: visible page title`);}
 await visit(page,'/admin');await page.screenshot({path:`${evidence}/owner-dashboard.png`,fullPage:true});
});

await scenario('portal-navigation',async()=>{
 const {page}=await session('tenant');
 for(const path of ['/mina-sidor','/mina-sidor/boende','/mina-sidor/felanmalan','/mina-sidor/avtal','/mina-sidor/fakturor','/mina-sidor/dokument','/mina-sidor/meddelanden','/mina-sidor/profil','/mina-sidor/bevakningar','/mina-sidor/favoriter','/mina-sidor/ansokningar']){
  await visit(page,path);assert.ok(await page.locator('h1').count(),`${path}: page title`);
 }
 await visit(page,'/mina-sidor');await page.screenshot({path:`${evidence}/tenant-dashboard.png`,fullPage:true});
});

await scenario('document-filter-paging-download',async()=>{
 const {page,context}=await session('tenant');await visit(page,`/mina-sidor/dokument?q=${fixtures.prefix}`);
 assert.equal(await page.getByRole('heading',{level:2,name:new RegExp(`^${fixtures.prefix}`)}).count(),50);
 await page.getByRole('link',{name:'Nästa',exact:true}).click();await page.waitForURL(url=>url.searchParams.get('sida')==='2');
 await poll(()=>page.getByRole('heading',{level:2,name:new RegExp(`^${fixtures.prefix}`)}).count(),count=>count===6,'Second document page rendered');
 assert.equal(await page.getByRole('heading',{level:2,name:new RegExp(`^${fixtures.prefix}`)}).count(),6);
 await page.getByLabel('Dokumenttyp',{exact:true}).selectOption('FLOORPLAN');
 await page.getByRole('button',{name:'Visa dokument',exact:true}).click();await page.waitForURL(url=>url.searchParams.get('typ')==='FLOORPLAN'&&!url.searchParams.has('sida'));
 await poll(()=>page.getByRole('heading',{level:2,name:new RegExp(`^${fixtures.prefix}`)}).count(),count=>count===1,'Document type filter rendered');
 assert.equal(await page.getByRole('heading',{level:2,name:new RegExp(`^${fixtures.prefix}`)}).count(),1);assert.match(await page.locator('main').innerText(),/Planritning/);
 assert.ok(!new URL(page.url()).searchParams.has('sida'));
 await page.getByLabel('Sök titel eller avtalsnummer').fill('matchar-inte');
 await page.getByRole('button',{name:'Visa dokument',exact:true}).click();await page.getByText('Inga dokument matchar ditt urval.',{exact:true}).waitFor();
 assert.match(await page.locator('main').innerText(),/Inga dokument matchar/);
 await visit(page,`/mina-sidor/dokument?q=${fixtures.prefix}`);
 const downloadPromise=page.waitForEvent('download');
 await page.getByRole('link',{name:new RegExp(`Ladda ner ${fixtures.prefix}`)}).first().click();
 const download=await downloadPromise;await download.saveAs(`${evidence}/downloaded-document.pdf`);
 assert.match(readFileSync(`${evidence}/downloaded-document.pdf`,'utf8'),/^%PDF/);
 const other=await session('otherTenant');
 const denied=await other.context.request.get(`/mina-sidor/dokument/${fixtures.documentId}/fil`,{maxRedirects:0});assert.ok([403,404].includes(denied.status()),`Other organization document: ${denied.status()}`);
 const authorized=await context.request.get(`/mina-sidor/dokument/${fixtures.documentId}/fil?ladda-ner=1`);assert.equal(authorized.status(),200);
});

await scenario('message-read-isolation',async()=>{
 const {page}=await session('tenant');
 await db.query('UPDATE public."Message" SET "readAt"=NULL WHERE id=ANY($1::text[])',[[fixtures.messageId,fixtures.secondMessageId]]);
 await visit(page,'/mina-sidor/meddelanden');
 assert.equal((await row('Message',fixtures.messageId)).readAt,null);
 assert.equal((await row('Message',fixtures.secondMessageId)).readAt,null);
 await page.getByRole('link').filter({has:page.getByRole('heading',{name:`${fixtures.prefix} Välkommen hem`,exact:true})}).click();
 await poll(()=>row('Message',fixtures.messageId),r=>r.readAt!==null,'Opened message read receipt');
 assert.equal((await row('Message',fixtures.secondMessageId)).readAt,null);
 await visit(page,'/mina-sidor/meddelanden?olasta=1');
 assert.ok(!(await page.locator('main').innerText()).includes(`${fixtures.prefix} Välkommen hem`));
 assert.ok((await page.locator('main').innerText()).includes(`${fixtures.prefix} Nästa meddelande`));
 await db.query('UPDATE public."Notification" SET "readAt"=NULL WHERE id=$1',[fixtures.notificationId]);
 await visit(page,'/mina-sidor/meddelanden?typ=notiser&olasta=1');assert.equal((await row('Notification',fixtures.notificationId)).readAt,null);
 await page.getByRole('link').filter({has:page.getByRole('heading',{name:`${fixtures.prefix} Information`,exact:true})}).click();
 await poll(()=>row('Notification',fixtures.notificationId),r=>r.readAt!==null,'Opened notification receipt');assert.equal((await row('Message',fixtures.secondMessageId)).readAt,null);
});

await scenario('listing-autosave-and-conflict',async()=>{
 const {page,context}=await session('owner');const path=`/admin/annonser/${fixtures.draftListingId}`;
 await visit(page,path);const other=await context.newPage();await visit(other,path);
 const title=`${fixtures.prefix} Sparad i webbläsaren ${Date.now()}`;const staleTitle=`${fixtures.prefix} Inaktuell flik ${Date.now()}`;
 try{
 await page.getByLabel('Rubrik *',{exact:true}).fill(title);
 await poll(()=>row('Listing',fixtures.draftListingId),r=>r.title===title,'Draft autosave');
 await page.getByText('Alla ändringar är sparade',{exact:true}).waitFor();
 await other.getByLabel('Rubrik *',{exact:true}).fill(staleTitle);
 await other.locator('main').getByRole('alert').waitFor();assert.match(await other.locator('main').getByRole('alert').innerText(),/någon annan|ändrats|uppdaterats|ladda om|samtidigt/i);
 assert.equal((await row('Listing',fixtures.draftListingId)).title,title);
 assert.equal(await other.getByLabel('Rubrik *',{exact:true}).inputValue(),staleTitle);
 }catch(error){writeFileSync(`${evidence}/listing-stale-tab.txt`,await other.locator('body').innerText());throw error;}finally{await other.close();}
 await page.reload({waitUntil:'networkidle'});assert.equal(await page.getByLabel('Rubrik *',{exact:true}).inputValue(),title);
 await page.screenshot({path:`${evidence}/listing-editor.png`,fullPage:true});
});

await scenario('property-and-organization-scope',async()=>{
 const anonymous=await browser.newContext({baseURL:base.origin});
 const anonymousResponse=await anonymous.request.get('/admin/annonser/objektsok?q=test');assert.equal(anonymousResponse.status(),401);await anonymous.close();
 const {page,context}=await session('scoped');
 const body=await visit(page,'/admin/annonser');assert.ok(body.includes(`${fixtures.prefix} published`));assert.ok(!body.includes(`${fixtures.prefix} excluded`));assert.ok(!body.includes(`${fixtures.prefix} foreign`));
 const response=await context.request.get(`/admin/annonser/objektsok?q=${fixtures.prefix}`);assert.equal(response.status(),200);
 const payload=await response.json();const serialized=JSON.stringify(payload);assert.ok(serialized.includes(fixtures.listingUnitId));assert.ok(!serialized.includes(fixtures.excludedUnitId));assert.ok(!serialized.includes(fixtures.foreignUnitId));
 for(const path of [`/admin/annonser/${fixtures.excludedListingId}`,`/admin/annonser/${fixtures.foreignListingId}`,`/admin/objekt/${fixtures.foreignUnitId}`,`/admin/fastigheter/${fixtures.foreignPropertyId}`]){
  const result=await context.request.get(path,{maxRedirects:0});const deniedBody=await result.text();assert.ok([303,307,308,403,404].includes(result.status())||deniedBody.includes('Sidan kunde inte hittas'),`${path}: ${result.status()}`);
 }
 const manager=await session('manager');await visit(manager.page,'/admin/sok?q=Skyddat');assert.ok(!(await manager.page.locator('main').innerText()).includes('Får ej läcka'));
 const denied=await manager.context.request.get(`/admin/hyresgaster/${fixtures.protectedPersonId}`);const deniedBody=await unavailable(denied,'Protected person');assert.ok(!deniedBody.includes('Får ej läcka'));
 const tenant=await session('tenant');await visit(tenant.page,'/admin');assert.equal(new URL(tenant.page.url()).pathname,'/mina-sidor');
});

await scenario('mobile-navigation-and-overflow',async()=>{
 const {page}=await session('tenant');await page.setViewportSize({width:390,height:844});
 for(const path of ['/mina-sidor','/mina-sidor/fakturor',`/mina-sidor/fakturor/${fixtures.invoiceId}`,'/mina-sidor/dokument','/mina-sidor/meddelanden',`/mina-sidor/felanmalan/${fixtures.requestId}`]){
  await visit(page,path);const sizes=await page.evaluate(()=>({width:window.innerWidth,scroll:document.documentElement.scrollWidth}));assert.ok(sizes.scroll<=sizes.width+1,`${path}: horizontal overflow ${JSON.stringify(sizes)}`);
 }
 await page.screenshot({path:`${evidence}/tenant-maintenance-mobile.png`,fullPage:true});await page.setViewportSize({width:1440,height:1000});
 const owner=await session('owner');await owner.page.setViewportSize({width:390,height:844});
 for(const path of ['/admin','/admin/annonser','/admin/felanmalan','/admin/hyresgaster','/admin/installningar']){
  await visit(owner.page,path);const sizes=await owner.page.evaluate(()=>({width:window.innerWidth,scroll:document.documentElement.scrollWidth}));assert.ok(sizes.scroll<=sizes.width+1,`${path}: horizontal overflow ${JSON.stringify(sizes)}`);
 }
 await owner.page.screenshot({path:`${evidence}/owner-mobile.png`,fullPage:true});await owner.page.setViewportSize({width:1440,height:1000});
 if(stageOReverify){
  await owner.page.setViewportSize({width:900,height:1000});
  for(const path of ['/admin/annonser','/admin/ansokningar','/admin/avtal','/admin/fakturor','/admin/arbetsorder']){
   await visit(owner.page,path);assert.ok(await owner.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${path}: tablet horizontal overflow`);
  }
  await owner.page.screenshot({path:`${evidence}/stage-o-admin-tablet.png`,fullPage:true});await owner.page.setViewportSize({width:1440,height:1000});
 }
});

await scenario('public-catalog-gallery-and-mobile-menu',async()=>{
 const context=await browser.newContext({baseURL:base.origin,viewport:{width:390,height:844},locale:'sv-SE'});const page=await context.newPage();page.setDefaultTimeout(15000);observe(page,'public');
 try{
  await visit(page,'/lediga-bostader?balcony=1');assert.ok(await page.getByLabel('Balkong',{exact:true}).isChecked());
  assert.ok(await page.locator('details').filter({has:page.locator('summary').filter({hasText:'Fler filter'})}).evaluate(element=>element.open));
  console.log('Public filter link',await page.getByRole('link',{name:/Ta bort filter:.*Balkong/i}).getAttribute('href'));
  await page.getByRole('link',{name:/Ta bort filter:.*Balkong/i}).click();console.log('Public URL after chip click',page.url());await page.waitForURL(url=>!url.searchParams.has('balcony'));
  await visit(page,`/lediga-bostader?q=${fixtures.prefix}&page=99`);await page.getByText(/^Den här resultatsidan finns inte/).waitFor();
  await page.getByRole('link',{name:'Till första resultatsidan',exact:true}).click();await page.waitForURL(url=>!url.searchParams.has('page')||url.searchParams.get('page')==='1');
  assert.equal(new URL(page.url()).searchParams.get('q'),fixtures.prefix,'First-page recovery preserves the original search filter');
  await page.getByRole('link',{name:`Läs mer om ${fixtures.prefix} Publik katalogbostad`,exact:true}).waitFor();
  await page.getByRole('button',{name:'Meny',exact:true}).click();const menu=page.getByRole('dialog',{name:'Mobilmeny',exact:true});await menu.waitFor();
  await menu.getByRole('link',{name:'Lediga bostäder',exact:true}).click();await menu.waitFor({state:'hidden'});assert.equal(new URL(page.url()).pathname,'/lediga-bostader');
  if(stageOReverify){
   await page.getByRole('button',{name:'Meny',exact:true}).click();await menu.waitFor();await page.setViewportSize({width:1440,height:1000});await menu.waitFor({state:'hidden'});
   assert.notEqual(await page.evaluate(()=>document.body.style.overflow),'hidden','Desktop resize releases the mobile scroll lock');await page.setViewportSize({width:390,height:844});
   const slug=`${fixtures.prefix}-stage-o-commercial`;let commercial=(await db.query('SELECT id,title FROM public."Listing" WHERE slug=$1',[slug])).rows[0];
   if(!commercial){
    const unit=await insertLocalFixture('Unit',{organizationId:fixtures.organizationId,propertyId:fixtures.propertyId,unitNumber:slug,type:'COMMERCIAL',status:'PUBLISHED',address:'Lokal testgata 2',city:'Teststad',rent:8800,livingArea:80});
    commercial=await insertLocalFixture('Listing',{organizationId:fixtures.organizationId,unitId:unit.id,title:`${fixtures.prefix} Blandad kataloglokal`,slug,description:'Lokal för verifiering av den blandade publicerade katalogen.',category:'COMMERCIAL',status:'PUBLISHED',rent:8800});
   }
   await visit(page,`/lediga-objekt?q=${fixtures.prefix}`);
   await page.getByRole('link',{name:`Läs mer om ${fixtures.prefix} Publik katalogbostad`,exact:true}).waitFor();
   await page.getByRole('link',{name:`Läs mer om ${commercial.title}`,exact:true}).waitFor();
  }
  await visit(page,`/annons/${fixtures.catalogSlug}`);
  await page.getByRole('button',{name:'Förstora Balkong mot gården',exact:true}).click();
  const gallery=page.getByRole('dialog',{name:`${fixtures.prefix} Publik katalogbostad`,exact:true});await gallery.waitFor();
  await page.keyboard.press('ArrowRight');await gallery.getByRole('status').filter({hasText:'Bild 2 av 2'}).waitFor();
  await page.keyboard.press('ArrowLeft');await gallery.getByRole('status').filter({hasText:'Bild 1 av 2'}).waitFor();
  const photo=await context.request.get(await gallery.getByRole('link',{name:'Öppna originalbild (ny flik)',exact:true}).getAttribute('href'));assert.equal(photo.status(),200);assert.match(photo.headers()['content-type'],/^image\//);
  await page.keyboard.press('Escape');await gallery.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Förstora Planritning två rum',exact:true}).click();const floorplan=page.getByRole('dialog',{name:`Planritning för ${fixtures.prefix} Publik katalogbostad`,exact:true});await floorplan.waitFor();await floorplan.getByRole('button',{name:'Stäng',exact:true}).click();await floorplan.waitFor({state:'hidden'});
  const size=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert.ok(size.scroll<=size.width+1);
  await page.screenshot({path:`${evidence}/public-listing-mobile.png`,fullPage:true});
 }catch(error){writeFileSync(`${evidence}/public-gallery-failure.txt`,`URL: ${page.url()}\n`+await page.locator('body').innerText());await page.screenshot({path:`${evidence}/public-gallery-failure.png`,fullPage:true});throw error;}finally{await context.close().catch(()=>{});}
});

await scenario('admin-search-and-query-filters',async()=>{
 const {page}=await session('owner');
 if(stageOReverify){const {runStageOApiKeyScenario}=await import('./e2e-stage-o-api-keys.mjs');await runStageOApiKeyScenario({session,visit,poll,row,fixtures,db,evidence});}
 for(const path of [`/admin/anvandare?q=${fixtures.prefix}`,'/admin/anvandare?q=Skyddat','/admin/api-nycklar?status=active','/admin/api-nycklar?status=expired','/admin/api-nycklar?status=revoked','/admin/avtal?status=move_in_30_days','/admin/uppsagningar?period=30','/admin/webhooks?leveransstatus=failed#leveranser','/admin/integrationer?jobbstatus=failed#synklogg',`/admin/entreprenorer?q=${fixtures.prefix}`,`/admin/arbetsorder?status=active&entreprenor=${fixtures.supplierId}&tid=upcoming`,`/admin/felanmalan?fastighet=${fixtures.propertyId}&lage=RECEIVED`,`/admin/ansokningar?annons=${fixtures.publishedListingId}`]){
  await visit(page,path);assert.equal(await page.locator('main').getByRole('alert').count(),0,`${path}: unexpected query error`);
 }
 await visit(page,`/admin/sok?q=${fixtures.prefix}`);
 assert.equal(await page.locator('main').getByRole('alert').count(),0,'Global search queries');
 assert.ok(!(await page.locator('main').innerText()).includes(`${fixtures.prefix} Hemlig fastighet`));
 const propertySection=page.getByRole('region',{name:/^Fastigheter \(/});
 if(await propertySection.getByRole('link',{name:'Visa alla',exact:true}).count()){
  await propertySection.getByRole('link',{name:'Visa alla',exact:true}).click();
  await page.waitForURL(url=>url.searchParams.get('typ')==='properties'&&url.searchParams.get('q')===fixtures.prefix);
 }
 await page.getByRole('link',{name:new RegExp(`${fixtures.prefix} Björken`)}).waitFor();
 assert.ok(!(await page.locator('main').innerText()).includes(`${fixtures.prefix} Hemlig fastighet`));
 await visit(page,'/admin/annonser?vy=ny');
 await page.getByLabel('Hitta objekt',{exact:true}).fill(`${fixtures.prefix}-102`);
 await poll(()=>page.getByLabel('Välj objekt',{exact:true}).locator('option').allTextContents(),items=>items.some(item=>item.includes(`${fixtures.prefix}-102`)),'Remote unit search');
 await page.getByLabel('Välj objekt',{exact:true}).selectOption(fixtures.listingUnitId);
 await page.getByLabel('Hitta objekt',{exact:true}).fill('inget-matchar-detta');
 await page.getByText('Inga matchande objekt. Prova ett annat objektsnummer eller en annan adress.').waitFor();
 assert.equal(await page.getByLabel('Välj objekt',{exact:true}).inputValue(),fixtures.listingUnitId);
});

await scenario('listing-object-switch-does-not-carry-over-content-or-files',async()=>{
 const {page}=await session('owner');
 await visit(page,`/admin/annonser?vy=ny&objekt=${fixtures.listingUnitId}`);
 await page.getByLabel('Rubrik',{exact:true}).fill('Fel objekts rubrik');
 await page.getByLabel('Beskrivning',{exact:true}).fill('Denna text hör enbart till det första objektet.');
 await page.getByLabel('Hyra (kr/mån)',{exact:true}).fill('12345');
 await page.getByLabel('Bilder på objektet',{exact:true}).setInputFiles([{name:'old-unit.png',mimeType:'image/png',buffer:readFileSync(`${directory}/fixture.png`)}]);
 await page.getByLabel('Hitta objekt',{exact:true}).fill(`${fixtures.prefix}-catalog`);
 const picker=page.getByLabel('Välj objekt',{exact:true});
 await poll(()=>picker.locator('option').allTextContents(),items=>items.some(item=>item.includes(`${fixtures.prefix}-catalog`)),'Second authorized object is available');
 page.once('dialog',dialog=>dialog.dismiss());
 await picker.selectOption(fixtures.catalogUnitId);
 assert.equal(await picker.inputValue(),fixtures.listingUnitId);
 assert.equal(await page.getByLabel('Rubrik',{exact:true}).inputValue(),'Fel objekts rubrik');
 page.once('dialog',dialog=>dialog.accept());
 await picker.selectOption(fixtures.catalogUnitId);
 assert.equal(await picker.inputValue(),fixtures.catalogUnitId);
 assert.notEqual(await page.getByLabel('Rubrik',{exact:true}).inputValue(),'Fel objekts rubrik');
 assert.notEqual(await page.getByLabel('Beskrivning',{exact:true}).inputValue(),'Denna text hör enbart till det första objektet.');
 assert.equal(await page.getByLabel('Hyra (kr/mån)',{exact:true}).inputValue(),'7600');
 assert.equal(await page.getByRole('button',{name:'Ta bort old-unit.png från urvalet',exact:true}).count(),0);
});

await scenario('floorplan-pdf-is-converted-to-static-image',async()=>{
 const {page}=await session('owner');
 const {createSigningPdfFixture}=await import('./fixtures/signing-pdf.mjs');
 await visit(page,`/admin/annonser?vy=ny&objekt=${fixtures.listingUnitId}`);
 await page.getByLabel('Planritningar',{exact:true}).setInputFiles({name:'plan.pdf',mimeType:'application/pdf',buffer:createSigningPdfFixture('Synthetic floorplan')});
 await page.getByRole('button',{name:'Ta bort plan-sida-1.png från urvalet',exact:true}).waitFor({timeout:30000});
 assert.ok(await page.getByRole('img',{name:'Förhandsvisning: plan-sida-1.png',exact:true}).count());
});

await scenario('listing-creation-lost-response-retry',async()=>{
 const {page}=await session('owner');const title=`${fixtures.prefix} Återskapat svar ${Date.now()}`;
 await visit(page,`/admin/annonser?vy=ny&objekt=${fixtures.listingUnitId}`);
 await page.getByLabel('Rubrik',{exact:true}).fill(title);await page.getByLabel('Beskrivning',{exact:true}).fill('En unik annons vars första sparade serversvar försvinner under transport.');
 let committed=false;
 const match=url=>url.origin===base.origin&&url.pathname==='/admin/annonser';
 const handler=async route=>{
  if(!committed&&route.request().method()==='POST'&&route.request().headers()['next-action']){
   const response=await route.fetch();assert.equal(response.status(),200);committed=true;await route.abort('connectionfailed');
  }else await route.continue();
 };
 await page.route(match,handler);
 try{
  await page.getByRole('button',{name:'Skapa annons (utkast)',exact:true}).click();
  await page.locator('main').getByRole('alert').filter({hasText:'Svaret uteblev.'}).waitFor({timeout:30000});
  assert.ok(committed);assert.equal(await page.getByLabel('Rubrik',{exact:true}).inputValue(),title);assert.ok(await page.getByLabel('Rubrik',{exact:true}).isDisabled());
 }finally{await page.unroute(match,handler);}
 const listings=async()=>(await db.query('SELECT * FROM public."Listing" WHERE title=$1',[title])).rows;
 const first=await listings();assert.equal(first.length,1);assert.equal(first[0].status,'DRAFT');
 await page.getByRole('button',{name:'Kontrollera samma skapandeförsök igen',exact:true}).click();
 await page.getByRole('link',{name:'Fortsätt redigera och publicera',exact:true}).waitFor({timeout:30000});
 assert.equal((await listings()).length,1);assert.equal((await listings())[0].id,first[0].id);
 assert.equal((await db.query('SELECT id FROM public."AuditEvent" WHERE "entityId"=$1 AND action=$2',[first[0].id,'create'])).rowCount,1);
 await page.getByRole('link',{name:'Fortsätt redigera och publicera',exact:true}).click();
 await page.getByRole('heading',{name:'Hantera annons',exact:true}).waitFor();assert.equal(await page.getByLabel('Rubrik *',{exact:true}).inputValue(),title);
});

await scenario('listing-creation-partial-media-retry',async()=>{
 const {page,context}=await session('owner');const title=`${fixtures.prefix} Delvis sparade bilder ${Date.now()}`;
 const media=async()=>(await db.query('SELECT * FROM public."UnitMedia" WHERE "unitId"=$1',[fixtures.listingUnitId])).rows;
 const before=await media();let puts=0,missing=false;
 const handler=async route=>{
  if(route.request().method()==='PUT'&&++puts===2){
   // The browser receives upload acknowledgement but the stage is absent when
   // the real server finalizer reads it. This exercises partial finalization.
   missing=true;await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':base.origin},body:JSON.stringify({Key:'local-acceptance-missing-stage',Id:'local-acceptance-missing-stage'})});
  }else await route.continue();
 };
 await context.route('**/storage/v1/object/upload/sign/**',handler);
 try{
  await visit(page,`/admin/annonser?vy=ny&objekt=${fixtures.listingUnitId}`);await page.getByLabel('Rubrik',{exact:true}).fill(title);await page.getByLabel('Beskrivning',{exact:true}).fill('Ett enda annonsutkast med två filer, varav en saknad stagingblob behöver laddas upp igen.');
  await page.getByLabel('Bilder på objektet',{exact:true}).setInputFiles([{name:'retry-one.png',mimeType:'image/png',buffer:readFileSync(`${directory}/fixture.png`)},{name:'retry-two.png',mimeType:'image/png',buffer:readFileSync(`${directory}/fixture.png`)}]);
  await page.getByRole('button',{name:'Skapa annons (utkast)',exact:true}).click();
  await page.getByRole('link',{name:'Fortsätt redigera och publicera',exact:true}).waitFor({timeout:30000});assert.ok(missing);
 }finally{await context.unroute('**/storage/v1/object/upload/sign/**',handler);}
 const listings=async()=>(await db.query('SELECT * FROM public."Listing" WHERE title=$1',[title])).rows;
 const first=await listings();assert.equal(first.length,1);assert.equal((await media()).length,before.length+1);
 assert.equal(await page.getByRole('img',{name:/Förhandsvisning:/}).count(),1,'Only failed File remains in retry manifest');
 await page.getByRole('button',{name:'Slutför kvarvarande filer',exact:true}).click();
 await poll(media,items=>items.length===before.length+2,'Same missing stage reuploaded and adopted once',30000);
 await poll(()=>page.getByRole('img',{name:/Förhandsvisning:/}).count(),count=>count===0,'Final retry clears only completed files');
 const final=await listings();assert.equal(final.length,1);assert.equal(final[0].id,first[0].id);
 assert.equal((await db.query('SELECT id FROM public."AuditEvent" WHERE "entityId"=$1 AND action=$2',[first[0].id,'create'])).rowCount,1);
 await page.screenshot({path:`${evidence}/listing-create-recovery.png`,fullPage:true});
});

await scenario('listing-media-upload-order-caption',async()=>{
 const {page}=await session('owner');await visit(page,`/admin/annonser/${fixtures.draftListingId}`);
 const caption=`Ljust vardagsrum med två fönster ${Date.now()}`;
 await openDetails(page,/^Lägg till media$/);
 const getMedia=async()=>(await db.query('SELECT * FROM public."UnitMedia" WHERE "unitId"=$1 ORDER BY "sortOrder","createdAt",id',[fixtures.listingUnitId])).rows;
 const before=await getMedia();
 await page.getByLabel('Bilder',{exact:true}).setInputFiles([{name:'kok.png',mimeType:'image/png',buffer:readFileSync(`${directory}/fixture.png`)},{name:'vardagsrum.png',mimeType:'image/png',buffer:readFileSync(`${directory}/fixture.png`)}]);
 await poll(()=>page.getByRole('img',{name:/Förhandsvisning:/}).count(),count=>count===2,'Both selected image previews rendered');
 await page.getByRole('button',{name:'Ladda upp',exact:true}).click();
 const uploaded=await poll(getMedia,items=>items.length===before.length+2,'Signed staging upload + canonical media adoption',30000);
 await openDetails(page,/^Hantera bilder/);
 await page.getByRole('button',{name:'Flytta bild 1 framåt i ordningen',exact:true}).click();
 await poll(getMedia,items=>items[0].id===uploaded[1].id,'Media reorder');
 await page.getByLabel('Alternativtext',{exact:true}).first().fill(caption);
 await page.getByRole('button',{name:'Spara alternativtext',exact:true}).first().click();
 await poll(getMedia,items=>items[0].caption===caption,'Media alternative text');
 await page.getByRole('button',{name:`Förstora ${caption}`,exact:true}).click();
 assert.ok(await page.getByRole('dialog',{name:'Förstorad bild'}).isVisible());await page.getByRole('button',{name:'Stäng bild',exact:true}).click();
 await page.reload({waitUntil:'networkidle'});await openDetails(page,/^Hantera bilder/);assert.equal(await page.getByLabel('Alternativtext',{exact:true}).first().inputValue(),caption);
 const imagePath=await page.getByRole('button',{name:`Förstora ${caption}`,exact:true}).locator('img').getAttribute('src');assert.ok(imagePath);
 const imageResponse=await page.context().request.get(imagePath);assert.equal(imageResponse.status(),200);assert.match(imageResponse.headers()['content-type'],/^image\//);
 await page.screenshot({path:`${evidence}/listing-media.png`,fullPage:true});
});

await scenario('property-photo-adoption-and-cleanup',async()=>{
 const {page,context}=await session('owner');const path=`/admin/fastigheter/${fixtures.propertyId}`;
 async function upload(){
  await visit(page,path);await page.getByText('Redigera',{exact:true}).click();
  await page.getByLabel('Visa i den publika fastighetskatalogen',{exact:true}).uncheck();
  await page.getByLabel('Ladda upp fastighetsfoto',{exact:true}).setInputFiles(`${directory}/fixture.png`);
  const previous=(await row('Property',fixtures.propertyId)).photoUrl;
  await page.getByRole('button',{name:'Spara ändringar',exact:true}).click();
  return poll(()=>row('Property',fixtures.propertyId),r=>Boolean(r.photoUrl)&&r.photoUrl!==previous,'Property photograph upload/adoption',30000);
 }
 const first=await upload();const firstKey=`property-photos/${fixtures.propertyId}/${first.photoUrl.split('/').at(-1)}`;
 assert.equal((await db.query('SELECT * FROM public."ListingMediaDeletion" WHERE "storageKey"=$1',[firstKey])).rowCount,0,'Adopted photo no longer queued');
 assert.equal((await context.request.get(first.photoUrl)).status(),200);
 const manager=await session('manager');assert.equal((await manager.context.request.get(first.photoUrl)).status(),200,'Properties-read staff can preview private photo');
 const anonymous=await browser.newContext({baseURL:base.origin});assert.equal((await anonymous.request.get(first.photoUrl)).status(),404);await anonymous.close();
 for(const role of ['tenant','otherTenant']){const blocked=await session(role);assert.equal((await blocked.context.request.get(first.photoUrl)).status(),404,`${role} cannot read private property photo`);}
 const second=await upload();const secondKey=`property-photos/${fixtures.propertyId}/${second.photoUrl.split('/').at(-1)}`;
 assert.equal((await db.query('SELECT * FROM public."ListingMediaDeletion" WHERE "storageKey"=$1',[firstKey])).rowCount,1,'Replaced photo cleanup queued');
 assert.equal((await db.query('SELECT * FROM public."ListingMediaDeletion" WHERE "storageKey"=$1',[secondKey])).rowCount,0);
 const worker=await context.request.get('/api/internal/webhooks/process',{headers:{authorization:`Bearer ${process.env.CRON_SECRET}`}});assert.equal(worker.status(),200,'Local cleanup worker');
 await poll(async()=>(await db.query('SELECT * FROM public."ListingMediaDeletion" WHERE "storageKey"=$1',[firstKey])).rowCount,count=>count===0,'Old photo bytes removed by cleanup worker');
 assert.equal((await context.request.get(second.photoUrl)).status(),200);
});

await scenario('maintenance-create-upload-and-private-notes',async()=>{
 const tenant=await session('tenant');const owner=await session('owner');const title=`${fixtures.prefix} Webbläsarärende ${Date.now()}`;
 await visit(tenant.page,`/mina-sidor/felanmalan/${fixtures.requestId}`);
 const oldBody=await tenant.page.locator('main').innerText();assert.ok(oldBody.includes('Vi återkommer med en tid.'));assert.ok(!oldBody.includes('Intern kontroll som boende inte får se.'));
 await visit(tenant.page,`/mina-sidor/felanmalan/ny?objekt=${fixtures.tenantUnitId}`);
 await tenant.page.getByLabel('Var är felet?').selectOption(`unit:${fixtures.tenantUnitId}`);
 await tenant.page.getByRole('radio',{name:'VVS',exact:true}).check();
 await tenant.page.getByLabel('Rubrik').fill(title);await tenant.page.getByLabel(/^Beskrivning/).fill('Kranen i köket droppar. Test av bifogad bild och säker kommunikation.');
 await tenant.page.getByLabel('Telefonnummer',{exact:true}).fill('0701234567');
 await tenant.page.getByLabel('Bilder eller dokument',{exact:true}).setInputFiles(`${directory}/fixture.png`);
 await tenant.page.getByRole('button',{name:'Skicka felanmälan',exact:true}).click();
 await tenant.page.getByRole('heading',{name:'Din felanmälan är mottagen',exact:true}).waitFor({timeout:30000});
 const request=await poll(async()=>(await db.query('SELECT * FROM public."MaintenanceRequest" WHERE title=$1',[title])).rows,r=>r.length===1,'One maintenance request per submission');
 const id=request[0].id;assert.equal(request[0].personId,fixtures.accounts.tenant.personId);assert.equal(request[0].unitId,fixtures.tenantUnitId);
 const attachments=await poll(async()=>(await db.query('SELECT * FROM public."Document" WHERE "maintenanceRequestId"=$1',[id])).rows,rows=>rows.length===1,'One validated uploaded attachment');
 assert.ok(attachments[0].sha256&&attachments[0].storageKey);
 await tenant.page.getByRole('link',{name:'Öppna felanmälan',exact:true}).click();await tenant.page.waitForURL(url=>url.pathname===`/mina-sidor/felanmalan/${id}`);
 await tenant.page.getByLabel('Skriv till förvaltaren',{exact:true}).fill(`${fixtures.prefix} Delat boendesvar`);await tenant.page.getByRole('button',{name:'Skicka svar',exact:true}).click();
 await poll(async()=>(await db.query('SELECT * FROM public."MaintenanceComment" WHERE "requestId"=$1 AND body=$2',[id,`${fixtures.prefix} Delat boendesvar`])).rows,r=>r.length===1&&!r[0].isInternal,'Tenant reply saved');
 await visit(owner.page,`/admin/felanmalan?arende=${id}`);assert.ok((await owner.page.locator('main').innerText()).includes(`${fixtures.prefix} Delat boendesvar`));
 await owner.page.getByText(/^Interna anteckningar \(/).click();await owner.page.getByLabel('Ny anteckning',{exact:true}).fill(`${fixtures.prefix} Hemlig personalanteckning`);await owner.page.getByRole('button',{name:'Spara anteckning',exact:true}).click();
 await poll(async()=>(await db.query('SELECT * FROM public."Note" WHERE "entityId"=$1 AND body=$2',[id,`${fixtures.prefix} Hemlig personalanteckning`])).rows,r=>r.length===1,'Internal note saved');
 await owner.page.getByLabel('Skriv ett meddelande som hyresgästen ser',{exact:true}).fill(`${fixtures.prefix} Delat personalsvar`);await owner.page.getByRole('button',{name:'Skicka svar',exact:true}).click();
 await poll(async()=>(await db.query('SELECT * FROM public."MaintenanceComment" WHERE "requestId"=$1 AND body=$2',[id,`${fixtures.prefix} Delat personalsvar`])).rows,r=>r.length===1&&!r[0].isInternal,'Staff public reply saved');
 await tenant.page.reload({waitUntil:'networkidle'});const body=await tenant.page.locator('main').innerText();assert.ok(body.includes(`${fixtures.prefix} Delat personalsvar`));assert.ok(!body.includes('Hemlig personalanteckning'));
 const other=await session('otherTenant');const denied=await other.context.request.get(`/mina-sidor/felanmalan/${id}`);const deniedBody=await unavailable(denied,'Foreign maintenance');assert.ok(!deniedBody.includes(title));
 await tenant.page.screenshot({path:`${evidence}/maintenance-conversation.png`,fullPage:true});
 if(stageOReverify){
  const common=await insertMaintenanceFixture(db,{organizationId:fixtures.organizationId,propertyId:fixtures.propertyId,personId:fixtures.accounts.tenant.personId,title:`${fixtures.prefix} Gemensam plats ${Date.now()}`,description:'Isolerad kontroll av gemensam plats och orggräns.',category:'Övrigt',status:'RECEIVED',priority:'NORMAL',masterKeyAllowed:false});
  const property=await row('Property',fixtures.propertyId);await visit(tenant.page,`/mina-sidor/felanmalan/${common.id}`);assert.ok((await tenant.page.locator('main').innerText()).includes(`${property.address} · allmänt utrymme`));
  const foreign=await other.context.request.get(`/mina-sidor/felanmalan/${common.id}`);assert.ok(!(await unavailable(foreign,'Foreign common-area request')).includes(common.title));
 }
});

await scenario('listing-unsaved-navigation-cancel-race',async()=>{
 const {page}=await session('owner');const path=`/admin/annonser/${fixtures.draftListingId}`;
 for(const cancel of ['stay','escape']){
  await visit(page,path);
  let release,held=false,intercepted=false;
  const hold=new Promise(resolve=>{release=resolve;});
  const handler=async route=>{
   if(!intercepted&&route.request().method()==='POST'&&route.request().headers()['next-action']){
    intercepted=true;held=true;await hold;
   }
   await route.continue();
  };
  await page.route(`**${path}`,handler);
  const before=`${fixtures.prefix} Före avbruten navigering ${cancel} ${Date.now()}`;
  const after=`${fixtures.prefix} Fortsatt redigering ${cancel} ${Date.now()}`;
  try{
   await page.getByLabel('Rubrik *',{exact:true}).fill(before);
   await page.getByRole('link',{name:'Till annonser',exact:true}).click();
   const dialog=page.getByRole('dialog',{name:'Du har osparade ändringar'});
   await dialog.getByRole('button',{name:'Spara och fortsätt',exact:true}).click();
   await poll(async()=>held,Boolean,'Save request held before server commit');
   if(cancel==='stay')await dialog.getByRole('button',{name:'Stanna kvar',exact:true}).click();else await page.keyboard.press('Escape');
   await dialog.waitFor({state:'hidden'});
   await page.getByLabel('Rubrik *',{exact:true}).fill(after);
   release();
   await poll(()=>row('Listing',fixtures.draftListingId),item=>item.title===after,'Newer typing saved after cancelled navigation',30000);
   await page.getByText('Alla ändringar är sparade',{exact:true}).waitFor();
   assert.equal(new URL(page.url()).pathname,path,'Late save must not revive cancelled navigation');
   assert.equal(await page.getByLabel('Rubrik *',{exact:true}).inputValue(),after);
  }finally{release();await page.unroute(`**${path}`,handler);}
 }
 const savedTitle=`${fixtures.prefix} Sparad före navigering ${Date.now()}`;
 await page.getByLabel('Rubrik *',{exact:true}).fill(savedTitle);
 await page.getByRole('link',{name:'Till annonser',exact:true}).click();
 await page.getByRole('dialog',{name:'Du har osparade ändringar'}).getByRole('button',{name:'Spara och fortsätt',exact:true}).click();
 await page.waitForURL(url=>url.pathname==='/admin/annonser');assert.equal((await row('Listing',fixtures.draftListingId)).title,savedTitle);
 await visit(page,path);const discarded=`${fixtures.prefix} Ska inte sparas ${Date.now()}`;
 await page.getByLabel('Rubrik *',{exact:true}).fill(discarded);await page.getByRole('link',{name:'Till annonser',exact:true}).click();
 await page.getByRole('dialog',{name:'Du har osparade ändringar'}).getByRole('button',{name:'Lämna utan att spara',exact:true}).click();
 await page.waitForURL(url=>url.pathname==='/admin/annonser');assert.equal((await row('Listing',fixtures.draftListingId)).title,savedTitle);
});

await scenario('maintenance-partial-upload-retry',async()=>{
 const {page,context}=await session('tenant');const title=`${fixtures.prefix} Återförsök bilagor ${Date.now()}`;
 let puts=0,failed=false;
 const handler=async route=>{
  const request=route.request();
  if(request.method()==='PUT'&&++puts===2){
   failed=true;await route.fulfill({status:503,contentType:'application/json',headers:{'access-control-allow-origin':base.origin},body:JSON.stringify({statusCode:'503',error:'temporary_failure',message:'Temporary local acceptance failure'})});
  }else await route.continue();
 };
 await context.route('**/storage/v1/object/upload/sign/**',handler);
 try{
  await visit(page,`/mina-sidor/felanmalan/ny?objekt=${fixtures.tenantUnitId}`);
  await page.getByLabel('Var är felet?').selectOption(`unit:${fixtures.tenantUnitId}`);await page.getByRole('radio',{name:'VVS',exact:true}).check();
  await page.getByLabel('Rubrik').fill(title);await page.getByLabel(/^Beskrivning/).fill('Ett uppladdningsförsök avbryts och slutförs från mottagningskvittot.');
  await page.getByLabel('Bilder eller dokument',{exact:true}).setInputFiles([`${directory}/fixture.png`,`${directory}/fixture.pdf`]);
  await page.getByRole('button',{name:'Skicka felanmälan',exact:true}).click();
  await page.getByRole('heading',{name:'Din felanmälan är mottagen',exact:true}).waitFor({timeout:30000});
  assert.ok(failed,'Injected failure reached real browser storage PUT');
 }finally{await context.unroute('**/storage/v1/object/upload/sign/**',handler);}
 const requests=(await db.query('SELECT * FROM public."MaintenanceRequest" WHERE title=$1',[title])).rows;assert.equal(requests.length,1);const id=requests[0].id;
 const documents=async()=>(await db.query('SELECT * FROM public."Document" WHERE "maintenanceRequestId"=$1',[id])).rows;
 assert.equal((await documents()).length,1);
 await page.getByRole('heading',{name:'Slutför bilagorna',exact:true}).waitFor();assert.ok(await page.getByRole('button',{name:'Ta bort fixture.pdf ur urvalet',exact:true}).count());
 await page.getByRole('button',{name:'Spara bilagor',exact:true}).click();
 await poll(documents,items=>items.length===2,'Retained failed attachment saved on retry',30000);
 await page.getByText('Bilagorna är sparade i ärendet.',{exact:true}).waitFor();
 assert.equal((await db.query('SELECT id FROM public."MaintenanceRequest" WHERE title=$1',[title])).rowCount,1,'Retry did not create another request');
 await page.getByRole('link',{name:'Öppna felanmälan',exact:true}).click();await page.waitForURL(url=>url.pathname===`/mina-sidor/felanmalan/${id}`);
 // Reselecting an already saved file after reload exercises hash deduplication.
 await page.getByLabel('Välj bilder eller dokument',{exact:true}).setInputFiles(`${directory}/fixture.pdf`);
 await page.getByRole('button',{name:'Spara bilagor',exact:true}).click();await page.getByText('Bilagorna är sparade i ärendet.',{exact:true}).waitFor();
 assert.equal((await documents()).length,2,'Reselection must not duplicate an attachment');
 assert.ok((await documents()).every(item=>item.sha256&&item.storageKey));
 await page.screenshot({path:`${evidence}/maintenance-retry.png`,fullPage:true});
});

await scenario('maintenance-attachment-owner-boundary',async()=>{
 const {page}=await session('tenant');const path=`/mina-sidor/felanmalan/${fixtures.requestId}`;await visit(page,path);
 let preparation;
 const capture=request=>{
  const body=request.postData();if(request.method()==='POST'&&request.headers()['next-action']&&body?.includes(fixtures.requestId)&&body.includes('sha256'))preparation={body,action:request.headers()['next-action'],type:request.headers()['content-type']};
 };
 page.on('request',capture);
 try{
  await page.getByLabel('Välj bilder eller dokument',{exact:true}).setInputFiles(`${directory}/fixture.png`);await page.getByRole('button',{name:'Spara bilagor',exact:true}).click();
  await page.getByText('Bilagorna är sparade i ärendet.',{exact:true}).waitFor({timeout:30000});assert.ok(preparation,'Captured actual authenticated preparation request');
 }finally{page.off('request',capture);}
 const before=(await db.query('SELECT id FROM public."Document" WHERE "maintenanceRequestId"=$1',[fixtures.requestId])).rowCount;
 for(const role of ['applicant','otherTenant']){
  const other=await session(role);
  const response=await other.context.request.post(path,{headers:{'next-action':preparation.action,'content-type':preparation.type,origin:base.origin},data:preparation.body,maxRedirects:0});
  assert.equal(response.status(),200);assert.ok((await response.text()).includes('Felanmälan hittades inte.'),`${role}: replayed preparation must deny a different request owner`);
 }
 assert.equal((await db.query('SELECT id FROM public."Document" WHERE "maintenanceRequestId"=$1',[fixtures.requestId])).rowCount,before);
});

await scenario('maintenance-reply-lost-response-retry',async()=>{
 const {page}=await session('tenant');const path=`/mina-sidor/felanmalan/${fixtures.requestId}`;
 await visit(page,path);const body=`${fixtures.prefix} Svar med förlorad kvittens ${Date.now()}`;
 let committed=false;
 const handler=async route=>{
  if(!committed&&route.request().method()==='POST'&&route.request().headers()['next-action']){
   const response=await route.fetch();assert.equal(response.status(),200,'Server accepted reply before transport loss');committed=true;await route.abort('connectionfailed');
  }else await route.continue();
 };
 await page.route(`**${path}`,handler);
 try{
  await page.getByLabel('Skriv till förvaltaren',{exact:true}).fill(body);await page.getByRole('button',{name:'Skicka svar',exact:true}).click();
  await page.locator('main').getByRole('alert').filter({hasText:'Svaret uteblev. Texten finns kvar.'}).waitFor({timeout:30000});
  assert.ok(committed);assert.equal(await page.getByLabel('Skriv till förvaltaren',{exact:true}).inputValue(),body);
 }finally{await page.unroute(`**${path}`,handler);}
 const comments=async()=>(await db.query('SELECT * FROM public."MaintenanceComment" WHERE "requestId"=$1 AND body=$2',[fixtures.requestId,body])).rows;
 assert.equal((await comments()).length,1,'First attempt committed before lost response');
 await page.getByRole('button',{name:'Skicka svar',exact:true}).click();
 await poll(()=>page.getByLabel('Skriv till förvaltaren',{exact:true}).inputValue(),value=>value==='','Acknowledged retry clears text');
 assert.equal((await comments()).length,1,'Same operation retry does not duplicate reply');
 await page.reload({waitUntil:'networkidle'});assert.ok((await page.locator('main').innerText()).includes(body));
});

await scenario('maintenance-attachment-preview-and-download',async()=>{
 const {page,context}=await session('owner');await visit(page,`/admin/felanmalan?arende=${fixtures.requestId}`);
 await page.getByRole('button',{name:'Förstora fixture.png',exact:true}).click();const dialog=page.getByRole('dialog',{name:'fixture.png',exact:true});await dialog.waitFor();
 await poll(()=>dialog.locator('img').evaluate(element=>element.complete&&element.naturalWidth>0),Boolean,'Authorized attachment preview decoded in browser');
 const path=await dialog.locator('img').getAttribute('src');const response=await context.request.get(path);assert.equal(response.status(),200);assert.match(response.headers()['content-type'],/^image\/png/);
 const data=await response.body();assert.equal(data.subarray(1,4).toString(),'PNG');
 await dialog.getByRole('button',{name:'Stäng bild',exact:true}).click();await dialog.waitFor({state:'hidden'});
 const other=await session('otherTenant');assert.equal((await other.context.request.get(path)).status(),403);
});

await scenario('applicant-without-active-tenancy',async()=>{
 const {page}=await session('applicant');await visit(page,'/mina-sidor/felanmalan/ny');
 await page.getByRole('heading',{name:'Inget aktivt hyresobjekt hittades',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Skicka felanmälan',exact:true}).count(),0);
 assert.ok(await page.getByRole('link',{name:'Kontakta förvaltaren',exact:true}).count());
});

await scenario('contractor-order-lifecycle',async()=>{
 if(stageOReverify){const {runStageOWorkOrderScenario}=await import('./e2e-stage-o-work-order.mjs');await runStageOWorkOrderScenario({session,visit,poll,row,fixtures,db,evidence});return;}
 const {page,context}=await session('contractor');assert.equal(new URL(page.url()).pathname,'/entreprenor');
 await visit(page,'/entreprenor?status=all');assert.ok((await page.locator('main').innerText()).includes(`${fixtures.prefix} Laga kran`));assert.ok(!(await page.locator('main').innerText()).includes('Annans arbetsorder'));
 const denied=await context.request.get(`/entreprenor?order=${fixtures.excludedWorkOrderId}`);const deniedBody=await unavailable(denied,'Unassigned order');assert.ok(!deniedBody.includes('Annans arbetsorder'));
 await visit(page,`/entreprenor?order=${fixtures.workOrderId}`);
 for(const [status,label]of [['ACCEPTED','Acceptera uppdraget'],['BOOKED','Boka tid'],['IN_PROGRESS','Påbörja arbete'],['DONE','Skicka färdigrapport']]){
  const current=await row('WorkOrder',fixtures.workOrderId);
  if(['ACCEPTED','BOOKED','IN_PROGRESS','DONE','APPROVED'].indexOf(current.status)>=['ACCEPTED','BOOKED','IN_PROGRESS','DONE','APPROVED'].indexOf(status))continue;
  await page.getByRole('combobox',{name:'Nästa steg',exact:true}).selectOption(status);
  if(status==='BOOKED')await page.getByLabel('Datum och tid (svensk tid)',{exact:true}).fill(`${new Date(Date.now()+7*86400000).toISOString().slice(0,10)}T10:00`);
  if(status==='DONE'){
   await page.getByLabel('Arbetad tid (timmar)',{exact:true}).fill('1.5');await page.getByLabel('Kostnad (kr, valfritt)',{exact:true}).fill('750');await page.getByLabel('Material (valfritt)',{exact:true}).fill('Ny packning');await page.getByLabel('Utfört arbete och kvarstående åtgärder',{exact:true}).fill('Packningen bytt, läckaget borta.');
   assert.equal(await page.getByRole('button',{name:'Skicka färdigrapport',exact:true}).isEnabled(),false);
   await page.getByRole('checkbox',{name:'Jag har granskat rapporten och vill lämna den till förvaltningen.',exact:true}).check();
   assert.equal(await page.getByRole('button',{name:'Skicka färdigrapport',exact:true}).isEnabled(),true);
  }
  await page.getByRole('button',{name:label,exact:true}).click();await poll(()=>row('WorkOrder',fixtures.workOrderId),r=>r.status===status,`Contractor ${status}`);await page.reload({waitUntil:'networkidle'});
 }
 const report=await row('WorkOrder',fixtures.workOrderId);assert.equal(Number(report.timeReported),1.5);assert.equal(Number(report.cost),750);assert.equal(report.materialsUsed,'Ny packning');
 const owner=await session('owner');await visit(owner.page,`/admin/arbetsorder?order=${fixtures.workOrderId}`);if(report.status!=='APPROVED'){await owner.page.getByRole('combobox',{name:'Nästa steg',exact:true}).selectOption('APPROVED');await owner.page.getByRole('button',{name:'Godkänn arbetet',exact:true}).click();}
 await poll(()=>row('WorkOrder',fixtures.workOrderId),r=>r.status==='APPROVED','Staff approval after contractor report');
 await page.reload({waitUntil:'networkidle'});assert.match(await page.locator('main').innerText(),/godkänt|Godkänd/);await page.screenshot({path:`${evidence}/contractor-report.png`,fullPage:true});
});

await scenario('contract-signing-full-file-cycle',async()=>{
 const owner=await session('owner');const applicant=await session('applicant');const contractId=fixtures.signingContractId;
 let contract=await row('Contract',contractId);
 if(contract.status==='APPROVED'){
  await visit(owner.page,`/admin/avtal/${contractId}/signering`);await owner.page.getByLabel('Avtalsfil',{exact:true}).setInputFiles(`${directory}/fixture.pdf`);await owner.page.getByRole('button',{name:'Publicera signeringsunderlag',exact:true}).click();
  await poll(()=>row('Contract',contractId),r=>r.status==='SENT_FOR_SIGNING','Published immutable signing version',30000);
 }
 contract=await row('Contract',contractId);
 if(contract.status==='SENT_FOR_SIGNING'){
  await visit(applicant.page,`/mina-sidor/avtal/${contractId}`);
  const files=applicant.page.locator('a[href*="/signeringsunderlag/"]');assert.ok(await files.count()>0,'Current immutable contract file visible');
  const file=await applicant.context.request.get(await files.first().getAttribute('href'));assert.equal(file.status(),200);assert.match((await file.body()).subarray(0,5).toString(),/^%PDF/);
  const logPath=process.env.FADDEBO_E2E_APP_LOG;assert.ok(logPath,'Set FADDEBO_E2E_APP_LOG for local disabled-email OTP capture');const offset=readFileSync(logPath).length;
  await applicant.page.getByRole('button',{name:'Skicka signeringskod',exact:true}).click();await applicant.page.getByLabel('Sexsiffrig signeringskod',{exact:true}).waitFor({timeout:30000});
  const code=await poll(async()=>readFileSync(logPath).subarray(offset).toString().match(/Din engångskod: (\d{6})\b/)?.[1],value=>Boolean(value),'Local signing mail capture');
  await applicant.page.getByLabel('Sexsiffrig signeringskod',{exact:true}).fill(code);await applicant.page.getByLabel('Jag har läst avtalsfilen och bilagorna och godkänner den här avtalsversionen.',{exact:true}).check();await applicant.page.getByRole('button',{name:'Verifiera och signera',exact:true}).click();
  await poll(()=>row('Contract',contractId),r=>r.status==='SIGNED','Verified OTP signature',30000);
  const signatures=await db.query('SELECT * FROM public."ContractSignature" WHERE "contractId"=$1',[contractId]);assert.equal(signatures.rowCount,1);assert.equal(signatures.rows[0].personId,fixtures.accounts.applicant.personId);
 }
 contract=await row('Contract',contractId);
 if(!contract.landlordCountersignedAt){
  await visit(owner.page,`/admin/avtal/${contractId}/signering`);await owner.page.getByLabel('Jag har granskat den signerade avtalsversionen och kontrasignerar för hyresvärden.',{exact:true}).check();await owner.page.getByRole('button',{name:'Kontrasignera avtalet',exact:true}).click();
  await poll(()=>row('Contract',contractId),r=>Boolean(r.landlordCountersignedAt),'Countersigned immutable file + evidence',30000);
 }
 await visit(applicant.page,`/mina-sidor/avtal/${contractId}`);assert.ok(!await applicant.page.getByRole('button',{name:'Skicka signeringskod',exact:true}).count());
 const finalDocuments=await db.query('SELECT * FROM public."Document" WHERE "contractId"=$1',[contractId]);assert.ok(finalDocuments.rowCount>=1);assert.ok(finalDocuments.rows.some(r=>r.sha256&&r.storageKey));
 await applicant.page.screenshot({path:`${evidence}/signed-contract.png`,fullPage:true});
});

await scenario('tenant-termination-reviewed-request',async()=>{
 const {page}=await session('tenant');await visit(page,`/mina-sidor/avtal/${fixtures.contractId}`);
 if(!(await db.query('SELECT id FROM public."Termination" WHERE "contractId"=$1',[fixtures.contractId])).rowCount){
 await page.getByLabel('Anledning (valfritt)',{exact:true}).fill('Flyttar till större bostad. Lokal acceptanskontroll.');
 await page.getByRole('button',{name:'Skicka uppsägning',exact:true}).click();assert.equal((await db.query('SELECT * FROM public."Termination" WHERE "contractId"=$1',[fixtures.contractId])).rowCount,0,'Confirmation required before submission');
 await page.getByLabel('Jag förstår att uppsägningen registreras för granskning och att avtalet fortsätter gälla under uppsägningstiden.',{exact:true}).check();await page.getByRole('button',{name:'Skicka uppsägning',exact:true}).click();
 await poll(async()=>(await db.query('SELECT * FROM public."Termination" WHERE "contractId"=$1',[fixtures.contractId])).rows,rows=>rows.length===1,'Termination request persisted');
 }
 assert.equal((await row('Contract',fixtures.contractId)).status,'ACTIVE');await poll(()=>page.locator('main').innerText(),body=>/registrerad för granskning|Väntar på bekräftelse/.test(body),'Termination review acknowledgement');
});

await scenario('application-supplement-and-offer-acceptance',async()=>{
 const owner=await session('owner');const applicant=await session('applicant');const id=stageOReverify?await freshStageOApplication():fixtures.mainApplicationId;
 let application=await row('Application',id);
 if(application.status==='UNDER_REVIEW'){
  await visit(owner.page,`/admin/ansokningar/${id}`);await owner.page.getByLabel('Vilka uppgifter behöver kompletteras?').fill('Beskriv din nuvarande anställning.');await owner.page.getByRole('button',{name:'Begär komplettering',exact:true}).click();
  await poll(()=>row('Application',id),r=>r.status==='NEEDS_SUPPLEMENT','Staff supplement request');
 }
 application=await row('Application',id);
 if(application.status==='NEEDS_SUPPLEMENT'){
  await visit(applicant.page,`/mina-sidor/ansokningar/${id}`);assert.ok((await applicant.page.locator('main').innerText()).includes('Beskriv din nuvarande anställning.'));
  await applicant.page.getByLabel('Ditt svar',{exact:true}).fill('Tillsvidareanställd med fast månadsinkomst.');await applicant.page.getByRole('button',{name:'Skicka komplettering',exact:true}).click();
  await poll(()=>row('Application',id),r=>r.status==='UNDER_REVIEW','Applicant supplement response');
  await visit(owner.page,`/admin/ansokningar/${id}`);assert.ok((await owner.page.locator('main').innerText()).includes('Tillsvidareanställd med fast månadsinkomst.'));
 }
 application=await row('Application',id);
 if(application.status==='UNDER_REVIEW'){
  await visit(owner.page,`/admin/ansokningar/${id}`);await owner.page.getByLabel('Jag har granskat hyran, tillträdet, depositionen och uppsägningstiden och vill skicka erbjudandet till sökanden.',{exact:true}).check();await owner.page.getByRole('button',{name:'Skicka erbjudande',exact:true}).click();
  await poll(()=>row('Application',id),r=>r.status==='OFFER_SENT','Confirmed staff offer');
 }
 application=await row('Application',id);
 if(application.status==='OFFER_SENT'){
  await visit(applicant.page,'/mina-sidor/ansokningar');let card=applicant.page.locator(`[id="ansokan-${id}"]`);
  if(stageOReverify){assert.match(await card.innerText(),/svensk tid/);await visit(applicant.page,`/mina-sidor/ansokningar/${id}`);card=applicant.page.locator('main');assert.match(await card.innerText(),/Du har fått ett erbjudande/);}
  await card.getByRole('button',{name:'Acceptera erbjudandet',exact:true}).click();
  assert.equal((await row('Application',id)).status,'OFFER_SENT','Preview choice does not submit acceptance');
  await card.getByRole('button',{name:'Avbryt',exact:true}).click();assert.equal((await row('Application',id)).status,'OFFER_SENT');
  await card.getByRole('button',{name:'Acceptera erbjudandet',exact:true}).click();await card.getByRole('button',{name:'Bekräfta och acceptera',exact:true}).click();
  await poll(()=>row('Application',id),r=>r.status==='CONTRACT_SENT','Confirmed applicant offer acceptance and contract creation');
 }
 const offers=await db.query('SELECT * FROM public."Offer" WHERE "applicationId"=$1 AND status=$2',[id,'ACCEPTED']);assert.equal(offers.rowCount,1);
 const contracts=await db.query('SELECT * FROM public."Contract" WHERE id=$1',[offers.rows[0].contractId]);assert.equal(contracts.rowCount,1);assert.equal(contracts.rows[0].status,'SENT_FOR_SIGNING');
 const reservations=await db.query('SELECT * FROM public."Reservation" WHERE "offerId"=$1 AND "contractId"=$2',[offers.rows[0].id,contracts.rows[0].id]);assert.equal(reservations.rowCount,1);
 assert.equal((await row('Application',id)).status,'CONTRACT_SENT');
 await visit(applicant.page,'/mina-sidor/ansokningar');await applicant.page.screenshot({path:`${evidence}/application-accepted.png`,fullPage:true});
});

const {runMaintenanceStaffScenarios}=await import('./e2e-ux-maintenance-scenarios.mjs');
await runMaintenanceStaffScenarios({scenario,createMaintenanceCase,residentReply,session,visit,poll,row,maintenanceReceipts,actionReplayHeaders,fixtures,db,evidence});
for(const name of selected)if(!results.some(result=>result.name===name))results.push({name,result:'FAIL',ms:0,error:'Unknown scenario name: no acceptance work ran.'});
await browser.close();await db.end();
writeFileSync(`${directory}/browser-results.json`,JSON.stringify({results,pageErrors,transportEvents},null,2));
appendFileSync(`${directory}/browser-history.jsonl`,JSON.stringify({finished:new Date().toISOString(),results,pageErrors,transportEvents})+'\n');
console.log(`Browser acceptance: ${results.filter(r=>r.result==='PASS').length}/${results.length} scenarios passed; ${pageErrors.length} browser errors.`);
if(results.some(r=>r.result==='FAIL')||pageErrors.length)process.exitCode=1;
