/** Final maintenance workflows, driven by real UI and verified against the local DB. */
import assert from 'node:assert/strict';

export async function runMaintenanceStaffScenarios({scenario,createMaintenanceCase,residentReply,session,visit,poll,row,maintenanceReceipts,actionReplayHeaders,fixtures,db,evidence}){
await scenario('maintenance-query-navigation',async()=>{
 const request=await createMaintenanceCase('Öppna ärende');const owner=await session('owner');
 await db.query('BEGIN');
 try{
  await db.query("SET LOCAL ROLE service_role");await db.query("SELECT set_config('request.jwt.claims', $1, true)",[JSON.stringify({role:'service_role'})]);
  await db.query('SELECT public.add_shared_maintenance_reply($1,$2,$3,$4,$5,$6 || n::text) FROM generate_series(1,51) n',[fixtures.organizationId,request.id,fixtures.accounts.tenant.userId,fixtures.accounts.tenant.personId,'Boende Test',`${fixtures.prefix} Sidindelat svar `]);
  await db.query('COMMIT');
 }catch(error){await db.query('ROLLBACK');throw error;}
 await visit(owner.page,`/admin/felanmalan?q=${encodeURIComponent(request.title)}&olasta=1`);
 await owner.page.getByRole('link').filter({has:owner.page.getByRole('heading',{name:request.title,exact:true})}).click();
 await owner.page.waitForURL(url=>url.searchParams.get('arende')===request.id);
 await owner.page.locator('[data-maintenance-read="initial"]').waitFor();
 await owner.page.locator('[data-maintenance-read="initial"]').scrollIntoViewIfNeeded();
 await poll(()=>maintenanceReceipts(request.id,'owner'),rows=>rows.some(r=>r.commentId===null),'Opened detail records original visibility');
 const messages=owner.page.locator('details').filter({has:owner.page.locator('summary').filter({hasText:'Meddelanden till hyresgästen'})});
 await messages.getByRole('link',{name:'Nästa',exact:true}).click();
 await owner.page.waitForURL(url=>url.searchParams.get('meddelandesida')==='2'&&url.searchParams.get('arende')===request.id);
 assert.equal(await owner.page.locator('[data-maintenance-read]').count(),2,'Second page shows exactly one of 51 replies plus original');
 await owner.page.getByRole('link',{name:'Till ärendelistan',exact:true}).click();
 await owner.page.waitForURL(url=>!url.searchParams.has('arende')&&url.searchParams.get('q')===request.title&&url.searchParams.get('olasta')==='1');
 await owner.page.getByRole('heading',{name:request.title,exact:true}).waitFor();
 await owner.page.getByRole('navigation',{name:'Filtrera ärenden',exact:true}).getByRole('link',{name:'Alla',exact:true}).click();
 await owner.page.waitForURL(url=>url.searchParams.get('status')==='all'&&url.searchParams.get('q')===request.title);
 await owner.page.getByRole('link',{name:'Rensa',exact:true}).click();
 await owner.page.waitForURL(url=>url.searchParams.get('status')==='all'&&!url.searchParams.has('q')&&!url.searchParams.has('olasta'));
});
await scenario('maintenance-personal-read-receipts',async()=>{
 const request=await createMaintenanceCase('Personlig läsning');const id=request.id;
 const first=await residentReply(id,`${fixtures.prefix} Första nya boendesvaret ${Date.now()}`);
 const owner=await session('owner'),manager=await session('manager');const detail=`/admin/felanmalan?arende=${id}`,list=`/admin/felanmalan?q=${encodeURIComponent(request.title)}&olasta=1`;
 await owner.page.setViewportSize({width:1280,height:700});
 await visit(owner.page,list);assert.equal(await owner.page.getByRole('heading',{name:request.title,exact:true}).count(),1);
 assert.equal((await maintenanceReceipts(id,'owner')).length,0);
 for(const headers of [{},{RSC:'1','Next-Router-Prefetch':'1'}]){
  const prefetched=await owner.context.request.get(detail,{headers});assert.equal(prefetched.status(),200);await prefetched.body();
 }
 assert.equal((await maintenanceReceipts(id,'owner')).length,0,'SSR and prefetch do not acknowledge communication');
 let ackRequest;
 owner.page.on('request',r=>{if(r.method()==='POST'&&r.headers()['next-action']&&r.postData()?.includes(id)&&!r.postData()?.includes('serviceDueDate'))ackRequest=r;});
 await visit(owner.page,detail);
 await owner.page.locator('[data-maintenance-read="initial"]').scrollIntoViewIfNeeded();
 await poll(()=>maintenanceReceipts(id,'owner'),rows=>rows.some(r=>r.commentId===null),'Visible original request acknowledged');
 const firstBox=await owner.page.locator(`[data-maintenance-read="${first.id}"]`).boundingBox();assert.ok(firstBox&&firstBox.y>=700,'Resident message remains below the viewport');
 assert.ok(!(await maintenanceReceipts(id,'owner')).some(r=>r.commentId===first.id),'Unseen rendered message remains unread');
 assert.equal((await maintenanceReceipts(id,'manager')).length,0,'A colleague has an independent receipt');
 await owner.page.locator(`[data-maintenance-read="${first.id}"]`).scrollIntoViewIfNeeded();
 await poll(()=>maintenanceReceipts(id,'owner'),rows=>rows.some(r=>r.commentId===first.id),'Visible resident reply acknowledged');
 await visit(owner.page,list);assert.equal(await owner.page.getByRole('heading',{name:request.title,exact:true}).count(),0);
 await visit(manager.page,list);assert.equal(await manager.page.getByRole('heading',{name:request.title,exact:true}).count(),1);
 assert.equal((await maintenanceReceipts(id,'manager')).length,0,'Opening the unread queue leaves the colleague unread');
 const tenant=await session('tenant'),foreign=await session('otherTenant');assert.ok(ackRequest,'Capture an actual read action');
 for(const blocked of [tenant,foreign]){
  const denied=await blocked.context.request.post(detail,{headers:actionReplayHeaders(ackRequest),data:ackRequest.postDataBuffer()});
  assert.match(await denied.text(),/Behörighet saknas/);
 }
 assert.equal((await maintenanceReceipts(id,'tenant')).length,0);assert.equal((await maintenanceReceipts(id,'otherTenant')).length,0);
 const reader=await session('readOnlyStaff');await reader.page.setViewportSize({width:390,height:844});await visit(reader.page,detail);
 assert.equal(await reader.page.getByLabel('Servicefrist – valfritt måldatum',{exact:true}).count(),0,'Read-only staff cannot change due dates');
 await reader.page.locator('[data-maintenance-read="initial"]').scrollIntoViewIfNeeded();
 await poll(()=>maintenanceReceipts(id,'readOnlyStaff'),rows=>rows.some(r=>r.commentId===null),'Read permission can save a personal receipt');
 const size=await reader.page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert.ok(size.scroll<=size.width+1,'Mobile maintenance detail does not overflow');
 await reader.page.screenshot({path:`${evidence}/maintenance-read-mobile.png`,fullPage:true});
 const seenLater=await residentReply(id,`${fixtures.prefix} Snapshot synligt svar ${Date.now()}`);
 let releaseAck;const gate=new Promise(resolve=>{releaseAck=resolve;});let held=false,committed=false;
 const hold=async route=>{
  const r=route.request();if(!held&&r.method()==='POST'&&r.headers()['next-action']&&r.postData()?.includes(seenLater.id)){
   held=true;await gate;await route.fetch();committed=true;await route.abort('failed');
  }else await route.continue();
 };
 await owner.page.route('**/admin/felanmalan**',hold);
 try{
  await visit(owner.page,detail);await owner.page.locator(`[data-maintenance-read="${seenLater.id}"]`).scrollIntoViewIfNeeded();
  await poll(async()=>held,Boolean,'Visible snapshot action held before commit');
  const unseen=await residentReply(id,`${fixtures.prefix} Osedd samtidig kommentar ${Date.now()}`);
  releaseAck();await poll(async()=>committed,Boolean,'Snapshot action committed despite response loss');
  await poll(()=>maintenanceReceipts(id,'owner'),rows=>rows.some(r=>r.commentId===seenLater.id),'Exact visible comment was acknowledged');
  assert.ok(!(await maintenanceReceipts(id,'owner')).some(r=>r.commentId===unseen.id),'Concurrent unseen reply is not covered by the older snapshot');
  assert.ok(!(await owner.page.locator('main').innerText()).includes(unseen.body));
  await owner.page.getByRole('button',{name:'Försök igen med läsmarkeringen',exact:true}).click();
  await poll(()=>owner.page.getByRole('button',{name:'Försök igen med läsmarkeringen',exact:true}).count(),count=>count===0,'Read receipt transport retry completed');
  assert.equal((await maintenanceReceipts(id,'owner')).filter(r=>r.commentId===seenLater.id).length,1,'Read retry is idempotent');
  assert.ok(!(await maintenanceReceipts(id,'owner')).some(r=>r.commentId===unseen.id));
  await visit(owner.page,list);assert.equal(await owner.page.getByRole('heading',{name:request.title,exact:true}).count(),1,'New unseen resident reply restores unread state');
  assert.equal((await maintenanceReceipts(id,'manager')).length,0);
 }finally{releaseAck();await owner.page.unroute('**/admin/felanmalan**',hold);}
});

await scenario('maintenance-service-due-conflict-and-permissions',async()=>{
 const request=await createMaintenanceCase('Servicefrist');const id=request.id;
 const readDue=async()=>(await db.query('SELECT \"serviceDueDate\"::text AS \"serviceDueDate\", \"serviceDueVersion\" FROM public.\"MaintenanceRequest\" WHERE id=$1',[id])).rows[0];
 const older=await residentReply(id,Array.from({length:70},(_,i)=>`Äldre rad ${i+1}: uppgifter om den droppande kranen.`).join('\n'));
 const newer=await residentReply(id,Array.from({length:70},(_,i)=>`Nyare rad ${i+1}: kompletterande boendeuppgifter.`).join('\n'));
 const owner=await session('owner'),manager=await session('manager'),reader=await session('readOnlyStaff');const detail=`/admin/felanmalan?arende=${id}`;
 await owner.page.setViewportSize({width:1280,height:600});await visit(owner.page,detail);
 await owner.page.locator('[data-maintenance-read="initial"]').scrollIntoViewIfNeeded();
 await poll(()=>maintenanceReceipts(id,'owner'),rows=>rows.some(r=>r.commentId===null),'Initial receipt before due date concurrency');
 assert.ok(!(await maintenanceReceipts(id,'owner')).some(r=>r.commentId===newer.id));
 const ownerInput=owner.page.getByLabel('Servicefrist – valfritt måldatum',{exact:true});assert.equal(await ownerInput.inputValue(),'');
 await visit(manager.page,detail);const managerInput=manager.page.getByLabel('Servicefrist – valfritt måldatum',{exact:true});
 const draft=`${fixtures.prefix} Oskickat personalsvar ${Date.now()}`;const replyLabel='Skriv ett meddelande som hyresgästen ser';
 await manager.page.getByLabel(replyLabel,{exact:true}).fill(draft);
 const today=(await db.query("SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date::text AS day")).rows[0].day;
 const day=offset=>new Date(new Date(`${today}T12:00:00Z`).getTime()+offset*86400000).toISOString().slice(0,10);
 const past=day(-1),future=day(7),intended=day(10);let dueRequest;
 manager.page.on('request',r=>{if(r.method()==='POST'&&r.headers()['next-action']&&r.postData()?.includes('serviceDueDate'))dueRequest=r;});
 await managerInput.fill(past);await manager.page.getByRole('button',{name:'Spara servicefrist',exact:true}).click();
 await poll(()=>readDue(),r=>r.serviceDueDate===past&&r.serviceDueVersion===1,'First staff due date saved');
 await manager.page.getByText(`Servicefristen sparades: ${past}.`,{exact:true}).waitFor();
 assert.equal(await manager.page.getByLabel(replyLabel,{exact:true}).inputValue(),draft,'Saving a due date retains another unsent form');assert.ok(await managerInput.isEnabled());
 await visit(reader.page,`/admin/felanmalan?q=${encodeURIComponent(request.title)}&frist=overdue`);assert.equal(await reader.page.getByRole('heading',{name:request.title,exact:true}).count(),1);
 assert.equal(await ownerInput.inputValue(),'','Pristine tab still shows its old snapshot before refresh');
 await owner.page.locator(`[data-maintenance-read="${newer.id}"]`).scrollIntoViewIfNeeded();
 await poll(()=>maintenanceReceipts(id,'owner'),rows=>rows.some(r=>r.commentId===newer.id),'Visible reply acknowledgement persisted');
 await poll(()=>owner.page.getByText('Sparar din läsmarkering …',{exact:true}).count(),count=>count===0,'Read receipt feedback settles');
 assert.equal(await ownerInput.inputValue(),'','Reading a message does not refresh unrelated form state');
 await owner.page.reload({waitUntil:'domcontentloaded'});await ownerInput.waitFor();
 await poll(()=>ownerInput.inputValue(),value=>value===past,'Explicit refresh loads the colleague’s saved date');
 const dueForm=owner.page.locator('form').filter({has:ownerInput});assert.equal(await dueForm.locator('[name="expectedVersion"]').inputValue(),'1');
 assert.ok(!(await maintenanceReceipts(id,'owner')).some(r=>r.commentId===older.id),'Later offscreen comment remains unread');
 await ownerInput.fill(intended);
 await managerInput.fill(future);await manager.page.getByRole('button',{name:'Spara servicefrist',exact:true}).click();
 await poll(()=>readDue(),r=>r.serviceDueDate===future&&r.serviceDueVersion===2,'Colleague changes due date again');
 await manager.page.getByText(`Servicefristen sparades: ${future}.`,{exact:true}).waitFor();assert.equal(await manager.page.getByLabel(replyLabel,{exact:true}).inputValue(),draft);
 await owner.page.getByLabel(replyLabel,{exact:true}).fill(draft);
 await owner.page.locator(`[data-maintenance-read="${older.id}"]`).scrollIntoViewIfNeeded();
 await poll(()=>maintenanceReceipts(id,'owner'),rows=>rows.some(r=>r.commentId===older.id),'Second visible message is acknowledged');
 await poll(()=>owner.page.getByText('Sparar din läsmarkering …',{exact:true}).count(),count=>count===0,'Read receipt finishes without a full view refresh');
 assert.equal(await ownerInput.inputValue(),intended,'Reading a message preserves dirty date input');assert.equal(await dueForm.locator('[name="expectedVersion"]').inputValue(),'1');
 assert.equal(await owner.page.getByLabel(replyLabel,{exact:true}).inputValue(),draft,'Reading a message preserves an unsent staff reply');
 await owner.page.getByRole('button',{name:'Spara servicefrist',exact:true}).click();
 await dueForm.getByRole('alert').waitFor();assert.match(await dueForm.getByRole('alert').innerText(),/ändrats|ladda om/i);
 assert.equal((await readDue()).serviceDueDate,future);assert.equal((await readDue()).serviceDueVersion,2);assert.equal(await ownerInput.inputValue(),intended);
 await reader.page.getByLabel('Servicefrist',{exact:true}).selectOption('upcoming');await reader.page.getByRole('button',{name:'Filtrera',exact:true}).click();
 await reader.page.waitForURL(url=>url.searchParams.get('frist')==='upcoming');assert.equal(await reader.page.getByRole('heading',{name:request.title,exact:true}).count(),1);
 assert.ok(dueRequest,'Capture a real due-date mutation');const before=await readDue();
 const denied=await reader.context.request.post(detail,{headers:actionReplayHeaders(dueRequest),data:dueRequest.postDataBuffer()});assert.match(await denied.text(),/Behörighet saknas/);
 assert.equal((await readDue()).serviceDueVersion,before.serviceDueVersion,'Read-only replay cannot update the date');
 await owner.page.getByRole('button',{name:'Ladda om ärendet',exact:true}).click();await ownerInput.waitFor();
 await poll(()=>ownerInput.inputValue(),value=>value===future,'Reload shows canonical due date');
 await owner.page.getByLabel(replyLabel,{exact:true}).fill(draft);
 await owner.page.getByRole('button',{name:'Ta bort datum',exact:true}).click();assert.equal((await readDue()).serviceDueDate,future,'Clear requires explicit confirmation');
 await owner.page.getByRole('button',{name:'Bekräfta borttagning av servicefrist',exact:true}).click();
 await poll(()=>readDue(),r=>r.serviceDueDate===null&&r.serviceDueVersion===3,'Confirmed due date removal');
 await owner.page.getByText('Servicefristen togs bort.',{exact:true}).waitFor();
 assert.equal(await owner.page.getByLabel(replyLabel,{exact:true}).inputValue(),draft,'Clearing a date retains an unsent staff reply');assert.ok(await ownerInput.isEnabled());
 assert.match(await owner.page.locator(`#due-heading-${id}`).locator('..').innerText(),/Ingen servicefrist satt/);
 assert.equal((await db.query('SELECT count(*)::integer AS n FROM public."MaintenanceComment" WHERE "requestId"=$1 AND body=$2',[id,draft])).rows[0].n,0,'A date mutation does not send the draft reply');
 await visit(reader.page,`/admin/felanmalan?q=${encodeURIComponent(request.title)}&frist=none`);assert.equal(await reader.page.getByRole('heading',{name:request.title,exact:true}).count(),1);
 await owner.page.screenshot({path:`${evidence}/maintenance-service-due-date.png`,fullPage:true});
});
}
