/** Original admin UI/UX acceptance against disposable local fixtures only. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

export async function runUiuxAdminScenarios({scenario,session,visit,poll,db,fixtures,evidence,base}){
 const origin=new URL(base??process.env.E2E_BASE_URL);
 assert.ok(origin.hostname==='127.0.0.1'&&origin.protocol==='http:','Admin acceptance requires isolated local services.');
 assert.ok(!process.env.RESEND_API_KEY?.trim(),'Real email must remain disabled.');
 const tag=()=>`${fixtures.prefix}-admin-${randomUUID().slice(0,8)}`;
 const insert=async(table,values)=>{
  assert.ok(['Property','Unit','Person','PersonRole','Contract','ContractParty','Viewing','ViewingAttendee','Application','ApplicationMember','WorkOrder'].includes(table));
  const keys=Object.keys(values);return(await db.query(`INSERT INTO public."${table}" (${keys.map(key=>`"${key}"`).join(',')}) VALUES (${keys.map((_,index)=>`$${index+1}`).join(',')}) RETURNING *`,Object.values(values))).rows[0];
 };
 const row=async(table,id)=>(await db.query(`SELECT * FROM public."${table}" WHERE id=$1`,[id])).rows[0];
 const holdAction=async(page,path)=>{
  let release;const held=new Promise(resolve=>{release=resolve;});let captured;let failure;
  const inFlight=new Set();
  const pattern=url=>url.pathname===path;
  const handler=route=>{
   const completion=(async()=>{
    try{const request=route.request();if(request.method()==='POST'&&request.headers()['next-action']){captured=request;await held;}await route.continue();}
    catch(error){failure??=error;}
   })();
   inFlight.add(completion);void completion.then(()=>inFlight.delete(completion));return completion;
  };
  await page.route(pattern,handler);
  return{get request(){return captured;},release:async()=>{
   release();
   // Unregistering interception while continue() is still in flight can hand
   // the same request back to the browser a second time. Drain our callbacks.
   while(inFlight.size)await Promise.all([...inFlight]);
   await page.unroute(pattern,handler);
   if(failure)throw failure;
  }};
 };
 const abortAction=async(page,path)=>{
  let aborted=false;let failure;const inFlight=new Set();const pattern=url=>url.pathname===path;
  const handler=route=>{
   const completion=(async()=>{try{const request=route.request();if(!aborted&&request.method()==='POST'&&request.headers()['next-action']){aborted=true;await route.abort('failed');return;}await route.continue();}catch(error){failure??=error;}})();
   inFlight.add(completion);void completion.then(()=>inFlight.delete(completion));return completion;
  };
  await page.route(pattern,handler);
  const cleanup=async()=>{while(inFlight.size)await Promise.all([...inFlight]);await page.unroute(pattern,handler);if(failure)throw failure;};
  Object.defineProperty(cleanup,'aborted',{get:()=>aborted});return cleanup;
 };

 await scenario('admin-actionform-errors-pending-and-unsaved',async()=>{
  const{page}=await session('owner');await visit(page,'/admin/fastigheter?vy=ny');
  const name=tag();await page.getByLabel('Namn',{exact:true}).fill(name);await page.getByLabel('Adress',{exact:true}).fill('Lokal granskningsgata 1');
  const city=page.getByLabel('Ort',{exact:true});await city.fill('');await city.evaluate(input=>input.required=false);
  const publicOption=page.getByRole('checkbox').first();await publicOption.check();
  const held=await holdAction(page,'/admin/fastigheter');
  try{
   await page.getByRole('button',{name:'Skapa fastighet',exact:true}).click();
   await poll(()=>Promise.resolve(held.request),Boolean,'Property action captured');
   assert.equal(await page.getByLabel('Namn',{exact:true}).isDisabled(),true);
   assert.equal(await page.getByRole('button',{name:'Arbetar …',exact:true}).isDisabled(),true);
  }finally{await held.release();}
  await page.locator('main').getByRole('alert').first().waitFor();
  assert.equal(await page.getByLabel('Namn',{exact:true}).inputValue(),name);assert.equal(await publicOption.isChecked(),true);
  assert.equal(await city.getAttribute('aria-invalid'),'true');
  const described=await city.getAttribute('aria-describedby');assert.ok(described);assert.match(await page.locator(`[id="${described.split(' ').at(-1)}"]`).innerText(),/Ort krävs/);
  assert.equal(await page.locator('main').getByRole('alert').first().evaluate(node=>node===document.activeElement),true);
  assert.equal(Number((await db.query('SELECT count(*) FROM public."Property" WHERE name=$1',[name])).rows[0].count),0);
  await page.getByRole('link',{name:'Till fastigheter',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Du har osparade ändringar'});await dialog.waitFor();
  await dialog.getByRole('button',{name:'Stanna kvar',exact:true}).click();assert.equal(await page.getByLabel('Namn',{exact:true}).inputValue(),name);
  await city.fill('Teststad');assert.equal(await city.getAttribute('aria-invalid'),null);
  await page.screenshot({path:`${evidence}/admin-form-retention.png`,fullPage:true});
  return{serverValidation:true,checkboxRetained:true,inputsDisabledDuringRequest:true,leaveGuard:true};
 });

 await scenario('admin-file-input-retained-after-rejection',async()=>{
  const{page}=await session('owner');const name=tag();
  const unit=await insert('Unit',{organizationId:fixtures.organizationId,propertyId:fixtures.propertyId,unitNumber:name,type:'APARTMENT',status:'NOT_PUBLISHED',address:'Lokal filgata 1',city:'Teststad',rent:7500});
  const contract=await insert('Contract',{organizationId:fixtures.organizationId,unitId:unit.id,contractNumber:name,status:'APPROVED',startDate:new Date(Date.now()+40*86400000),rent:7500});
  await insert('ContractParty',{contractId:contract.id,personId:fixtures.accounts.applicant.personId,role:'TENANT',requiredSignature:true});
  await visit(page,`/admin/avtal/${contract.id}/signering`);
  await page.getByLabel('Avtalsfil',{exact:true}).setInputFiles({name:'felaktig.pdf',mimeType:'application/pdf',buffer:Buffer.from('Detta är inte en PDF-fil.')});
  await page.getByLabel('Bilagor',{exact:true}).setInputFiles({name:'bilaga.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n%%EOF')});
  await page.getByRole('button',{name:'Publicera signeringsunderlag',exact:true}).click();
  await page.locator('main').getByRole('alert').waitFor();assert.match(await page.locator('main').getByRole('alert').innerText(),/PDF/);
  assert.equal(await page.getByLabel('Avtalsfil',{exact:true}).evaluate(input=>input.files?.[0]?.name),'felaktig.pdf');
  assert.equal(await page.getByLabel('Bilagor',{exact:true}).evaluate(input=>input.files?.[0]?.name),'bilaga.pdf');
  assert.equal((await row('Contract',contract.id)).status,'APPROVED');
  return{selectedFilesRetained:2,contractUnchanged:true};
 });

 await scenario('admin-api-key-validation-retry-copy-and-revoke',async()=>{
  const{page,context}=await session('owner');await visit(page,'/admin/api-nycklar?vy=ny');const name=tag();
  // The selected-count text is a visible acknowledgment from the hydrated
  // client form. Do not type a controlled value into server markup before its
  // change handler is attached, then mistake hydration for a failed request.
  await page.getByRole('checkbox',{name:'Avtal: läsa',exact:true}).check();
  await page.getByText('Välj de funktioner integrationen behöver. 1 behörigheter valda.',{exact:true}).waitFor();
  await page.getByLabel('Namn',{exact:true}).fill(name);
  await page.getByLabel('IP-adress 1',{exact:true}).fill('203.0.113.999');
  assert.equal(await page.getByRole('button',{name:'Skapa nyckel',exact:true}).isDisabled(),true);
  assert.equal(await page.getByLabel('IP-adress 1',{exact:true}).getAttribute('aria-invalid'),'true');
  await page.getByLabel('IP-adress 1',{exact:true}).fill('203.0.113.10');await page.getByRole('button',{name:'Lägg till IP-adress',exact:true}).click();await page.getByLabel('IP-adress 2',{exact:true}).fill('2001:db8::1');
  const removeAbort=await abortAction(page,'/admin/api-nycklar');
  try{await page.getByRole('button',{name:'Skapa nyckel',exact:true}).click();await page.locator('main').getByRole('alert').waitFor();}finally{await removeAbort();}
  assert.equal(removeAbort.aborted,true,'The API-key action request was actually interrupted.');
  assert.equal(await page.getByLabel('Namn',{exact:true}).inputValue(),name);assert.equal(await page.getByLabel('IP-adress 2',{exact:true}).inputValue(),'2001:db8::1');
  assert.equal(await page.getByRole('checkbox').evaluateAll(nodes=>nodes.filter(node=>node.checked).length),1);
  await page.getByRole('button',{name:'Skapa nyckel',exact:true}).click();await page.getByText(/API-nyckeln har skapats/).waitFor();
  const key=(await poll(async()=>(await db.query('SELECT id,scopes,"allowedIps","revokedAt" FROM public."ApiKey" WHERE "organizationId"=$1 AND name=$2',[fixtures.organizationId,name])).rows,rows=>rows.length===1,'One created API key'))[0];
  assert.deepEqual(key.scopes,['contracts:read']);assert.deepEqual(key.allowedIps,['203.0.113.10','2001:db8::1']);
  await context.grantPermissions(['clipboard-read','clipboard-write']);await page.getByRole('button',{name:'Kopiera API-nyckel',exact:true}).click();await page.getByText('Kopierat',{exact:true}).waitFor();
  assert.ok((await page.evaluate(()=>navigator.clipboard.readText()))===(await page.locator('main code').innerText()),'Copied key must equal the one-time value.');
  await visit(page,`/admin/api-nycklar?nyckel=${key.id}`);assert.equal(await page.locator('main code').count(),0);
  await page.getByRole('button',{name:'Spärra nyckeln',exact:true}).click();await page.getByRole('button',{name:'Avbryt',exact:true}).waitFor();assert.match(await page.locator('main').innerText(),/slutar få åtkomst/);
  assert.equal((await row('ApiKey',key.id)).revokedAt,null);await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('button',{name:'Spärra nyckeln',exact:true}).evaluate(node=>node===document.activeElement),true);
  await page.getByRole('button',{name:'Spärra nyckeln',exact:true}).click();const held=await holdAction(page,'/admin/api-nycklar');
  try{await page.getByRole('button',{name:'Ja, spärra nyckeln',exact:true}).click();await poll(()=>Promise.resolve(held.request),Boolean,'Revoke captured');assert.equal(await page.getByRole('button',{name:'Spärrar …',exact:true}).isDisabled(),true);}finally{await held.release();}
  await poll(()=>row('ApiKey',key.id),value=>value.revokedAt!==null,'Revoked API key');await page.screenshot({path:`${evidence}/admin-api-key-revoked.png`,fullPage:true});
  return{validatedIPv4AndIPv6:true,transportRetention:true,scopes:1,copied:true,confirmedRevocation:true};
 });

 await scenario('admin-staff-broadcast-preview-replay-and-preference',async()=>{
  const{page,context}=await session('owner');const name=tag();
  const property=await insert('Property',{organizationId:fixtures.organizationId,name,address:'Lokal informationsgata 1',city:'Teststad'});
  const unit=await insert('Unit',{organizationId:fixtures.organizationId,propertyId:property.id,unitNumber:name,type:'APARTMENT',status:'RENTED',address:property.address,city:property.city,rent:7500});
  const contract=await insert('Contract',{organizationId:fixtures.organizationId,unitId:unit.id,contractNumber:name,status:'ACTIVE',startDate:new Date(Date.now()-30*86400000),rent:7500});
  const optedOut=await insert('Person',{organizationId:fixtures.organizationId,firstName:'Valfri',lastName:'Mottagare',optionalNotificationsEnabled:false});
  await insert('ContractParty',{contractId:contract.id,personId:fixtures.accounts.tenant.personId,role:'TENANT'});await insert('ContractParty',{contractId:contract.id,personId:optedOut.id,role:'CO_TENANT'});
  const previous=(await row('Person',fixtures.accounts.tenant.personId)).optionalNotificationsEnabled;
  await db.query('UPDATE public."Person" SET "optionalNotificationsEnabled"=true WHERE id=$1',[fixtures.accounts.tenant.personId]);
  try{
   await visit(page,'/admin/meddelanden?vy=ny');await page.getByLabel('Fastighet',{exact:true}).selectOption(property.id);
   await page.getByLabel('Rubrik',{exact:true}).fill(`${name} Information`);await page.getByLabel('Meddelande',{exact:true}).fill('Lokalt acceptansmeddelande. Inga externa mejl ska skickas.');
   await page.getByRole('button',{name:'Granska meddelande och mottagare',exact:true}).click();await page.getByRole('heading',{name:`Förhandsgranskning: ${name}`,exact:true}).waitFor();
   assert.match(await page.locator('main').innerText(),/1 mottagare/);assert.match(await page.locator('main').innerText(),/1 aktuella hyresgäster har valt bort/);
   await page.getByLabel('Meddelande',{exact:true}).fill('Ändrat lokalt acceptansmeddelande. Inga externa mejl ska skickas.');assert.equal(await page.getByRole('heading',{name:`Förhandsgranskning: ${name}`,exact:true}).count(),0);
   await page.getByRole('button',{name:'Granska meddelande och mottagare',exact:true}).click();await page.getByRole('heading',{name:`Förhandsgranskning: ${name}`,exact:true}).waitFor();
   await db.query('UPDATE public."Person" SET "optionalNotificationsEnabled"=true WHERE id=$1',[optedOut.id]);
   await page.getByRole('checkbox',{name:/Jag har granskat meddelandet/}).check();await page.getByRole('button',{name:'Spara i 1 inkorg',exact:true}).click();
   await page.locator('main').getByRole('alert').waitFor();assert.match(await page.locator('main').getByRole('alert').innerText(),/mottagar|granska/i);
   assert.equal(Number((await db.query('SELECT count(*) FROM public."StaffMessageBatch" WHERE "propertyId"=$1',[property.id])).rows[0].count),0);
   assert.equal(await page.getByLabel('Meddelande',{exact:true}).inputValue(),'Ändrat lokalt acceptansmeddelande. Inga externa mejl ska skickas.');
   await db.query('UPDATE public."Person" SET "optionalNotificationsEnabled"=false WHERE id=$1',[optedOut.id]);
   await page.getByRole('checkbox',{name:/Viktigt driftsmeddelande/}).check();await page.getByRole('button',{name:'Granska meddelande och mottagare',exact:true}).click();await page.getByRole('button',{name:'Spara i 2 inkorgar',exact:true}).waitFor();
   await page.getByRole('checkbox',{name:/Jag har granskat meddelandet/}).check();
   const requestPromise=page.waitForRequest(request=>request.method()==='POST'&&Boolean(request.headers()['next-action']));
   await page.getByRole('button',{name:'Spara i 2 inkorgar',exact:true}).click();const request=await requestPromise;await page.getByRole('heading',{name:'Meddelandet är sparat i mottagarnas inkorgar',exact:true}).waitFor();
   const batch=(await poll(async()=>(await db.query('SELECT * FROM public."StaffMessageBatch" WHERE "propertyId"=$1',[property.id])).rows,rows=>rows.length===1,'Atomic staff batch'))[0];
   assert.equal(batch.recipientCount,2);
   assert.ok(Number.isInteger(batch.reachableAtSend) && Number.isInteger(batch.emailAtSend));
   const headers={origin:origin.origin};for(const key of ['content-type','next-action','next-router-state-tree'])if(request.headers()[key])headers[key]=request.headers()[key];
   const replay=await context.request.post(request.url(),{headers,data:request.postDataBuffer()});assert.equal(replay.status(),200);
   assert.equal(Number((await db.query('SELECT count(*) FROM public."Message" WHERE "staffMessageBatchId"=$1',[batch.id])).rows[0].count),2);
   assert.equal(Number((await db.query('SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=$1 AND action=$2',[batch.id,'staff_message_sent'])).rows[0].count),1);
   const outboxes=(await db.query('SELECT payload->>\'channel\' channel,status,"eventType" FROM public."OutboxEvent" WHERE "aggregateId"=$1',[batch.id])).rows;assert.equal(outboxes.length,1);assert.equal(outboxes[0].channel,'IN_APP');assert.equal(outboxes[0].status,'COMPLETED');
   const tenant=await session('tenant');await visit(tenant.page,'/mina-sidor/meddelanden');await tenant.page.getByRole('link').filter({has:tenant.page.getByRole('heading',{name:`${name} Information`,exact:true})}).click();
   await poll(async()=>(await db.query('SELECT "readAt" FROM public."Message" WHERE "staffMessageBatchId"=$1 AND "recipientPersonId"=$2',[batch.id,fixtures.accounts.tenant.personId])).rows[0],value=>Boolean(value?.readAt),'Recipient read receipt');
   await visit(page,'/admin/meddelanden');const batchCard=page.locator('li').filter({has:page.getByRole('heading',{name:`${name} Information`,exact:true})});assert.match(await batchCard.innerText(),/2 meddelanden/);assert.match(await batchCard.innerText(),/1 meddelanden/);await page.screenshot({path:`${evidence}/admin-staff-message-history.png`,fullPage:true});
   return{stalePreviewRejected:true,draftRetained:true,importantIncludesOptOut:true,recipients:2,exactlyOnceReplay:true,readReceipts:1,externalEmail:false};
  }finally{
   await db.query('UPDATE public."Person" SET "optionalNotificationsEnabled"=$2 WHERE id=$1',[fixtures.accounts.tenant.personId,previous]);
   // Do not leave extra active housing in later portal scenarios.
   await db.query('UPDATE public."Contract" SET status=$2,"endDate"=$3 WHERE id=$1',[contract.id,'ENDED',new Date(Date.now()-86400000)]);
  }
 });

 await scenario('admin-staff-invitation-resend-local-auth',async()=>{
  const{page}=await session('owner');const name=tag(),email=`${name}@example.invalid`;
  await visit(page,'/admin/anvandare?vy=ny');await page.getByLabel('Förnamn',{exact:true}).fill('Lokal');await page.getByLabel('Efternamn',{exact:true}).fill(name);await page.getByLabel('E-post',{exact:true}).fill(email);await page.getByLabel('Personalroll',{exact:true}).selectOption({label:'Kvartersvärd'});
  await page.getByRole('button',{name:'Skapa och skicka aktiveringsmejl',exact:true}).click();await page.locator('main').getByRole('status').filter({hasText:'skapades'}).waitFor();
  const pending=(await poll(async()=>(await db.query('SELECT * FROM public."User" WHERE "organizationId"=$1 AND email=$2',[fixtures.organizationId,email])).rows,rows=>rows.length===1,'Pending staff provision'))[0];
  assert.equal(pending.isActive,false);assert.equal(pending.emailVerifiedAt,null);
  const assignments=(await db.query('SELECT "roleId","propertyId" FROM public."UserRole" WHERE "userId"=$1 ORDER BY id',[pending.id])).rows;
  await visit(page,`/admin/anvandare?anvandare=${pending.id}`);await page.getByText('Inbjuden – väntar på aktivering',{exact:true}).waitFor();
  await page.getByRole('checkbox',{name:'Jag vill skicka en ny aktiveringslänk till det här kontot.',exact:true}).check();await page.getByRole('button',{name:'Skicka aktiveringslänk igen',exact:true}).click();
  await page.locator('main').getByRole('status').filter({hasText:/aktiveringslänk|utskick|e-posttjänst/i}).waitFor();
  await poll(async()=>(await db.query('SELECT count(*) FROM public."AuditEvent" WHERE "organizationId"=$1 AND "entityId"=$2 AND action=$3',[fixtures.organizationId,pending.id,'staff_activation_resent'])).rows[0],value=>Number(value.count)===1,'One resend audit');
  const current=await row('User',pending.id);assert.equal(current.authUserId,pending.authUserId);assert.equal(current.isActive,false);assert.equal(current.emailVerifiedAt,null);
  assert.deepEqual((await db.query('SELECT "roleId","propertyId" FROM public."UserRole" WHERE "userId"=$1 ORDER BY id',[pending.id])).rows,assignments);
  const auth=(await db.query('SELECT email_confirmed_at,invited_at FROM auth.users WHERE id=$1',[pending.authUserId])).rows[0];assert.equal(auth.email_confirmed_at,null);assert.ok(auth.invited_at);
  await page.screenshot({path:`${evidence}/admin-staff-invitation-resend.png`,fullPage:true});
  return{sameAuthIdentity:true,unchangedRoles:true,stillPending:true,resendAudited:true,localMailOnly:true};
 });

 await scenario('admin-unit-type-fields-address-inheritance-and-save',async()=>{
  const name=tag();
  const first=await insert('Property',{organizationId:fixtures.organizationId,name:`${name} A`,address:'Arvsgatan 1',postalCode:'12345',city:'Första staden'});
  const second=await insert('Property',{organizationId:fixtures.organizationId,name:`${name} B`,address:'Arvsgatan 2',postalCode:'23456',city:'Andra staden'});
  const{page}=await session('owner');await visit(page,'/admin/objekt?vy=ny');
  await page.getByRole('combobox',{name:'Objektstyp',exact:true}).selectOption('PARKING');
  await page.getByRole('group',{name:'Egenskaper för parkeringsplats',exact:true}).waitFor();
  assert.equal(await page.getByLabel('Antal rum (valfritt)',{exact:true}).count(),0);
  await page.getByRole('combobox',{name:'Objektstyp',exact:true}).selectOption('APARTMENT');
  await page.getByLabel('Antal rum (valfritt)',{exact:true}).waitFor();
  await page.getByRole('combobox',{name:'Fastighet',exact:true}).selectOption(first.id);
  await poll(()=>page.getByLabel('Adress',{exact:true}).inputValue(),value=>value===first.address,'Inherited property address');
  assert.equal(await page.getByLabel('Ort',{exact:true}).inputValue(),first.city);
  await page.getByLabel('Adress',{exact:true}).fill('Egen infart 7');
  await page.getByRole('combobox',{name:'Fastighet',exact:true}).selectOption(second.id);
  await poll(()=>page.getByLabel('Ort',{exact:true}).inputValue(),value=>value===second.city,'Unedited city follows property');
  assert.equal(await page.getByLabel('Adress',{exact:true}).inputValue(),'Egen infart 7');
  assert.equal(await page.getByLabel('Postnummer (valfritt)',{exact:true}).inputValue(),second.postalCode);
  await page.getByLabel('Objektsnummer',{exact:true}).fill(name);
  await page.getByLabel('Antal rum (valfritt)',{exact:true}).fill('2.5');
  await page.getByRole('checkbox',{name:'Husdjur tillåtna',exact:true}).check();
  await page.getByRole('combobox',{name:'Objektstyp',exact:true}).selectOption('APARTMENT_SALE');
  await page.getByLabel('Försäljningspris (kr, valfritt)',{exact:true}).fill('1000000');
  assert.equal(await page.getByLabel('Hyra (kr/mån, valfritt)',{exact:true}).count(),0);
  await page.getByRole('combobox',{name:'Objektstyp',exact:true}).selectOption('PARKING');
  await page.getByRole('group',{name:'Egenskaper för parkeringsplats',exact:true}).waitFor();
  assert.equal(await page.getByRole('checkbox',{name:'Husdjur tillåtna',exact:true}).count(),0);
  assert.equal(await page.getByLabel('Försäljningspris (kr, valfritt)',{exact:true}).count(),0);
  await page.getByLabel('Hyra (kr/mån, valfritt)',{exact:true}).fill('500');
  await page.getByRole('button',{name:'Skapa objekt',exact:true}).click();
  const saved=(await poll(async()=>(await db.query('SELECT id,"propertyId",type,address,city,"postalCode",rooms,price,rent,"petsAllowed",status FROM public."Unit" WHERE "organizationId"=$1 AND "unitNumber"=$2',[fixtures.organizationId,name])).rows,values=>values.length===1,'One type-specific unit'))[0];
  assert.equal(saved.propertyId,second.id);assert.equal(saved.type,'PARKING');assert.equal(saved.address,'Egen infart 7');assert.equal(saved.city,second.city);assert.equal(saved.postalCode,second.postalCode);
  assert.equal(saved.rooms,null);assert.equal(saved.price,null);assert.equal(saved.petsAllowed,false);assert.equal(Number(saved.rent),500);assert.equal(saved.status,'NOT_PUBLISHED');
  await page.getByRole('status').filter({hasText:`Objekt ${name} skapades.`}).waitFor();
  assert.equal(await page.getByLabel('Objektsnummer',{exact:true}).inputValue(),'');
  await visit(page,`/admin/objekt?objekt=${saved.id}`);await page.getByRole('link',{name:'Öppna fastighet',exact:true}).waitFor();assert.match(await page.locator('main').innerText(),/Egen infart 7/);
  assert.match(await page.getByRole('link',{name:'Visa annonser',exact:true}).getAttribute('href'),new RegExp(saved.id));
  assert.match(await page.getByRole('link',{name:'Visa felanmälningar',exact:true}).getAttribute('href'),new RegExp(saved.id));
  assert.equal(await page.getByRole('button',{name:'Radera',exact:true}).count(),1);assert.equal(await page.getByRole('button',{name:/Ja, radera/}).count(),0);
  await page.getByRole('link',{name:'Öppna fastighet',exact:true}).click();await page.waitForURL(url=>url.pathname==='/admin/fastigheter'&&url.searchParams.get('fastighet')===second.id);await page.getByRole('heading',{name:second.name,exact:true}).waitFor();
  await page.getByRole('link',{name:'Nytt objekt',exact:true}).click();await page.waitForURL(url=>url.pathname==='/admin/objekt'&&url.searchParams.get('vy')==='ny'&&url.searchParams.get('fastighet')===second.id);
  assert.equal(await page.getByRole('combobox',{name:'Fastighet',exact:true}).inputValue(),second.id);assert.equal(await page.getByLabel('Adress',{exact:true}).inputValue(),second.address);
  await visit(page,`/admin/objekt?${new URLSearchParams({q:name,adress:'Egen infart 7',fastighet:second.id})}`);assert.equal(await page.getByRole('link',{name:'Öppna objekt',exact:true}).count(),1);
  await page.getByRole('link',{name:'Öppna objekt',exact:true}).click();await page.waitForURL(url=>url.searchParams.get('objekt')===saved.id);await page.getByRole('link',{name:'Skapa annons',exact:true}).click();await page.waitForURL(url=>url.pathname==='/admin/annonser'&&url.searchParams.get('objekt')===saved.id&&url.searchParams.get('vy')==='ny');
  await page.getByRole('heading',{name:'Skapa annons',exact:true}).waitFor();
  await visit(page,`/admin/objekt?objekt=${fixtures.tenantUnitId}`);const activeContract=await row('Contract',fixtures.contractId);assert.ok((await page.locator('main').innerText()).includes(activeContract.contractNumber));assert.ok(await page.locator(`main a[href="/admin/hyresgaster/${fixtures.accounts.tenant.personId}"]`).count());
  await page.screenshot({path:`${evidence}/admin-unit-type-fields.png`,fullPage:true});
  return{typeSpecificFields:true,addressInherited:true,deliberateAddressPreserved:true,irrelevantFieldsNotPersisted:true,oneCreatedUnit:true,successfulFormReset:true,propertyAndUnitDetailLinks:true,newUnitFromProperty:true,addressAndNumberSearch:true,listingFromUnit:true,activeContractAndTenantContext:true};
 });

 await scenario('admin-structured-demo-integration-success-and-failure',async()=>{
  const name=tag();const previouslyActive=(await db.query('SELECT id FROM public."IntegrationConnection" WHERE "organizationId"=$1 AND provider=$2 AND "isActive"=true',[fixtures.organizationId,'mock'])).rows.map(value=>value.id);
  let connection;
  // The canonical one-active-provider rule remains enforced. Preserve any
  // earlier disposable fixture and restore it after this isolated demo case.
  await db.query('UPDATE public."IntegrationConnection" SET "isActive"=false WHERE "organizationId"=$1 AND provider=$2 AND "isActive"=true',[fixtures.organizationId,'mock']);
  try{
   const{page,context}=await session('owner');await visit(page,'/admin/integrationer');
   const disclosure=page.locator('details').filter({has:page.locator('summary').filter({hasText:'Ny anslutning'})});await disclosure.locator('summary').click();
   assert.equal(await disclosure.getByRole('combobox',{name:'Bokföringsleverantör',exact:true}).inputValue(),'mock');
   assert.equal(await disclosure.locator('textarea').count(),0);assert.match(await disclosure.innerText(),/Fortnox, Visma, Björn Lundén och Business Central är inte anslutningsbara/);
   await disclosure.getByLabel('Anslutningens namn',{exact:true}).fill(name);await disclosure.getByRole('button',{name:'Skapa demokoppling',exact:true}).click();
   connection=(await poll(async()=>(await db.query('SELECT id,provider,"credentialsEncrypted","webhookSecret","lastSyncAt" FROM public."IntegrationConnection" WHERE "organizationId"=$1 AND name=$2',[fixtures.organizationId,name])).rows,values=>values.length===1,'Created structured demo connection'))[0];
   assert.equal(connection.provider,'mock');assert.equal(connection.credentialsEncrypted,null);
   await disclosure.getByRole('status').filter({hasText:'Demokopplingen skapades'}).waitFor();
   await context.grantPermissions(['clipboard-read','clipboard-write']);await disclosure.getByRole('button',{name:'Kopiera Webhook-hemlighet',exact:true}).click();await disclosure.getByText('Kopierat',{exact:true}).waitFor();
   assert.ok((await page.evaluate(()=>navigator.clipboard.readText()))===connection.webhookSecret,'The one-time demo webhook secret was copied without exposing it in logs.');
   await visit(page,'/admin/integrationer');assert.equal(await page.getByRole('button',{name:'Kopiera Webhook-hemlighet',exact:true}).count(),0);
   const card=page.getByRole('listitem').filter({hasText:name});assert.equal(await card.count(),1);assert.match(await card.innerText(),/Senast lyckad synk: aldrig/);
   await card.getByRole('button',{name:'Synka kunder',exact:true}).click();
   const successful=await poll(async()=>(await db.query('SELECT status,"itemsProcessed","itemsFailed" FROM public."IntegrationSyncJob" WHERE "connectionId"=$1 ORDER BY "createdAt" DESC',[connection.id])).rows,values=>values.length===1&&values[0].status==='COMPLETED','Demo sync completion');
   assert.equal(successful[0].itemsProcessed,0);assert.equal(successful[0].itemsFailed,0);
   await card.getByRole('status').filter({hasText:'Synkroniseringen är klar.'}).waitFor();
   const lastSuccess=(await row('IntegrationConnection',connection.id)).lastSyncAt;assert.ok(lastSuccess);assert.ok(!(await card.innerText()).includes('Senast lyckad synk: aldrig'));
   await db.query('UPDATE public."IntegrationConnection" SET settings=$2::jsonb WHERE id=$1',[connection.id,JSON.stringify({failFetch:true})]);
   await card.getByRole('button',{name:'Synka kunder',exact:true}).click();
   await card.getByRole('alert').filter({hasText:'Kontrollera leverantörens tillgänglighet'}).waitFor();
   const jobs=(await db.query('SELECT status,"itemsProcessed","itemsFailed" FROM public."IntegrationSyncJob" WHERE "connectionId"=$1 ORDER BY "createdAt"',[connection.id])).rows;
   assert.deepEqual(jobs.map(value=>value.status),['COMPLETED','FAILED']);
   assert.equal(String((await row('IntegrationConnection',connection.id)).lastSyncAt),String(lastSuccess));
   await page.getByRole('link',{name:'Misslyckade',exact:true}).click();await page.waitForURL(url=>url.searchParams.get('jobbstatus')==='failed');
   const failedRow=page.getByRole('table',{name:'Synkjobb',exact:true}).getByRole('row').filter({hasText:name});assert.equal(await failedRow.count(),1);assert.match(await failedRow.innerText(),/Misslyckad/);assert.match(await failedRow.innerText(),/Kontrollera leverantörens tillgänglighet/);
   await page.screenshot({path:`${evidence}/admin-integration-failed-sync.png`,fullPage:true});
   return{structuredDemoOnly:true,oneTimeSecretCopied:true,successfulSync:true,configuredDemoFailure:true,lastSuccessfulTimestampPreserved:true,failedJobFilter:true,externalProviderCalled:false};
  }finally{
   await db.query('UPDATE public."IntegrationConnection" SET "isActive"=false WHERE "organizationId"=$1 AND provider=$2 AND name=$3',[fixtures.organizationId,'mock',name]);
   if(previouslyActive.length)await db.query('UPDATE public."IntegrationConnection" SET "isActive"=true WHERE id=ANY($1::text[])',[previouslyActive]);
  }
 });

 await scenario('admin-viewing-participants-and-application-comparison',async()=>{
  const{page,context}=await session('owner');const name=tag();const viewing=await insert('Viewing',{organizationId:fixtures.organizationId,listingId:fixtures.publishedListingId,kind:'GROUP',startsAt:new Date(Date.now()+3*86400000),endsAt:new Date(Date.now()+3*86400000+3600000),maxAttendees:5,location:name});
  await insert('ViewingAttendee',{viewingId:viewing.id,personId:fixtures.accounts.tenant.personId,status:'BOOKED'});await insert('ViewingAttendee',{viewingId:viewing.id,personId:fixtures.protectedPersonId,status:'BOOKED'});await insert('ViewingAttendee',{viewingId:viewing.id,personId:fixtures.accounts.applicant.personId,applicationId:fixtures.mainApplicationId,status:'CANCELLED'});
  await visit(page,`/admin/visningar?visning=${viewing.id}`);assert.match(await page.locator('main').innerText(),/2 av 5/);assert.match(await page.locator('main').innerText(),/Skyddad person/);assert.ok(!(await page.locator('main').innerText()).includes('Får ej läcka'));
  await page.getByRole('combobox',{name:/Bokningsstatus/}).selectOption('CANCELLED');await page.getByRole('button',{name:'Visa deltagare',exact:true}).click();await page.waitForURL(url=>url.searchParams.get('status')==='CANCELLED');assert.equal(await page.getByRole('heading',{name:'Skyddad person',exact:true}).count(),0);await page.getByRole('link',{name:'Öppna ansökan',exact:true}).waitFor();
  const other=await session('otherTenant');const denial=await other.context.request.get(`/admin/visningar?visning=${viewing.id}`,{maxRedirects:0});assert.ok([303,307,308,403,404].includes(denial.status()));
  // Each run needs its own applicant: the canonical one-active-application
  // constraint must continue to reject reuse of tenant + listing from a prior run.
  const comparisonPerson=await insert('Person',{organizationId:fixtures.organizationId,firstName:'Lokal',lastName:name});
  await insert('PersonRole',{personId:comparisonPerson.id,role:'APPLICANT'});
  const comparison=await insert('Application',{organizationId:fixtures.organizationId,listingId:fixtures.publishedListingId,status:'UNDER_REVIEW',submittedAt:new Date(),consentGivenAt:new Date(),monthlyIncome:26000,employment:'anstalld'});await insert('ApplicationMember',{applicationId:comparison.id,personId:comparisonPerson.id,role:'MAIN_APPLICANT'});
  await visit(page,`/admin/ansokningar?annons=${fixtures.publishedListingId}&sidstorlek=10`);await page.getByRole('button',{name:'Jämför ansökningar på den här sidan',exact:true}).click();const compare=page.getByRole('region',{name:'Jämför ansökningar'});await compare.getByRole('checkbox').nth(0).check();await compare.getByRole('checkbox').nth(1).check();await compare.getByRole('button',{name:'Visa jämförelse (2)',exact:true}).click();await compare.getByRole('heading',{name:'Jämförelse av 2 ansökningar',exact:true}).waitFor();
  assert.equal(await compare.getByRole('heading',{name:'Jämförelse av 2 ansökningar',exact:true}).evaluate(node=>node===document.activeElement),true);assert.ok(!(await compare.innerText()).includes('Särskilda behov'));
  await visit(page,`/admin/ansokningar/${comparison.id}?annons=${fixtures.publishedListingId}&sida=1&sidstorlek=10`);assert.equal(await page.locator('[aria-current="step"]').count(),1);assert.match(await page.locator('[aria-current="step"]').innerText(),/Granskning/);assert.match(await page.getByRole('link',{name:'Till ansökningar',exact:true}).getAttribute('href'),/sidstorlek=10/);
  const supplement=page.locator('form').filter({has:page.getByRole('button',{name:'Begär komplettering',exact:true})});
  await supplement.getByRole('button',{name:'Lägg till malltext',exact:true}).click();
  const body=supplement.getByLabel('Vilka uppgifter behöver kompletteras?',{exact:true});
  await poll(()=>body.inputValue(),value=>value.includes('uppdaterade kontaktuppgifter'),'Template appended by hydrated client');
  await page.getByRole('link',{name:'Till ansökningar',exact:true}).click();const unsaved=page.getByRole('dialog',{name:'Du har osparade ändringar'});await unsaved.waitFor();await unsaved.getByRole('button',{name:'Stanna kvar',exact:true}).click();
  await body.fill('Egen förklaring till kompletteringen.');await supplement.getByRole('combobox',{name:'Meddelandemall',exact:true}).selectOption('income');await supplement.getByRole('button',{name:'Lägg till malltext',exact:true}).click();
  const requestText=await body.inputValue();assert.match(requestText,/^Egen förklaring till kompletteringen\.\n\nVi behöver ett aktuellt underlag/);
  await body.fill('A'.repeat(3999));await supplement.getByRole('button',{name:'Lägg till malltext',exact:true}).click();await supplement.getByRole('alert').filter({hasText:'längre än 4 000'}).waitFor();assert.equal((await body.inputValue()).length,3999);
  await body.fill(requestText);const removeAbort=await abortAction(page,`/admin/ansokningar/${comparison.id}`);
  try{await supplement.getByRole('button',{name:'Begär komplettering',exact:true}).click();await supplement.getByRole('alert').waitFor();}finally{await removeAbort();}
  assert.equal(removeAbort.aborted,true,'The supplement action request was actually interrupted.');assert.equal(await body.inputValue(),requestText);assert.equal((await row('Application',comparison.id)).status,'UNDER_REVIEW');
  assert.equal(Number((await db.query('SELECT count(*) FROM public."ApplicationStatusEvent" WHERE "applicationId"=$1',[comparison.id])).rows[0].count),0);
  await supplement.getByRole('button',{name:'Begär komplettering',exact:true}).click();await poll(()=>row('Application',comparison.id),value=>value.status==='NEEDS_SUPPLEMENT','Canonical supplement request');
  const events=(await db.query('SELECT comment,"toStatus" FROM public."ApplicationStatusEvent" WHERE "applicationId"=$1',[comparison.id])).rows;assert.equal(events.length,1);assert.equal(events[0].comment.replace(/\r\n/g,'\n'),requestText);assert.equal(events[0].toStatus,'NEEDS_SUPPLEMENT');
  await page.getByRole('heading',{name:'Kompletteringar',exact:true}).waitFor();assert.ok((await page.locator('main').innerText()).replace(/\r\n/g,'\n').includes(requestText));
  await page.setViewportSize({width:390,height:844});await visit(page,`/admin/visningar?visning=${viewing.id}`);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:`${evidence}/admin-viewing-participants-mobile.png`,fullPage:true});
  return{bookedCount:2,cancelledFilter:true,protectedMasking:true,nonStaffDenied:true,comparison:true,processStep:true,supplementTemplateAppend:true,templateLengthGuard:true,templateLeaveWarning:true,supplementTransportRetention:true,canonicalSupplementRequest:true};
 });

 await scenario('admin-contractor-report-review-retention-and-receipt',async()=>{
  const number=Number((await db.query('SELECT COALESCE(MAX("orderNumber"),800000)+1 n FROM public."WorkOrder" WHERE "organizationId"=$1',[fixtures.organizationId])).rows[0].n);
  const order=await insert('WorkOrder',{organizationId:fixtures.organizationId,requestId:fixtures.requestId,supplierId:fixtures.supplierId,orderNumber:number,title:tag(),description:'Isolerad rapportverifiering',status:'IN_PROGRESS',priority:'NORMAL'});
  const{page}=await session('contractor');await visit(page,`/entreprenor?order=${order.id}`);await page.getByRole('combobox',{name:'Nästa steg',exact:true}).selectOption('DONE');
  await page.getByLabel('Arbetad tid (timmar)',{exact:true}).fill('1,5');await page.getByLabel('Kostnad (kr, valfritt)',{exact:true}).fill('250,50');await page.getByLabel('Material (valfritt)',{exact:true}).fill('En packning');await page.getByLabel('Utfört arbete och kvarstående åtgärder',{exact:true}).fill('Bytte packning och provade kranen.');
  const reviewed=page.getByRole('checkbox',{name:'Jag har granskat rapporten och vill lämna den till förvaltningen.',exact:true});const submit=page.locator('form').filter({has:reviewed}).locator('button[type="submit"]');assert.equal(await submit.isDisabled(),true);await reviewed.check();
  await page.getByLabel('Material (valfritt)',{exact:true}).fill('Två packningar');assert.equal(await reviewed.isChecked(),false);await reviewed.check();
  const removeAbort=await abortAction(page,'/entreprenor');try{await submit.click();await page.locator('main').getByRole('alert').waitFor();}finally{await removeAbort();}
  assert.equal(removeAbort.aborted,true,'The contractor report action request was actually interrupted.');
  assert.equal(await page.getByLabel('Arbetad tid (timmar)',{exact:true}).inputValue(),'1,5');assert.equal(await page.getByLabel('Material (valfritt)',{exact:true}).inputValue(),'Två packningar');assert.equal(await reviewed.isChecked(),true);assert.equal((await row('WorkOrder',order.id)).status,'IN_PROGRESS');
  await submit.click();await poll(()=>row('WorkOrder',order.id),value=>value.status==='DONE','Completed report saved');await page.getByRole('status').filter({hasText:'Arbetsrapporten är mottagen'}).waitFor();
  const report=await row('WorkOrder',order.id);assert.equal(Number(report.timeReported),1.5);assert.equal(Number(report.cost),250.5);assert.equal(report.materialsUsed,'Två packningar');assert.match(await page.locator('main').innerText(),/Bytte packning och provade kranen/);
  await page.screenshot({path:`${evidence}/contractor-report-receipt.png`,fullPage:true});
  const staff=await session('owner');await visit(staff.page,`/admin/arbetsorder?order=${order.id}`);
  await staff.page.getByRole('combobox',{name:'Nästa steg',exact:true}).selectOption('IN_PROGRESS');
  await staff.page.getByRole('button',{name:'Begär fortsatt arbete',exact:true}).click();
  await poll(()=>row('WorkOrder',order.id),value=>value.status==='IN_PROGRESS','Report returned for further work');
  await visit(page,`/entreprenor?order=${order.id}`);
  await page.getByRole('combobox',{name:'Nästa steg',exact:true}).selectOption('DONE');
  assert.equal(Number(await page.getByLabel('Kostnad (kr, valfritt)',{exact:true}).inputValue()),250.5);
  await page.getByRole('button',{name:'Rensa kostnaden',exact:true}).click();
  await page.getByRole('button',{name:'Rensa materialet',exact:true}).click();
  await page.getByText('Ingen kostnad angiven',{exact:true}).waitFor();
  await reviewed.check();await submit.click();
  const replaced=await poll(()=>row('WorkOrder',order.id),value=>value.status==='DONE','Reviewed replacement report saved');
  assert.equal(replaced.cost,null);assert.equal(replaced.materialsUsed,null);
  return{reviewRequired:true,editResetsConfirmation:true,transportRetention:true,storedReport:true,receipt:true,clearedPreviousReport:true};
 });

 await scenario('admin-sidebar-keyboard-and-audit-mobile',async()=>{
  const{page}=await session('owner');await visit(page,'/admin');await page.getByRole('button',{name:'Fäll ihop adminmenyn',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Visa hela adminmenyn',exact:true}).getAttribute('aria-expanded'),'false');
  await page.reload({waitUntil:'networkidle'});await page.getByRole('button',{name:'Visa hela adminmenyn',exact:true}).waitFor();await page.getByRole('button',{name:'Visa hela adminmenyn',exact:true}).click();
  await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Adminmeny',exact:true}).click();await page.getByRole('navigation',{name:'Adminmeny',exact:true}).getByRole('link',{name:'Visningar',exact:true}).focus();await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('button',{name:'Adminmeny',exact:true}).getAttribute('aria-expanded'),'false');assert.equal(await page.getByRole('button',{name:'Adminmeny',exact:true}).evaluate(node=>node===document.activeElement),true);
  await visit(page,'/admin/revisionslogg?sidstorlek=10');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.getByLabel('Område',{exact:true}).selectOption('work_order');await page.getByRole('button',{name:'Visa händelser',exact:true}).click();await page.waitForURL(url=>url.searchParams.get('entity')==='work_order');assert.match(await page.locator('main').innerText(),/Utförd av/);
  const changes=page.locator('details').filter({has:page.locator('summary').filter({hasText:'Visa ändrade uppgifter'})}).first();if(await changes.count()){await changes.locator('summary').click();assert.match(await changes.innerText(),/Före/);assert.match(await changes.innerText(),/Efter/);}
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:`${evidence}/admin-audit-mobile-filter.png`,fullPage:true});
  return{persistedCollapse:true,escapeRestoresFocus:true,auditFilter:true,noMobileOverflow:true};
 });
}
