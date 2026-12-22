import assert from 'node:assert/strict'
export async function verify({tab,check,app,org}){
 const go=async(role,path)=>{
  const p=await tab(role)
  assert.equal((await p.goto(app+path,{waitUntil:'networkidle'})).status(),200)
  assert.equal(new URL(p.url()).pathname,path.split('?')[0])
  return p
 }
 await check('K71',async()=>{
  const path='/admin/intresseanmalningar'
  const a=await go('owner',path),b=await go('owner',path)
  const note=p=>p.getByLabel('Intern anteckning')
  const save=p=>p.getByRole('button',{name:'Spara',exact:true})
  await note(b).fill('QA71 draft')
  await note(a).fill('QA71 new')
  await save(a).click()
  await a.getByText('Ändringen sparades.',{exact:true}).waitFor()
  await save(b).click()
  await b.getByRole('alert').getByText('QA71 new',{exact:true}).waitFor()
  assert.equal(await note(b).inputValue(),'QA71 draft')
  assert.ok(await save(b).isDisabled())
  await b.getByText('Fortsätt redigera mitt utkast mot den nya versionen').click()
  await save(b).click()
  await b.getByText('Ändringen sparades.',{exact:true}).waitFor()
  await a.reload({waitUntil:'networkidle'})
  assert.equal(await note(a).inputValue(),'QA71 draft')
 })
 await check('K109-history',async()=>{
  const p=await go('applicant','/mina-sidor/ansokningar')
  await p.getByText('QA70 UNDER_REVIEW',{exact:true}).click()
  await p.getByText(/Fråga .*QA109 question/).waitFor()
  await p.getByText(/Besvarad .*QA109 answer/).waitFor()
  assert.equal(await p.getByText('Begäran om komplettering',{exact:true}).count(),0)
 })
 await check('K111',async()=>{
  const p=await go('applicant','/mina-sidor/ansokningar')
  for(const st of ['CLOSED','ACCEPTED','DECLINED']){
   const item=p.locator('#ansokan-'+org+'-state-'+st)
   await item.locator('summary').filter({hasText:'Erbjudandehistorik'}).click()
   const msg=await item.locator('details li').innerText()
   assert.match(msg,st==='CLOSED'?/Utgånget.*Avslutat:/:/(Accepterat|Avböjt).*Svarat:/)
   assert.doesNotMatch(msg,st==='CLOSED'?/Svarat:/:/Avslutat:/)
  }
 })
 await check('K29-history-K47',async()=>{
  const p=await go('importer','/admin/hyresgaster/import?status=FAILED&sidstorlek=10')
  const link=p.getByRole('link',{name:'Visa resultat',exact:true})
  assert.equal(await link.count(),10)
  await link.first().click()
  await p.getByText(/Det sparade importjobbet kunde inte hämtas/).waitFor()
  assert.equal(await p.locator('[aria-label="Importens förlopp"]').count(),0)
  await p.goto(app+'/admin/hyresgaster/import?status=FAILED&sidstorlek=10',{waitUntil:'networkidle'})
  await link.nth(1).click()
  await p.getByText(/Avbruten av förvaltaren. 0 skapade, 2 obehandlade/).waitFor()
  await p.goto(app+'/admin/hyresgaster/import?status=FAILED&sidstorlek=10',{waitUntil:'networkidle'})
  await p.getByRole('link',{name:'Sida 2',exact:true}).click()
  await p.getByText('Källunderlaget har gått ut',{exact:true}).waitFor()
  assert.equal(await link.count(),1)
  const href=await link.getAttribute('href')
  await link.click()
  const status=p.locator('[aria-label="Importens förlopp"] [role=status]')
  await status.getByText(/Källunderlaget har gått ut/).or(p.getByText(/Källunderlaget har gått ut. 0 skapade/)).first().waitFor()
  assert.match(await status.innerText(),/11 obehandlade.*raderats/)
  assert.equal(new URL(p.url()).searchParams.get('jobb'),new URL(href,app).searchParams.get('jobb'))
  await p.reload({waitUntil:'networkidle'})
  assert.match(await status.innerText(),/11 obehandlade/)
 })
}
