import assert from 'node:assert/strict'
export async function verify({tab,check,app}) {
 const people='/admin/hyresgaster', contacts=people+'/import/kontakter', list=people+'?q=Navsyntetisk&sidstorlek=10'
 const crumb='nav[aria-label="Sidans plats"]', nav='#admin-navigation'
 const size=(p,width)=>p.setViewportSize({width,height:840})
 const link=(p,path)=>p.locator(nav+' a[href="/admin/'+path+'"]')
 const rows=p=>p.locator('tr[id^="person-"]')
 async function open(who,path){
  const p=await tab(who)
  await size(p,1440)
  const r=await p.goto(new URL(path,app).href,{waitUntil:'networkidle'})
  assert.equal(r.status(),200)
  assert.equal(new URL(p.url()).pathname,path.split(/[?#]/)[0])
  await p.locator('h1').first().waitFor()
  await p.locator(nav).waitFor()
  return p
 }
 await check('K16',async()=>{
  const p=await open('owner','/admin/omflyttningar')
  const compact=p.getByRole('button',{name:'Fäll ihop adminmenyn'})
  if(await compact.isVisible())await compact.press('Enter')
  const current=p.locator(nav+' a[aria-current=page]')
  try{
   assert.equal(await current.getAttribute('href'),'/admin/omflyttningar')
   await current.locator('svg').waitFor()
   assert.equal(await current.getAttribute('title'),'Interna omflyttningar')
   await current.focus()
   assert(await current.evaluate(e=>document.activeElement===e))
   const group=p.locator(nav+' button[aria-label="Uthyrning"]')
   await group.press('Enter');await current.waitFor({state:'hidden'})
   await group.press('Enter');await current.waitFor()
  } finally {await p.getByRole('button',{name:'Visa hela adminmenyn'}).press('Enter')}
 })
 await check('K18',async()=>{
  const p=await open('owner','/admin/installningar')
  const system=p.locator(nav+' h2').filter({hasText:'Systeminställningar'}).locator('..')
  for(const path of ['integrationer','webhooks','api-nycklar','anvandare','revisionslogg']){
   await system.locator('a[href="/admin/'+path+'"]').waitFor()
   assert.equal(await link(p,path).count(),1)
  }
 })
 await check('K37',async()=>{
  const p=await open('owner','/admin/omflyttningar')
  const b=p.locator('button[aria-controls="admin-navigation"]')
  for(const width of [320,375,768]){
   await size(p,width);await b.press('ArrowDown')
   await p.locator(nav+' a[aria-current=page][href="/admin/omflyttningar"]').waitFor()
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   await p.keyboard.press('Escape');await p.locator(nav).waitFor({state:'hidden'})
   assert(await b.evaluate(e=>e===document.activeElement))
   assert.equal(new URL(p.url()).pathname,'/admin/omflyttningar')
  }
 })
 await check('K67',async()=>{
  const scoped=await open('scoped','/admin/annonser')
  await link(scoped,'ansokningar').waitFor()
  assert.equal(await link(scoped,'intresseanmalningar').count(),0)
  const p=await open('owner','/admin/ansokningar')
  await link(p,'intresseanmalningar').click()
  await p.waitForURL(u=>u.pathname==='/admin/intresseanmalningar')
  await p.locator(crumb+' [aria-current=page]').filter({hasText:'Intresseanmälningar'}).waitFor()
 })
 await check('K68',async()=>{
  const r=await open('report','/admin/sok')
  assert.equal(await link(r,'sok').count(),0)
  await r.getByText('Du har inga sökbara register i detta urval.').waitFor()
  await r.getByRole('link',{name:'Filtrera rapporter'}).waitFor()
  const p=await open('owner','/admin/sok?q=Navsyntetisk')
  await link(p,'sok').waitFor()
  assert.equal(await p.locator('#search-query').inputValue(),'Navsyntetisk')
  await p.locator('section').getByText(/Navsyntetiskx/).first().waitFor()
 })
 await check('K69',async()=>{
  for(const role of ['report','sales']){
   const p=await open(role,'/admin/installningar')
   assert.equal(await link(p,'installningar').count(),0)
   await p.getByText('Din roll har inga administrativa inställningar.').waitFor()
   await link(p,role==='report'?'rapporter':'visningar').waitFor()
  }
  const p=await open('owner','/admin/installningar')
  await link(p,'installningar').waitFor()
  await p.locator('a[href="/admin/integrationer"] h2').waitFor()
 })
 for(const [id,who] of [['K92','owner'],['K128','limited']]) await check(id,async()=>{
  const p=await open(who,contacts)
  const c=p.locator(crumb)
  assert.equal(await c.locator('[aria-current=page]').innerText(),'Kontaktimport')
  assert.equal(await c.locator('a[href="'+people+'/import"]').count(),who==='owner'?1:0)
  await c.locator('a[href="'+people+'"]').click()
  await p.waitForURL(u=>u.pathname===people)
  await p.locator('#q').waitFor()
 })
 await check('K19',async()=>{
  const p=await open('owner',list)
  assert.equal(await rows(p).count(),10)
  for(const row of await rows(p).all()){
   assert.equal(await row.locator('td[data-label]').count(),4)
   assert.match(await row.locator('td').first().innerText(),/Navsyntetiskx{36} Långnamny{32}\d+[\s\S]*@example.invalid/)
  }
 })
 await check('K63',async()=>{
  const p=await open('owner',list+'&sida=2')
  assert.equal(await rows(p).count(),3)
  const row=rows(p).nth(1), id=await row.getAttribute('id')
  await row.locator('td').first().locator('a').click()
  await p.getByRole('link',{name:'Till hyresgäster och personer',exact:true}).click()
  await p.waitForURL(u=>u.pathname===people&&u.searchParams.get('q')==='Navsyntetisk'&&u.searchParams.get('sida')==='2'&&u.searchParams.get('sidstorlek')==='10'&&u.hash==='#'+id)
  await p.locator('#'+id).waitFor()
  assert.equal(await rows(p).count(),3)
 })
 await check('K64',async()=>{
  const p=await open('owner',list)
  assert.equal(await rows(p).count(),10)
  for(const width of [320,375,768,1024,1440]){
   await size(p,width)
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll('tr[id^="person-"] td')].every(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth+1)),String(width))
  }
 })
 await check('K77',async()=>{
  for(const path of ['/admin/integrationer?jobbstatus=failed#synklogg','/admin/integrationer#granskning','/admin/webhooks?leveransstatus=failed#leveranser']){
   const p=await tab('owner')
   for(const width of [1440,375]){
    await size(p,width)
    await p.goto(new URL('/admin',app).href,{waitUntil:'networkidle'})
    const target=p.locator('a[href="'+path+'"]').first()
    await target.click()
    await p.waitForURL(u=>u.pathname+u.search+u.hash===path)
    await p.waitForFunction(id=>{
     const h=document.getElementById(id)
     if(!h)return false
     const b=h.getBoundingClientRect()
     return b.top>=0&&b.bottom<=innerHeight&&h.contains(document.elementFromPoint(b.left+b.width/2,b.top+1))
    },path.split('#')[1])
   }
  }
 })
}
