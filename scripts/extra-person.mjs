import assert from 'node:assert/strict'
export async function verify({tab,check,app}) {
 const lookup='Qaperson Namne', q=encodeURIComponent(lookup)
 const visit=async(role,path)=>{
   const p=await tab(role)
   assert.equal((await p.goto(app+path,{waitUntil:'networkidle'})).status(),200)
   assert.equal(new URL(p.url()).pathname,path.split('?')[0])
   return p
 }
 const list=()=>visit('limited','/admin/hyresgaster?sidstorlek=50&q='+q)
 const match=()=>visit('owner','/admin/integrationer?sidstorlek=50&person='+q)
 const options=p=>p.locator('select[name=personId] option:not([value=""])').evaluateAll(rows=>rows.map(r=>r.value))
 const ids=p=>p.locator('tr[id^=person-]').evaluateAll(rows=>rows.map(r=>r.id.slice(7)))
 const checkIds=(rows,start,count)=>{
   assert.equal(rows.length,count)
   assert.ok(rows.every((id,i)=>id.endsWith('-qapeople-'+String(i+start).padStart(3,'0'))))
 }
 await check('K62',async()=>{
   const p=await list()
   const first=await ids(p)
   checkIds(first,1,50)
   await p.getByRole('navigation',{name:'Sidindelning'}).getByRole('link',{name:'Nästa',exact:true}).click()
   await p.getByText('Visar 51–51 av 51 · Sida 2 av 2').waitFor()
   const second=await ids(p)
   checkIds(second,51,1)
   const target=second[0]
   await p.locator('#q').fill(target)
   await p.locator('form:has(#q) button[type=submit]').click()
   await p.getByText('Visar 1–1 av 1 · Sida 1 av 1').waitFor()
   assert.deepEqual(await ids(p),second)
   const g=await visit('limited','/admin/sok?typ=persons&q='+encodeURIComponent(target))
   const result=g.locator('section[aria-labelledby=search-persons] li a')
   assert.equal(await result.count(),1)
   assert.equal(await result.getAttribute('href'),'/admin/hyresgaster/'+target)
   assert.ok((await result.innerText()).includes(lookup))
   const m=await match()
   assert.deepEqual(await options(m),first)
   await m.locator('#person-search').fill(target)
   await m.locator('form:has(#person-search) button[type=submit]').click()
   await m.getByText(/1 av 1 personer visas/).waitFor()
   assert.deepEqual(await options(m),second)
 })
 await check('K90-K91-selection',async()=>{
   const p=await match()
   const first=await options(p)
   checkIds(first,1,50)
   const select=p.locator('select[name=personId]')
   const box=p.locator('input[name=confirmedPersonId]')
   const choose=async(id)=>{
     await select.selectOption(id)
     assert.equal(await box.inputValue(),id)
     assert.ok(!await box.isChecked())
     assert.ok((await box.locator('..').innerText()).includes(lookup+' · Kund-ID '+id))
     await box.check()
     assert.ok(await box.isChecked())
   }
   await choose(first[0])
   await choose(first[1])
   await p.locator('section[aria-label="Personer för matchning"]').getByRole('link',{name:'Nästa',exact:true}).click()
   if(await p.getByRole('dialog',{name:'Du har osparade ändringar'}).isVisible()){
    console.log('QA unsaved selection protected')
    await p.getByRole('button',{name:'Lämna utan att spara'}).click()
   }
   await p.getByText(/1 av 51 personer visas/).waitFor()
   const second=await options(p)
   checkIds(second,51,1)
   assert.equal(await select.inputValue(),'')
   assert.ok(await box.isDisabled())
   await choose(second[0])
   assert.equal(new URL(p.url()).searchParams.get('persons'),'2')
 })
 await check('K49-history',async()=>{
   const p=await list()
   const expected=['Tidigare accepterad länk','Länken återkallad','Länken har gått ut']
   for(const [i,label] of expected.entries()){
     const row=p.locator('tr[id^=person-]').nth(i)
     await row.getByText(label,{exact:true}).waitFor()
     assert.ok(!(await row.innerText()).includes('Aktiv länk'))
     const href=await row.getByRole('link',{name:'Öppna personkort'}).getAttribute('href')
     assert.ok(href.startsWith('/admin/hyresgaster/')&&href.includes('-qapeople-00'+(i+1)+'?'))
     await p.goto(app+href,{waitUntil:'networkidle'})
     assert.ok((await p.locator('#konto').innerText()).includes(label))
     await p.goBack({waitUntil:'networkidle'})
   }
 })
 await check('K50',async()=>{
   const p=await visit('limited','/admin/hyresgaster?q=QA%20tenant')
   const row=p.locator('tr[id$="-p-tenant"]')
   const labels=['Aktivt konto · e-post verifierad','Giltig kontaktadress saknas för portalmejl.']
   for(const label of labels)await row.getByText(label,{exact:true}).waitFor()
   await row.getByRole('link',{name:'Öppna personkort'}).click()
   for(const label of labels)await p.locator('#konto').getByText(label,{exact:true}).waitFor()
 })
}
