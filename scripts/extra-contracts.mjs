import assert from 'node:assert/strict'
const o='qa-ret-8b962e', k=o+'-csv-'
const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Stockholm'})
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const statuses=p=>p.locator('td[data-label="Status"]').allTextContents()
const messages=p=>p.locator('td[data-label="Meddelande"]').allTextContents()
function helpers({tab,app,org}){
 assert.equal(org,o)
 const base=app+'/admin/hyresgaster/import'
 const preview=async rows=>{
  const p=await tab('owner')
  await p.goto(base,{waitUntil:'networkidle'})
  const values=rows.map(({u,...r})=>({firstName:'QA',lastName:'CSV'+u,unitNumber:'QACSV'+u,propertyId:o,contractStartDate:'2031-01-01',contractEndDate:'2031-03-31',rent:'5000',...r}))
  const header=[...new Set(values.flatMap(x=>Object.keys(x)))]
  const raw=[header,...values.map(x=>header.map(h=>x[h]??''))].map(x=>x.join(';')).join('\n')
  await p.locator('#csv:not(:disabled)').fill(raw)
  await button(p,'2. Förhandsgranska').click()
  await p.getByText('Förhandsgranskning klar: '+rows.length+' rader.',{exact:true}).waitFor({timeout:40000})
  const status=await statuses(p),msg=await messages(p)
  assert.equal(status.length,rows.length)
  return {p,status,msg,raw}
 }
 const run=async(p,count,skip,errors)=>{
  await button(p,'3. Kör import').click()
  const receipt=p.locator('[aria-label="Importens förlopp"]')
  const done=receipt.getByText(/^Import klar:/)
  await done.or(p.getByRole('alert').filter({hasText:/Avtalsgrupper är inte aktiverade/})).first().waitFor({timeout:50000})
  if(!await done.count())throw Error('Avtalsgrupper är inte aktiverade')
  assert.equal(await done.textContent(),'Import klar: '+count+' skapade, '+skip+' överhoppade, '+errors+' fel.')
  return receipt
 }
 return {preview,run}
}
export async function verify(ctx){
 const {preview,run}=helpers(ctx),{check,tab,app}=ctx
 const manual='HK-'+today.slice(0,4)+'-000001'
 await check('K03-K41-K42-K46',async()=>{
  const {p,status,msg}=await preview([{u:'AB',contractNumber:manual,deposit:'0',noticePeriodMonths:'0'},{u:'AB',lastName:'CSVsecond',propertyId:k+'second'},{u:'AB',propertyId:''}])
  assert.deepEqual(status,['OK','OK','Fel'])
  assert.match(msg[2],/propertyId/)
  assert.match(msg[0],/Uppsägning 0 mån .*deposition 0.*slutdag 2031-03-31/)
  assert.match(msg[1],/Uppsägning 1 mån .*deposition 4000/)
  assert.ok(msg[0].includes('Fastighets-ID '+o+'.')&&msg[1].includes('Fastighets-ID '+k+'second.'))
  await run(p,2,0,1)
  const repeat=await preview([{u:'C',contractNumber:manual}])
  assert.deepEqual(repeat.status,['Fel'])
  assert.match(repeat.msg[0],/Avtalsnumret finns redan/)
 })
 const shared={lastName:'CSVshared',email:k+'shared@example.invalid',externalSystem:'qa',externalCustomerId:k+'shared'}
 const file=[{u:'C',...shared,contractNumber:k+'c'},{u:'D',contractNumber:k+'d'}]
 await check('K23',async()=>{
  const a=await preview(file)
  assert.deepEqual(a.status,['OK','OK'])
  assert.match(a.msg[0],/ny person skapas/)
  const b=await preview([{u:'E',...shared,contractNumber:k+'e'}])
  assert.deepEqual(b.status,['OK'])
  await run(b.p,1,0,0)
  const receipt=await run(a.p,1,0,1)
  assert.deepEqual(await statuses(receipt),['Fel','OK'])
  assert.match((await messages(receipt))[0],/ändrats.*Granska raden igen/)
 })
 await check('K123-K43',async()=>{
  const {p,status,msg,raw}=await preview(file)
  assert.deepEqual(status,['OK','Hoppas över'])
  assert.match(msg[0],/befintlig person matchad/)
  const receipt=await run(p,1,0,1)
  await p.getByText(/Filen har redan behandlats/).waitFor()
  assert.equal(await p.getByText(/Förhandsgranskning klar:/).count(),0)
  assert.deepEqual(await statuses(receipt),['Fel','OK'])
  console.log('QA K123 reused only saved result')
  await p.getByRole('link',{name:'Granska felrader igen',exact:true}).click()
  await p.locator('#csv:not(:disabled)').fill(raw)
  await button(p,'Kontrollera originalfil och mappning').click()
  await p.getByText(/Underlaget stämmer med den sparade importen/).waitFor()
  const sel=p.locator('#reconsider-import-row')
  assert.deepEqual(await sel.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value)),['','1'])
  await sel.selectOption('1')
  await p.getByText(/Ny förhandsgranskning .*befintlig person matchad/).waitFor()
  await button(p,'Ompröva vald rad').click()
  await p.getByText('Datarad 1. Avtal skapat.',{exact:true}).waitFor()
  assert.equal(await sel.count(),0)
  await p.reload({waitUntil:'networkidle'})
  await p.getByText('Import klar: 2 skapade, 0 överhoppade, 0 fel.',{exact:true}).first().waitFor()
 })
 await check('K44-K120',async()=>{
  const rows=Array.from({length:51},(_,i)=>({u:'MISSING'+i}))
  rows[0]={u:'H',externalSystem:'qa',externalCustomerId:k+'dup'}
  rows[50]={...rows[0],u:'I'}
  rows[1]={u:'J',lastName:'CSVprotected',personalNumber:'000000000003'}
  rows[2]={u:'K',lastName:'CSVanon',personalNumber:'000000000004'}
  rows[3]={u:'F',contractNumber:k+'f'}
  const {p,status,msg}=await preview(rows)
  assert.ok(status.every((s,i)=>s===(i===3?'OK':'Fel')))
  for(const i of [0,50])assert.match(msg[i],/Samma externa kund-ID kräver granskning. Datarader 1, 51/)
  for(const i of [1,2])assert.match(msg[i],/manuell granskning/)
  const result=await run(p,1,0,50)
  assert.deepEqual(await statuses(result),status)
  const actual=await messages(result)
  for(const i of [0,1,2,50])assert.equal(actual[i],msg[i])
 })
 await check('K04-K27',async()=>{
  const rows=Array.from({length:49},(_,i)=>({u:'VOID'+i}))
  const group={u:'G',contractNumber:k+'group',contractStartDate:today,contractEndDate:today,deposit:'0',noticePeriodMonths:'0'}
  rows.push({...group,lastName:'CSVmain',personalNumber:'000000000001',partyRole:'TENANT',email:k+'main@example.invalid'},
    {...group,lastName:'CSVco',personalNumber:'000000000002',partyRole:'CO_TENANT'})
  const {p,status}=await preview(rows)
  assert.ok(status.every((s,i)=>s===(i>=49?'OK':'Fel')))
  const receipt=await run(p,2,0,49)
  assert.deepEqual(await statuses(receipt),status)
  const actual=await messages(receipt)
  assert.match(actual[49],/E-post behöver bekräftas/)
  assert.match(actual[50],/Medhyresgäst registrerad/)
  const link=receipt.getByRole('link',{name:'Kontrollera kontaktadress',exact:true})
  assert.equal(await link.getAttribute('href'),'/admin/hyresgaster/'+k+'main#konto')
  await link.click()
  await button(p,'Spara bekräftad kontaktadress').waitFor()
  assert.equal(await p.getByLabel('Saknad e-postadress').inputValue(),'')
 })
 await check('K55',async()=>{
  const p=await tab('owner')
  await p.goto(app+'/admin/hyresgaster/'+k+'co#konto',{waitUntil:'networkidle'})
  const form=p.locator('form:has(input[name="confirmed"])').filter({has:button(p,'Spara bekräftad kontaktadress')})
  assert.equal(await form.locator('input[name="personId"]').inputValue(),k+'co')
  const email=k+'co@example.invalid'
  await form.locator('input[name=email]').fill(email)
  await form.locator('input[name=confirmed]').check()
  await button(form,'Spara bekräftad kontaktadress').click()
  await p.getByText('Adressen är sparad. Ingen inbjudan har skickats.',{exact:true}).or(p.getByText(email,{exact:true})).first().waitFor()
  await p.reload({waitUntil:'networkidle'})
  await p.getByText(email,{exact:true}).first().waitFor()
  assert.equal(await form.count(),0)
 })
}
export async function verifyTermination(ctx){
 const {preview,run}=helpers(ctx)
 await ctx.check('K45',async()=>{
  const {p,status,msg}=await preview([{u:'AB',contractStartDate:'2031-02-01',contractNumber:k+'last'},{u:'AB',contractStartDate:'2031-02-02',lastName:'CSVnext',contractNumber:k+'next'}])
  assert.deepEqual(status,['Hoppas över','OK'])
  assert.match(msg[0],/aktivt eller bindande avtal/)
  await run(p,1,1,0)
 })
}
