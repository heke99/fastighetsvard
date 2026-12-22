import assert from 'node:assert/strict'
export async function verify({tab,check,app}) {
 const run=(id,role,path,fn)=>check(id,async()=>{
  const p=await tab(role)
  try {
   const r=await p.goto(app+path,{waitUntil:'networkidle'})
   assert.equal(r.status(),200)
   assert.equal(new URL(p.url()).pathname,path.split('?')[0])
   await fn(p)
  } finally {await p.close()}
 })
 const base='/mina-sidor/fakturor'
 const selection={status:'all',ar:'2026',manad:'10'}
 const path=base+'?'+new URLSearchParams(selection)
 const row=(p,id)=>p.locator('tr').filter({hasText:id})
 const open=async(p,id)=>{
  await row(p,id).getByRole('link',{name:'Visa faktura'}).click()
  await p.locator('h1').filter({hasText:id}).waitFor()
 }
 await run('K79','tenant',path,async p=>{
  await row(p,'QA79-CREDIT').getByText('Kreditfaktura',{exact:true}).waitFor()
  await p.getByText(/Obetalt bland fakturorna som visas \(1\): 900,00\s+SEK/).waitFor()
  await open(p,'QA79-CREDIT')
  await p.getByText('Ska inte betalas.',{exact:true}).waitFor()
  assert.equal(await p.getByText('Att betala',{exact:true}).count(),0)
 })
 await run('K80','tenant',path,async p=>{
  await row(p,'QA80-DEBIT').getByText('Att betala',{exact:true}).waitFor()
  await open(p,'QA80-DEBIT')
  await p.locator('.badge').filter({hasText:/^Att betala$/}).waitFor()
  assert.equal(await p.getByText('Ska inte betalas.',{exact:true}).count(),0)
 })
 await run('K86','tenant',path,async p=>{
  const verifyQuery=()=>assert.deepEqual(Object.fromEntries(new URL(p.url()).searchParams),selection)
  await open(p,'QA80-DEBIT')
  verifyQuery()
  await p.getByRole('link',{name:'QA79-CREDIT',exact:true}).click()
  await p.locator('h1').filter({hasText:'QA79-CREDIT'}).waitFor()
  verifyQuery()
  await p.getByRole('link',{name:'ursprungsfakturan'}).click()
  await p.locator('h1').filter({hasText:'QA80-DEBIT'}).waitFor()
  verifyQuery()
  await p.locator('a[href^="/mina-sidor/fakturor?"]').filter({hasText:'Mina fakturor'}).click()
  await row(p,'QA79-CREDIT').waitFor()
  await row(p,'QA80-DEBIT').waitFor()
  verifyQuery()
  assert.equal(await p.locator('#invoice-month').inputValue(),'10')
  assert.equal(await p.locator('#invoice-year').inputValue(),'2026')
 })
 await run('K88','tenant','/mina-sidor/meddelanden?typ=notiser&olasta=1&q=QA88&sida=4',async p=>{
  const query=()=>Object.fromEntries(new URL(p.url()).searchParams)
  const unread='Inga olästa meddelanden i det här urvalet.',empty='Inga meddelanden på den här sidan.'
  await p.getByText(unread,{exact:true}).waitFor()
  assert.deepEqual(query(),{typ:'notiser',olasta:'1',q:'QA88',sida:'1'})
  assert.equal(await p.getByText(empty,{exact:true}).count(),0)
  await p.getByRole('link',{name:'Visa även lästa'}).click()
  await p.getByText(empty,{exact:true}).waitFor()
  assert.equal(await p.getByText(unread,{exact:true}).count(),0)
  assert.deepEqual(query(),{typ:'notiser',q:'QA88'})
 })
 await run('K72','owner','/admin',async p=>{
  const link=p.locator('#admin-navigation a[href="/admin/arbetsorder?status=new"]')
  assert.match(await link.textContent(),/Nya:\s*3$/)
  await link.click()
  await p.getByText('3 arbetsorder i urvalet.',{exact:true}).waitFor()
  for(const name of ['CREATED','OFFERED','ACCEPTED'])await p.getByRole('heading',{name:'QA72 '+name,exact:true}).waitFor()
  assert.equal(await p.locator('h2').filter({hasText:/QA72 REJECTED|Tak QA24/}).count(),0)
 })
 const f={fran:'2026-10-01',till:'2026-10-31',jamfor:'ingen',matt:'invoices',period:'current',valuta:'SEK'}
 await run('K82-link','owner','/admin/rapporter?'+new URLSearchParams(f),async p=>{
  for(const ref of ['QA80-DEBIT','QA79-CREDIT']) await p.locator('h3').filter({hasText:ref}).waitFor()
  const url=new URL(await p.locator('a[download][href^="/admin/rapporter/export?"]').getAttribute('href'),app)
  assert.ok(url.searchParams.get('urval'))
  url.searchParams.delete('urval')
  assert.deepEqual(Object.fromEntries(url.searchParams),f)
 })
}
