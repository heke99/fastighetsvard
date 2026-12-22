import assert from 'node:assert/strict'
export async function verify({tab,check,app,org}){
 const path='/admin/visningar?period=all&annons='+org+'-cmp&sidstorlek=10'
 await check('K66-handoff',async()=>{
  const p=await tab('sales')
  await p.goto(app+path,{waitUntil:'networkidle'})
  await p.getByText('Lämna över till en uthyrare',{exact:true}).waitFor()
  await p.getByRole('link',{name:'Visa deltagare'}).click()
  await p.getByRole('heading',{name:'Deltagare',exact:true}).waitFor()
  await p.getByText('Lämna över till en uthyrare',{exact:true}).waitFor()
  assert.equal(await p.getByRole('button',{name:/Skicka erbjudande/}).count(),0)
 })
 await check('K118',async()=>{
  const p=await tab('owner')
  await p.goto(app+path,{waitUntil:'networkidle'})
  await p.getByRole('link',{name:'Visa deltagare'}).click()
  await p.locator('select[name=status]').selectOption('BOOKED')
  await p.getByRole('button',{name:'Visa deltagare',exact:true}).click()
  await p.waitForURL(u=>u.searchParams.get('status')==='BOOKED')
  await p.getByRole('link',{name:'Sida 2',exact:true}).click()
  const links=p.getByRole('link',{name:'Öppna ansökan',exact:true})
  await p.waitForURL(u=>u.searchParams.get('deltagarsida')==='2')
  await p.waitForFunction(()=>document.querySelectorAll('a[href^="/admin/ansokningar/"]').length===2)
  const before=Object.fromEntries(new URL(p.url()).searchParams)
  const href=await links.first().getAttribute('href')
  await links.first().click()
  await p.getByRole('link',{name:'Till visningens deltagare'}).click()
  await links.first().waitFor()
  assert.deepEqual(Object.fromEntries(new URL(p.url()).searchParams),before)
  assert.equal(await links.first().getAttribute('href'),href)
 })
 await check('K70',async()=>{
  const p=await tab('applicant')
  await p.goto(app+'/mina-sidor',{waitUntil:'networkidle'})
  const card=p.locator('a[href="/mina-sidor/ansokningar"]').filter({hasText:'Pågående ansökningar'})
  await card.getByText('11 st',{exact:true}).waitFor()
  await card.click()
  for(const [status,n] of [['alla',16],['aktiva',11],['avslutade',5]]){
    await p.goto(app+'/mina-sidor/ansokningar?status='+status,{waitUntil:'networkidle'})
    const rows=await p.locator('li[id^=ansokan-] h2 a').allTextContents()
    assert.equal(rows.length,n)
    const closed=rows.filter(s=>/^QA70 (NOT_QUALIFIED|DECLINED|CONTRACT_SIGNED|CLOSED|WITHDRAWN)$/.test(s))
    assert.equal(closed.length,status==='aktiva'?0:5)
  }
 })
}
