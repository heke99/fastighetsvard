import assert from 'node:assert/strict'
export async function verify({app,tab,check,org='qa-ret-8b962e'}){
 assert.equal(org,'qa-ret-8b962e')
 const k=org+'-stay', base='/admin/avtal', single=n=>base+'?avtal='+k+n
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm'}).format(new Date())
 const [y,m,d]=day.split('-').map(Number)
 const iso=(offset,month=0)=>new Date(Date.UTC(y,m-1+month,d+offset)).toISOString().slice(0,10)
 const slot=n=>iso(n)+'T13:15'
 const load=async(p,path)=>{
  assert.equal((await p.goto(app+path,{waitUntil:'networkidle'})).status(),200)
  assert.equal(new URL(p.url()).pathname,path.split('?')[0])
  await p.locator('h1').first().waitFor()
 }
 const run=(id,fn)=>check(id,async()=>{
  const pages=[]
  async function open(path,who='owner'){
   const p=await tab(who)
   pages.push(p)
   p.setDefaultTimeout(7500)
   await p.setViewportSize({width:1440,height:900})
   await load(p,path)
   return p
  }
  try{await fn(open)} finally {for(const p of pages)await p.context().close().catch(()=>{})}
 })
 const submit=f=>f.locator('button[type=submit]').click()
 const expand=async f=>{
  const details=f.locator('xpath=ancestor::details[1]')
  if(!await details.evaluate(e=>e.open))await details.locator(':scope > summary').click()
 }
 const plan=async(p,n,time,place)=>{
  const f=p.locator('#avtal-'+k+n+' form:has([name=meetingPlace])')
  await expand(f)
  await f.locator('[name=scheduledAt]').fill(time)
  await f.locator('[name=meetingPlace]').fill(place)
  await f.locator('[name=nextStep]').fill('QA nyckel')
  return f
 }
 await run('K05-K20-K38-current',async open=>{
  const p=await open('/mina-sidor','tenant'), nav=p.locator('#mina-sidor-navigation')
  const toggle=p.locator('button[aria-controls=mina-sidor-navigation]')
  for(const width of [1440,320,375,768]){
   await p.setViewportSize({width,height:860})
   if(width<1024)await toggle.click()
   await nav.locator('h2').first().waitFor()
   assert.equal(await nav.locator('h2').first().innerText().then(s=>s.toLowerCase()),'mitt boende')
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   if(width===768)break
   if(width<1024){
    await p.keyboard.press('Escape')
    await nav.waitFor({state:'hidden'})
    assert(await toggle.evaluate(e=>e===document.activeElement))
   }
  }
  await nav.locator('a[href="/mina-sidor/boende"]').click()
  await p.waitForURL(u=>u.pathname==='/mina-sidor/boende')
  await nav.waitFor({state:'hidden'})
  await p.locator('#boende-'+k+'1').waitFor()
  assert.deepEqual(await p.locator('[id^=boende-'+k+']').evaluateAll(es=>es.map(e=>e.id).sort()),['boende-'+k+1,'boende-'+k+4])
  await toggle.click()
  await nav.locator('a[href="/mina-sidor/avtal"]').click()
  await p.waitForURL(u=>u.pathname==='/mina-sidor/avtal')
  for(const n of [1,2,3,4])await p.getByText(k+n,{exact:false}).first().waitFor()
 })
 await run('K95',async open=>{
  const p=await open('/admin'),list=await open(single(1))
  const booked=await list.locator('#avtal-'+k+'1 [name=scheduledAt]').inputValue()
  for(const [status,ids] of [['overdue',[3,4]],['time_passed',[4]],['unbooked',booked?[3]:[1,3]]]){
   const path=base+'?status=move_in_'+status
   const card=p.locator('a[href="'+path+'"]').first()
   const count=Number(await card.locator('p').last().textContent())
   await load(list,path)
   assert.equal(await list.locator('tr[id^=avtal-]').count(),count)
   assert.deepEqual(await list.locator('tr[id^=avtal-'+k+']').evaluateAll(es=>es.map(e=>e.id).sort()),ids.map(n=>'avtal-'+k+n))
  }
 })
 await run('K93',async open=>{
  const p=await open(single(1)), f=await plan(p,1,slot(231),'QA Efter')
  await submit(f)
  await f.getByText(/Välj en framtida tid inom avtalets giltighetstid/).waitFor()
  assert.equal(await f.locator('[name=scheduledAt]').inputValue(),slot(231))
 })
 await run('K94',async open=>{
  const p=await open(single(3)),f=p.locator('#avtal-'+k+'3 form:has([value=move_in])')
  await expand(f)
  const boxes=f.getByRole('checkbox')
  assert.equal(await boxes.count(),4)
  for(const box of await boxes.all())await box.check()
  await submit(f)
  await f.getByText(/Inflyttningen ligger efter sista hyresdagen/).waitFor()
  await f.locator('summary').click()
  await f.locator('[name=actualMoveInDate]').fill(iso(-2))
  await submit(f)
  await f.getByText(/Ange både en giltig inflyttningsdag/).waitFor()
 })
 await run('K98',async open=>{
  const [a,b]=await Promise.all([open(single(1)),open(single(1))])
  const old=await plan(a,1,slot(6),'QA Utkast')
  const version=await old.locator('[name=expectedUpdatedAt]').inputValue()
  const fresh=b.locator('#avtal-'+k+'1 [name=meetingPlace]')
  const place=(await fresh.inputValue())==='QA A'?'QA B':'QA A'
  const f=await plan(b,1,slot(5),place)
  await submit(f)
  await f.getByText(/Inflyttningstiden är bekräftad/).waitFor()
  await submit(old)
  await old.getByText(/Inflyttningen har ändrats/).waitFor()
  assert.equal(await old.locator('[name=expectedUpdatedAt]').inputValue(),version)
  assert.equal(await old.locator('[name=meetingPlace]').inputValue(),'QA Utkast')
  await load(b,single(1))
  assert.equal(await fresh.inputValue(),place)
  assert.notEqual(await b.locator('#avtal-'+k+'1 [name=expectedUpdatedAt]').inputValue(),version)
 })
 const out=p=>p.locator('tr').filter({has:p.locator('a[href="'+single(3)+'"]')})
 const inspection=(p,type)=>out(p).locator('form:has([name=terminationId][value='+k+']):has([name=type][value='+type+']):has([name=scheduledAt])')
 await run('K99',async open=>{
  const p=await open('/admin/uppsagningar'),pre=inspection(p,'PRE_MOVE_OUT'),final=inspection(p,'FINAL')
  await expand(pre)
  const revision=await pre.locator('[name=version]').inputValue()
  const time=await final.locator('[name=scheduledAt]').inputValue()===slot(4)?slot(5):slot(4)
  await pre.locator('[name=scheduledAt]').fill(slot(2))
  await final.locator('[name=scheduledAt]').fill(time)
  await submit(final)
  await final.getByText(/Besiktningstiden är sparad/).waitFor()
  await pre.locator('..').getByText(/Uppgifterna har ändrats/).waitFor()
  assert.equal(await pre.locator('[name=scheduledAt]').inputValue(),slot(2))
  assert.equal(await pre.locator('[name=version]').inputValue(),revision)
  assert(await pre.locator('button[type=submit]').isDisabled())
  await pre.locator('..').getByRole('button',{name:/Kasta utkastet/}).click()
  assert.equal(await pre.locator('[name=scheduledAt]').inputValue(),'')
  assert.notEqual(await pre.locator('[name=version]').inputValue(),revision)
 })
 await run('K97',async open=>{
  const p=await open('/admin/uppsagningar'),pre=inspection(p,'PRE_MOVE_OUT'),final=inspection(p,'FINAL')
  await expand(pre)
  const time=await final.locator('[name=scheduledAt]').inputValue()
  assert(time)
  for(const t of [time,slot(8)]){
   await pre.locator('[name=scheduledAt]').fill(t)
   await Promise.all([p.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/admin/uppsagningar')),submit(pre)])
   await pre.getByText(/Förbesiktningen måste ligga före slutbesiktningen/).waitFor()
  }
 })
 await run('K96',async open=>{
  const p=await open('/admin/uppsagningar'),row=out(p)
  assert(await inspection(p,'FINAL').locator('[name=scheduledAt]').inputValue())
  await row.getByText('Avflyttningens checklista',{exact:true}).click()
  for(const step of ['keysReturned','inspectionCompleted','meterReadingRecorded','settlementReviewed']){
   const f=row.locator('form:has([name=step][value='+step+']):has([name=id][value='+k+'])')
   if(await f.locator('[name=revision]').inputValue())continue
   await submit(f)
   await f.getByRole('button',{name:'Uppdatera moment'}).waitFor()
  }
  const done=row.locator('form:has([name=intent][value=move_out]):has([name=id][value='+k+'])')
  await submit(done)
  await done.getByText(/Hantera kvarstående besiktningstider/).waitFor()
 })
 await run('K116',async open=>{
  const p=await open('/admin/omflyttningar')
  const row=p.locator('article').filter({has:p.locator('a[href="'+single(2)+'"]')})
  const claim=row.getByRole('button',{name:'Ta ansvar för ärendet'})
  if(await claim.isVisible())await claim.click()
  const f=row.locator('form:has([name=oldContractId])'), select=f.locator('select'),date=f.locator('[name=approvedEndDate]'),confirm=f.locator('[name=confirm]')
  for(const n of [1,4,1]){
   const min=iso(-d,n+1)
   await select.selectOption(k+n)
   assert.equal(await date.getAttribute('min'),min)
   assert.equal(await date.inputValue(),min)
   assert(!await confirm.isChecked())
   await date.fill(iso(-d-1,n+1))
   assert(await date.evaluate(e=>e.validity.rangeUnderflow))
   await confirm.check()
  }
 })
}
