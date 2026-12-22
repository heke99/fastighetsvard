import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/P6cAAAAASUVORK5CYII=','base64');
const image=(name,variant='')=>({name,mimeType:'image/png',buffer:Buffer.concat([png,Buffer.from(variant)])});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

export async function runUiuxRuntimeScenarios({scenario,session,visit,poll,db,fixtures,evidence,base,api}){
 async function order(label){const tag=`${fixtures.prefix} UIUX ${label} ${randomUUID().slice(0,8)}`;return(await db.query(`INSERT INTO public."WorkOrder"("organizationId","requestId","supplierId","orderNumber",status,priority,title,description) SELECT $1,$2,$3,coalesce(max("orderNumber"),800000)+1,'IN_PROGRESS','NORMAL',$4,'Isolerat bildprov' FROM public."WorkOrder" WHERE "organizationId"=$1 RETURNING *`,[fixtures.organizationId,fixtures.requestId,fixtures.supplierId,tag])).rows[0];}
 const photos=id=>db.query('SELECT id,"fileName","workOrderPhotoPhase","storageKey","storageBucket",sha256,"sizeBytes" FROM public."Document" WHERE "workOrderId"=$1 ORDER BY "createdAt",id',[id]).then(r=>r.rows);
 async function upload(page,file,phase='BEFORE'){
  await page.getByLabel('När togs bilderna?',{exact:true}).selectOption(phase);
  await page.getByLabel('Välj arbetsbilder',{exact:true}).setInputFiles(file);
  await page.getByRole('button',{name:/^(Spara arbetsbilder|Försök igen med kvarvarande bilder)$/}).click();
 }
 await scenario('runtime-profile-returned-error-retains-fields',async()=>{
  const {page}=await session('tenant');await visit(page,'/mina-sidor/profil');
  const before=(await db.query('SELECT "firstName",phone,address FROM public."Person" WHERE id=$1',[fixtures.accounts.tenant.personId])).rows[0];
  await page.getByLabel('Förnamn',{exact:true}).fill('');await page.getByLabel('Telefonnummer',{exact:true}).fill('0701112233');await page.getByLabel('Adress',{exact:true}).fill('UIUX lokal provadress 7');
  const form=page.locator('form').filter({has:page.getByLabel('Förnamn',{exact:true})});await form.getByRole('button',{name:'Spara uppgifter',exact:true}).click();await form.getByRole('alert').first().waitFor();
  assert.equal(await page.getByLabel('Telefonnummer',{exact:true}).inputValue(),'0701112233');assert.equal(await page.getByLabel('Adress',{exact:true}).inputValue(),'UIUX lokal provadress 7');
  assert.deepEqual((await db.query('SELECT "firstName",phone,address FROM public."Person" WHERE id=$1',[fixtures.accounts.tenant.personId])).rows[0],before);
  await page.screenshot({path:`${evidence}/uiux-profile-error-retained.png`,fullPage:true});return{originalIds:['UX-139','UX-140','UX-141'],retained:true,noWrites:true};
 });
 await scenario('runtime-maintenance-errors-retain-files-and-controls',async()=>{
  const {page,context}=await session('tenant'),title=`${fixtures.prefix} UIUX felanmälan ${randomUUID().slice(0,8)}`;
  await visit(page,`/mina-sidor/felanmalan/ny?unit=${fixtures.tenantUnitId}`);
  assert.equal(await page.getByLabel('Var är felet?').inputValue(),`unit:${fixtures.tenantUnitId}`);
  assert.equal(await page.getByRole('group',{name:'Är felet akut?',exact:true}).evaluate(node=>Boolean(node.compareDocumentPosition(document.getElementById('locationId'))&Node.DOCUMENT_POSITION_FOLLOWING)),true);
  const profile=(await db.query('SELECT phone FROM public."Person" WHERE id=$1',[fixtures.accounts.tenant.personId])).rows[0];
  assert.equal(await page.getByLabel('Telefonnummer',{exact:true}).inputValue(),profile.phone??'');
  await page.getByRole('radio',{name:'VVS',exact:true}).check();await page.getByLabel('Typ av problem (valfritt)',{exact:true}).selectOption('Kran/blandare');
  await page.getByLabel(/^Rubrik/).fill('xx');await page.getByLabel(/^Beskrivning/).fill('En kran läcker i köket. Lokal verifiering av bevarade formulärvärden.');
  await page.getByLabel('Rum eller område',{exact:true}).fill('Kök');await page.getByLabel('När upptäcktes felet?',{exact:true}).fill('2026-11-27');
  await page.getByLabel('Telefonnummer',{exact:true}).fill('0701112233');await page.getByLabel('Önskad tid för besök',{exact:true}).fill('Efter klockan 15');
  const master=page.getByRole('checkbox',{name:'Ni får använda huvudnyckel om jag inte är hemma.',exact:true}),pets=page.getByRole('checkbox',{name:'Det finns husdjur i bostaden.',exact:true});
  assert.equal(await master.evaluate(node=>node.closest('fieldset')?.querySelector('legend')?.textContent),'Tillträde');assert.equal(await pets.evaluate(node=>node.closest('fieldset')?.querySelector('legend')?.textContent),'Tillträde');
  await master.check();await pets.check();const file=image('kökskran.png');await page.getByLabel('Bilder eller dokument',{exact:true}).setInputFiles(file);
  await poll(()=>page.getByRole('img',{name:'Förhandsvisning av kökskran.png',exact:true}).evaluate(node=>node.complete&&node.naturalWidth>0),Boolean,'Selected image preview');
  let release,held=false;const gate=new Promise(resolve=>{release=resolve;}),inFlight=new Set();let routeFailure;
  const pattern='**/storage/v1/object/upload/sign/**';
  const handler=route=>{const done=(async()=>{try{if(!held&&route.request().method()==='PUT'){held=true;await gate;}await route.continue();}catch(error){routeFailure??=error;}})();inFlight.add(done);void done.then(()=>inFlight.delete(done));return done;};
  await context.route(pattern,handler);
  try{
   await page.getByRole('button',{name:'Skicka felanmälan',exact:true}).click();await poll(()=>Promise.resolve(held),Boolean,'Actual Storage PUT held');
   assert.equal(await page.getByLabel(/^Rubrik/).isDisabled(),true);assert.equal(await page.getByLabel('Bilder eller dokument',{exact:true}).isDisabled(),true);
   await page.getByText('Laddar upp …',{exact:true}).waitFor();await page.screenshot({path:`${evidence}/uiux-maintenance-file-pending.png`,fullPage:true});
  }finally{release();while(inFlight.size)await Promise.all([...inFlight]);await context.unroute(pattern,handler);if(routeFailure)throw routeFailure;}
  await page.getByRole('alert').filter({hasText:'Kontrollera fälten nedan.'}).waitFor();
  assert.equal(await master.isChecked(),true);assert.equal(await pets.isChecked(),true);assert.equal(await page.getByRole('radio',{name:'VVS',exact:true}).isChecked(),true);
  assert.equal(await page.getByLabel(/^Rubrik/).inputValue(),'xx');assert.equal(await page.getByLabel('Rum eller område',{exact:true}).inputValue(),'Kök');
  assert.equal(await page.getByLabel('Bilder eller dokument',{exact:true}).evaluate(node=>node.files?.[0]?.name),'kökskran.png');assert.equal(await page.getByLabel(/^Rubrik/).evaluate(node=>node===document.activeElement),true);
  await page.getByLabel(/^Rubrik/).fill(title);
  let actions=0,aborted=false;const pendingRoutes=new Set();let abortFailure;
  const actionPattern=url=>url.pathname==='/mina-sidor/felanmalan/ny';
  const abortHandler=route=>{const done=(async()=>{try{const request=route.request();if(request.method()==='POST'&&request.headers()['next-action']&&++actions===2){aborted=true;await route.abort('failed');}else await route.continue();}catch(error){abortFailure??=error;}})();pendingRoutes.add(done);void done.then(()=>pendingRoutes.delete(done));return done;};
  await page.route(actionPattern,abortHandler);
  try{await page.getByRole('button',{name:'Skicka felanmälan',exact:true}).click();await page.getByRole('alert').filter({hasText:'Svaret uteblev. Försök skicka samma felanmälan igen.'}).waitFor();}
  finally{while(pendingRoutes.size)await Promise.all([...pendingRoutes]);await page.unroute(actionPattern,abortHandler);if(abortFailure)throw abortFailure;}
  assert.ok(aborted);assert.equal((await db.query('SELECT id FROM public."MaintenanceRequest" WHERE title=$1',[title])).rowCount,0);
  assert.equal(await master.isChecked(),true);assert.equal(await pets.isChecked(),true);assert.equal(await page.getByLabel(/^Rubrik/).inputValue(),title);assert.equal(await page.getByLabel('Bilder eller dokument',{exact:true}).evaluate(node=>node.files?.[0]?.name),'kökskran.png');
  await page.getByRole('button',{name:'Skicka felanmälan',exact:true}).click();await page.getByRole('heading',{name:'Din felanmälan är mottagen',exact:true}).waitFor();
  const saved=(await db.query('SELECT id,"masterKeyAllowed","petsInHome",room,"contactPhone","preferredTime" FROM public."MaintenanceRequest" WHERE title=$1',[title])).rows;assert.equal(saved.length,1);assert.equal(saved[0].masterKeyAllowed,true);assert.equal(saved[0].petsInHome,true);assert.equal(saved[0].room,'Kök');assert.equal(saved[0].contactPhone,'0701112233');assert.equal(saved[0].preferredTime,'Efter klockan 15');
  const docs=(await db.query('SELECT sha256 FROM public."Document" WHERE "maintenanceRequestId"=$1',[saved[0].id])).rows;assert.equal(docs.length,1);assert.equal(docs[0].sha256,hash(file.buffer));
  await page.screenshot({path:`${evidence}/uiux-maintenance-error-recovery-receipt.png`,fullPage:true});
  return{originalIds:['UX-139','UX-140','UX-141','UX-142','UX-143','UX-144','UX-148','UX-173','UX-174'],profilePhonePrefilled:true,selectedImagePreview:true,realStoragePendingFeedback:true,returnedValidationRetained:true,transportFailureRetained:true,requests:1,documents:1,retainedFlagsCommitted:true,emergencyFirstAndSeparateAccessSection:true};
 });
 await scenario('runtime-photos-before-after-private-readback',async()=>{
  const work=await order('photos');const {page,context}=await session('contractor');await page.setViewportSize({width:390,height:844});await visit(page,`/entreprenor?order=${work.id}`);
  const file=image('före-arbetet.png');await upload(page,file);
  await poll(()=>photos(work.id),rows=>rows.length===1,'Before photo document');
  await page.getByRole('status').filter({hasText:'Bilderna är sparade på arbetsordern.'}).waitFor();
  await page.getByRole('heading',{name:'Före arbetet (1/5)',exact:true}).waitFor();
  await upload(page,{...file,name:'efter-arbetet.png'},'AFTER');
  const rows=await poll(()=>photos(work.id),rows=>rows.length===2,'Separate before/after documents');
  assert.deepEqual(rows.map(row=>row.workOrderPhotoPhase).sort(),['AFTER','BEFORE']);assert.ok(rows.every(row=>row.sha256===hash(file.buffer)&&row.storageBucket==='maintenance-files'));
  await page.getByRole('heading',{name:'Efter arbetet (1/5)',exact:true}).waitFor();
  const preview=page.getByRole('button',{name:'Visa före-arbetet.png',exact:true});await preview.click();await page.getByRole('dialog').waitFor();
  await poll(()=>page.getByRole('dialog').locator('img').evaluate(node=>node.complete&&node.naturalWidth>0),Boolean,'Private photo preview decoded');
  await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog').isVisible(),false);assert.equal(await preview.evaluate(node=>node===document.activeElement),true);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const before=rows.find(row=>row.workOrderPhotoPhase==='BEFORE');
  const response=await context.request.get(`/api/work-orders/${work.id}/photos/${before.id}`);assert.equal(response.status(),200);assert.equal(hash(await response.body()),hash(file.buffer));
  const owner=await session('owner');await visit(owner.page,`/admin/arbetsorder?order=${work.id}`);await owner.page.getByRole('heading',{name:'Före- och efterbilder',exact:true}).waitFor();assert.equal(await owner.page.getByLabel('Välj arbetsbilder',{exact:true}).count(),0);
  assert.equal((await owner.context.request.get(`/api/work-orders/${work.id}/photos/${before.id}`,{maxRedirects:0})).status(),303);
  await page.screenshot({path:`${evidence}/uiux-work-photos-mobile.png`,fullPage:true});
  return{originalIds:['UX-208','UX-127','UX-141','UX-144','UX-148','UX-152'],beforeAfterRows:2,sha256Verified:true,privateDownload:true,staffRead:true,escapeFocusReturned:true,mobileNoOverflow:true};
 });
 await scenario('runtime-photos-lost-response-content-replay',async()=>{
  const work=await order('photo retry'),{page}=await session('contractor');await visit(page,`/entreprenor?order=${work.id}`);
  const file=image('återförsök.png','replay');let actions=0,committedBeforeLoss=false;
  const routeHandler=async route=>{
   if(route.request().method()!=='POST'||!route.request().headers()['next-action'])return route.continue();
   actions++;
   if(actions!==2)return route.continue();
   const response=await route.fetch();assert.equal(response.status(),200);committedBeforeLoss=(await photos(work.id)).length===1;await route.abort('failed');
  };
  await page.route('**/entreprenor**',routeHandler);
  try{await upload(page,file);await page.getByRole('alert').filter({hasText:/Svaret uteblev/}).waitFor();}finally{await page.unroute('**/entreprenor**',routeHandler);}
  assert.ok(committedBeforeLoss,'The dropped response must follow a real durable commit.');
  const retry=page.getByRole('button',{name:'Försök igen med kvarvarande bilder',exact:true});assert.ok(await retry.isEnabled());
  await retry.click();await page.getByRole('status').filter({hasText:'Bilderna är sparade på arbetsordern.'}).waitFor();
  const rows=await photos(work.id);assert.equal(rows.length,1);assert.equal(rows[0].sha256,hash(file.buffer));
  const audit=(await db.query('SELECT count(*)::int count FROM public."AuditEvent" WHERE "entityId"=$1 AND action=$2',[work.id,'work_order_photo_added'])).rows[0].count;assert.equal(audit,1);
  await page.screenshot({path:`${evidence}/uiux-work-photo-recovered.png`,fullPage:true});return{originalIds:['UX-141','UX-142','UX-143','UX-208'],realCommitBeforeResponseLoss:true,retainedFileRetry:true,documents:1,audits:1};
 });
 await scenario('runtime-photos-invalid-content-quota-and-denials',async()=>{
  const work=await order('photo boundaries'),contractor=await session('contractor');await visit(contractor.page,`/entreprenor?order=${work.id}`);
  await upload(contractor.page,{name:'felaktig.png',mimeType:'image/png',buffer:Buffer.from('This is not an image.')});
  await contractor.page.getByRole('alert').filter({hasText:/Alla bilder kunde inte sparas/}).waitFor();assert.equal((await photos(work.id)).length,0);
  await contractor.page.getByRole('button',{name:'Ta bort felaktig.png ur urvalet',exact:true}).click();
  const files=Array.from({length:5},(_,index)=>image(`före-${index+1}.png`,`quota-${index}`));await upload(contractor.page,files);
  const rows=await poll(()=>photos(work.id),rows=>rows.length===5,'Five content-distinct photos');await contractor.page.getByRole('heading',{name:'Före arbetet (5/5)',exact:true}).waitFor();
  await upload(contractor.page,image('sjätte.png','sixth'));await contractor.page.getByRole('alert').filter({hasText:/Det finns plats för 0 nya bilder/}).waitFor();assert.equal((await photos(work.id)).length,5);
  await contractor.page.getByRole('button',{name:'Ta bort sjätte.png ur urvalet',exact:true}).click();
  const tenant=await session('tenant'),file=rows[0],path=`/api/work-orders/${work.id}/photos/${file.id}`;
  for(const response of [await tenant.context.request.get(path,{maxRedirects:0}),await contractor.context.request.get(`/api/work-orders/${fixtures.excludedWorkOrderId}/photos/${file.id}`,{maxRedirects:0})]){assert.equal(response.status(),404);assert.equal(response.headers().location,undefined);}
  const tokenResponse=await fetch(`${api}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY??process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,'content-type':'application/json'},body:JSON.stringify({email:fixtures.accounts.contractor.email,password:fixtures.accounts.contractor.password})});assert.equal(tokenResponse.status,200);const token=(await tokenResponse.json()).access_token;
  const direct=await fetch(`${api}/storage/v1/object/authenticated/maintenance-files/${file.storageKey}`,{headers:{authorization:`Bearer ${token}`,apikey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY??process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY}});assert.notEqual(direct.status,200);
  await db.query('UPDATE public."WorkOrder" SET status=$1 WHERE id=$2',['APPROVED',work.id]);await visit(contractor.page,`/entreprenor?order=${work.id}`);assert.equal(await contractor.page.getByLabel('Välj arbetsbilder',{exact:true}).count(),0);
  return{originalIds:['UX-139','UX-141','UX-208'],invalidBytesRejected:true,quota:5,tenantAndOtherOrderDenied:true,rawStorageDenied:true,approvedReadOnly:true};
 });

 await scenario('runtime-reports-period-filter-drilldown-and-csv',async()=>{
  const tag=`uiux-report-${randomUUID().slice(0,8)}`,propertyId=tag,unitId=`${tag}-unit`,parkingId=`${tag}-parking`,listingId=`${tag}-listing`,personId=`${tag}-person`,contractId=`${tag}-contract`;
  await db.query('BEGIN');
  try{
   await db.query('INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES($1,$2,$3,$4,$5)',[propertyId,fixtures.organizationId,tag,'Lokal rapportgata','Teststad']);
   await db.query(`INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,status,address,city,rent) VALUES($1,$2,$3,$1,'APARTMENT','RENTED','Lokal rapportgata','Teststad',7500),($4,$2,$3,$4,'PARKING','PUBLISHED','Lokal rapportgata','Teststad',500)`,[unitId,fixtures.organizationId,propertyId,parkingId]);
   await db.query(`INSERT INTO public."Listing"(id,"organizationId","unitId",title,slug,description,category,"createdAt") VALUES($1,$2,$3,$1,$1,'Lokal rapportfixtur','RENTAL','2026-03-28 23:00:00')`,[listingId,fixtures.organizationId,unitId]);
   await db.query(`INSERT INTO public."Application"("organizationId","listingId",status,"createdAt") VALUES($1,$2,'SUBMITTED','2026-03-28 23:00:00'),($1,$2,'SUBMITTED','2026-03-29 21:59:59'),($1,$2,'UNDER_REVIEW','2026-03-28 22:59:59')`,[fixtures.organizationId,listingId]);
   await db.query(`INSERT INTO public."Person"(id,"organizationId","firstName","lastName","protectedIdentity") VALUES($1,$2,'PRIVATE-REPORT-IDENTITY','Synthetic',true)`,[personId,fixtures.organizationId]);
   await db.query(`INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",status,"startDate",rent) VALUES($1,$2,$3,$1,'ACTIVE','2026-01-01',7500)`,[contractId,fixtures.organizationId,unitId]);
   await db.query(`INSERT INTO public."ContractParty"("contractId","personId",role) VALUES($1,$2,'TENANT')`,[contractId,personId]);
   await db.query(`INSERT INTO public."Invoice"("organizationId","personId","unitId","contractId","invoiceNumber",status,"invoiceDate","dueDate","totalAmount","paidAmount",currency,"isCreditNote") VALUES($1,$2,$3,$4,$5,'SENT','2026-03-29','2026-03-01',1000,200,'SEK',false),($1,$2,NULL,$4,$6,'CREDITED','2026-03-29','2026-03-01',200,50,'SEK',true),($1,$2,$3,$4,$7,'SENT','2026-03-29','2026-03-01',500,100,'EUR',false)`,[fixtures.organizationId,personId,unitId,contractId,`${tag}-invoice`,`${tag}-credit`,`${tag}-eur`]);
   await db.query('COMMIT');
  }catch(error){await db.query('ROLLBACK');throw error;}
  const {page,context}=await session('owner');await page.setViewportSize({width:390,height:844});await visit(page,'/admin/rapporter');
  await page.getByLabel('Från och med',{exact:true}).fill('2026-03-29');await page.getByLabel('Till och med',{exact:true}).fill('2026-03-29');
  const picker=page.getByRole('combobox',{name:'Fastighet',exact:true});await picker.fill(tag);await page.getByRole('option',{name:tag,exact:true}).waitFor();await picker.press('ArrowDown');await picker.press('Enter');
  assert.equal(await page.locator('input[name="fastighet"]').inputValue(),propertyId);await page.getByLabel('Objektstyp',{exact:true}).selectOption('APARTMENT');await page.getByRole('button',{name:'Visa rapport',exact:true}).click();
  await page.waitForURL(url=>url.searchParams.get('fastighet')===propertyId&&url.searchParams.get('fran')==='2026-03-29');await page.getByRole('link',{name:/^Visa underlag: Totalt antal objekt, 1$/}).waitFor();
  const body=await page.locator('main').innerText();assert.match(body,/2026-03-28–2026-03-28/);assert.ok(!body.includes('PRIVATE-REPORT-IDENTITY'));assert.ok(!body.includes('SUBMITTED'));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const summaryCsv=await context.request.get(await page.getByRole('link',{name:'Exportera rapportöversikt CSV',exact:true}).getAttribute('href'));assert.equal(summaryCsv.status(),200);const summaryText=await summaryCsv.text();assert.ok(summaryText.includes('Fakturerat efter krediter;800;SEK;2026-03-29;2026-03-29'));assert.ok(summaryText.includes('Fakturerat efter krediter;500;EUR;2026-03-29;2026-03-29'));
  await page.getByRole('link',{name:/^Visa underlag: Fakturerat efter krediter,.*SEK$/}).click();await page.getByRole('heading',{name:'Underlag: Fakturor och krediter',exact:true}).waitFor();
  const url=new URL(page.url());assert.equal(url.searchParams.get('fastighet'),propertyId);assert.equal(url.searchParams.get('typ'),'APARTMENT');assert.equal(url.searchParams.get('valuta'),'SEK');assert.match(await page.locator('main').innerText(),/2 poster/);
  const detailCsv=await context.request.get(await page.getByRole('link',{name:'Exportera hela underlaget CSV',exact:true}).getAttribute('href'));assert.equal(detailCsv.status(),200);const detailText=await detailCsv.text();assert.ok(detailText.includes(`${tag}-invoice`));assert.ok(detailText.includes(`${tag}-credit`));assert.ok(!detailText.includes(`${tag}-eur`));assert.ok(!detailText.includes('PRIVATE-REPORT-IDENTITY'));
  await page.getByRole('link',{name:'Till rapportöversikten',exact:true}).click();await page.getByRole('link',{name:/^Visa underlag: Totalt antal objekt, 1$/}).click();await page.getByRole('heading',{name:'Underlag: Objekt',exact:true}).waitFor();
  const unitsCsv=await context.request.get(await page.getByRole('link',{name:'Exportera hela underlaget CSV',exact:true}).getAttribute('href'));const unitsText=await unitsCsv.text();assert.equal(unitsCsv.status(),200);assert.ok(unitsText.includes('Skyddad person'));assert.ok(!unitsText.includes('PRIVATE-REPORT-IDENTITY'));assert.ok(!unitsText.includes(parkingId));
  await page.screenshot({path:`${evidence}/uiux-report-filtered-mobile.png`,fullPage:true});
  await page.getByRole('link',{name:'Återställ filter'}).click();
  await page.waitForURL(url=>url.pathname==='/admin/rapporter' && !url.search);
  await poll(()=>page.locator('#report-unit-type').inputValue(),value=>value==='', 'K82 clear unit type');
  assert.equal(await page.locator('#report-compare').inputValue(), 'foregaende');
  const resetLink=await page.getByRole('link',{name:'Exportera rapportöversikt CSV'}).getAttribute('href');
  const resetQuery=new URL(resetLink,page.url()).searchParams;
  assert.equal(resetQuery.has('typ'),false);
  assert.equal(resetQuery.has('fastighet'),false);
  assert.equal(resetQuery.get('jamfor'),'foregaende');
  assert.ok(resetQuery.has('urval'));
  const tenant=await session('tenant');const denied=await tenant.context.request.get(`/admin/rapporter/export?fran=2026-03-29&till=2026-03-29&fastighet=${propertyId}&matt=units`);assert.equal(denied.status(),403);
  return{originalIds:['UX-245','UX-246','UX-247','UX-248','UX-249','UX-127','UX-148','UX-150'],propertyKeyboardChoice:true,dates:'2026-03-29',previousDates:'2026-03-28',unitsFiltered:1,invoiceDetailRows:2,sekNet:800,eurNet:500,summaryDetailCsvAgree:true,protectedIdentityMasked:true,tenantExportDenied:true,mobileNoOverflow:true};
 });
}
