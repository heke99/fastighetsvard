import assert from 'node:assert/strict'
export async function verify({tab,check,app}) {
 const run=(id,role,path,width,test)=>check(id,async()=>{
  const p=await tab(role)
  try {
   await p.setViewportSize({width,height:820})
   const r=await p.goto(new URL(path,app).href,{waitUntil:'networkidle'})
   assert.equal(r.status(),200)
   assert.equal(new URL(p.url()).pathname,path.split('?')[0])
   await test(p)
  } finally {await p.close()}
 })
 const fields=async(p,map)=>{for(const [k,v] of Object.entries(map)) assert.equal(await p.locator('#'+k).inputValue(),v)}
 const filters={q:'Tak',prio:'URGENT',tid:'upcoming',sort:'oldest'}
 const path='/entreprenor?'+new URLSearchParams({...filters,status:'active',sida:'2'})
 const dayLink='section[aria-labelledby="today-orders"] a[href*="order="]'
 const result=p=>p.locator('h2').filter({hasText:/^Tak QA24 /}).first().waitFor()
 const calendar=async p=>{
  await p.getByRole('link',{name:'Öppna kalendern',exact:true}).click()
  await p.locator('#agenda').waitFor()
  const day=new URL(p.url()).searchParams.get('dag')
  assert.ok(day)
  assert.ok((await p.locator('#agenda').innerText()).includes(day))
  return day
 }
 await run('K73','worker',path,1280,async p=>{
  await result(p)
  await p.locator('nav[aria-label="Grupper av arbetsorder"]').getByText('Bokade',{exact:true}).click()
  await p.waitForURL(u=>u.searchParams.get('status')==='BOOKED')
  await result(p)
  assert.deepEqual(Object.fromEntries(new URL(p.url()).searchParams),{...filters,status:'BOOKED'})
  await fields(p,{'work-search':'Tak','work-priority':'URGENT','work-time':'upcoming','work-sort':'oldest','work-status':'BOOKED'})
 })
 await run('K103','worker',path,1280,async p=>{
  await result(p)
  const title=await p.locator('h2').filter({hasText:/^Tak QA24 /}).first().innerText()
  await p.locator(dayLink).filter({hasText:'Tak QA24 1'}).click()
  await p.getByRole('link',{name:'Till mina arbetsorder',exact:true}).click()
  await p.waitForURL(u=>u.pathname==='/entreprenor'&&!u.searchParams.has('order'))
  await p.locator('#today-orders').waitFor()
  await result(p)
  assert.deepEqual(Object.fromEntries(new URL(p.url()).searchParams),{...filters,status:'active',sida:'2'})
  await p.getByRole('heading',{name:title,exact:true}).waitFor()
  const day=await calendar(p)
  await p.locator('section[aria-labelledby="agenda"] a').filter({hasText:'Tak QA24 1'}).click()
  await p.getByRole('link',{name:'Tillbaka till kalendern'}).click()
  await p.locator('#agenda').waitFor()
  assert.equal(new URL(p.url()).searchParams.get('dag'),day)
  await p.locator('a[aria-current="date"][aria-label^="'+day+'"]').waitFor()
 })
 await run('K119','worker','/entreprenor',375,async p=>{
  await calendar(p)
  await p.locator('a[href="#agenda"]').click()
  await p.waitForFunction(()=>document.activeElement?.id==='agenda' && document.activeElement.getBoundingClientRect().bottom<=innerHeight && document.activeElement.getBoundingClientRect().top>=0)
  await p.locator('section[aria-labelledby="agenda"]').getByText(/Tak QA24 1$/).waitFor()
 })
 await run('K81','owner','/admin/objekt',1280,async p=>{
  const submit=async q=>{
   await p.locator('#q').fill(q)
   await p.locator('form:has(#q) button[type=submit]').click()
   await p.waitForURL(u=>u.searchParams.get('q')===q)
   await p.getByText(q,{exact:true}).first().waitFor()
  }
  const [property]=await p.locator('#fastighet').selectOption({label:'QA24 Objekt'})
  await p.locator('#status').selectOption('RENTED')
  await submit('QA81A')
  await fields(p,{q:'QA81A',fastighet:property,status:'RENTED'})
  await p.locator('a[href="/admin/objekt"]').filter({hasText:'Rensa'}).click()
  await p.waitForURL(u=>u.pathname==='/admin/objekt'&&!u.search)
  await fields(p,{q:'',adress:'',fastighet:'',status:''})
  await submit('QA81B')
  await fields(p,{q:'QA81B',adress:'',fastighet:'',status:''})
  assert.equal(await p.getByText('QA81A',{exact:true}).count(),0)
 })
 const nav='#mina-sidor-navigation'
 await run('K20','tenant','/mina-sidor',1280,async p=>{
  await p.locator(nav).getByText('Boendehistorik').waitFor()
  assert.equal(await p.locator(nav+' a[href="/mina-sidor/boende"]').count(),0)
  await p.locator(nav+' a[href="/mina-sidor/avtal"]').click()
  await p.getByText(/QA20-/).first().waitFor()
 })
 await run('K38','tenant','/mina-sidor',320,async p=>{
  const button=p.locator('button[aria-controls="mina-sidor-navigation"]')
  await button.focus();await p.keyboard.press('Enter')
  await p.locator(nav).getByText('Boendehistorik').waitFor()
  assert.ok(await p.locator(nav).evaluate(n=>document.documentElement.scrollWidth<=innerWidth && [...n.querySelectorAll('h2,a')].every(e=>e.scrollWidth<=e.clientWidth)))
  await p.keyboard.press('Escape')
  await p.locator(nav).waitFor({state:'hidden'})
  assert.ok(await button.evaluate(e=>document.activeElement===e))
  await button.click()
  await p.locator(nav+' a[href="/mina-sidor/dokument"]').click()
  await p.waitForURL(u=>u.pathname==='/mina-sidor/dokument')
  await p.getByRole('heading',{name:/dokument/i}).first().waitFor()
 })
 await run('K38-applicant','applicant','/mina-sidor',320,async p=>{
  const button=p.locator('button[aria-controls="mina-sidor-navigation"]')
  await button.focus();await p.keyboard.press('Enter')
  await p.locator(nav).getByText('Avtal och handlingar').waitFor()
  assert.ok(await p.locator(nav).evaluate(n=>document.documentElement.scrollWidth<=innerWidth && [...n.querySelectorAll('h2,a')].every(e=>e.scrollWidth<=e.clientWidth)))
  await p.keyboard.press('Escape')
  await p.locator(nav).waitFor({state:'hidden'})
  assert.ok(await button.evaluate(e=>document.activeElement===e))
  await button.click()
  await p.locator(nav+' a[href="/mina-sidor/dokument"]').click()
  await p.waitForURL(u=>u.pathname==='/mina-sidor/dokument')
  await p.getByRole('heading',{name:/dokument/i}).first().waitFor()
 })
 await run('K121','tenant','/mina-sidor/fakturor',1280,async p=>{
  const box=p.getByRole('checkbox',{name:/Välj faktura QA121-/})
  await box.check()
  const [resp]=await Promise.all([p.waitForResponse(r=>new URL(r.url()).pathname==='/api/auth/invoices/download'&&r.request().method()==='POST'),p.getByRole('button',{name:'Ladda ner valda (1)'}).click()])
  assert.equal(resp.status(),502)
  await p.getByRole('alert').filter({hasText:/PDF för faktura QA121-.*kunde inte hämtas.*Inget ofullständigt paket/}).waitFor()
  assert.ok(await box.isChecked())
  assert.ok(await box.isEnabled())
 })
}
