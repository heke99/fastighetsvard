import assert from 'node:assert/strict'
export async function verify({tab,check,app,org='qafinal-f0d29a'}){
 const preview=async rows=>{
  const p=await tab('importer')
  await p.goto(app+'/admin/hyresgaster/import',{waitUntil:'networkidle'})
  const values=rows.map((r,i)=>({firstName:'CSV',lastName:'Test',unitNumber:'QACSV',contractStartDate:'2027-01-01',rent:'6000',propertyId:org+'-csv1',email:org+'-csv'+i+'@example.invalid',...r}))
  const header=[...new Set(values.flatMap(r=>Object.keys(r)))]
  const raw=[header,...values.map(r=>header.map(k=>r[k]??''))].map(r=>r.join(';')).join('\n')
  await p.locator('#csv:not(:disabled)').fill(raw)
  await p.getByRole('button',{name:'2. Förhandsgranska',exact:true}).click()
  await p.getByText('Förhandsgranskning klar: '+rows.length+' rader.',{exact:true}).waitFor()
  const msg=await p.locator('td[data-label="Meddelande"]').allTextContents()
  const status=await p.locator('td[data-label="Status"]').allTextContents()
  assert.equal(msg.length,rows.length)
  assert.equal(status.length,rows.length)
  if(!status.includes('OK')){
    await p.getByText(/Inga körbara rader/).waitFor()
    assert.equal(await p.getByRole('button',{name:/3\. Kör import/}).count(),0)
  }
  return {p,msg,status}
 }
 await check('K02',async()=>{
   const {msg,status}=await preview([{unitNumber:''},{unitNumber:'missing'}])
   assert.deepEqual(status,['Fel','Fel'])
   assert.match(msg[0],/Ange objektsnummer eller använd kontaktimport/)
   assert.match(msg[1],/Objektet finns inte/)
 })
 await check('K03-preview',async()=>{
   const {msg,status}=await preview([{propertyId:''},{},{propertyId:org+'-csv2'}])
   assert.deepEqual(status,['Fel','OK','OK'])
   assert.match(msg[0],/propertyId/)
   for(const i of [1,2])assert.ok(msg[i].includes("Fastighets-ID "+org+"-csv"+i+"."))
 })
 await check('K21-preview',async()=>{
   const {msg,status}=await preview([{email:org+'-common@example.invalid'}])
   assert.deepEqual(status,['Fel'])
   assert.match(msg[0],/manuell granskning/)
 })
 await check('K04-K41-preview',async()=>{
   const good={contractNumber:'QACSV-1',contractEndDate:'2027-12-31',deposit:'5500',noticePeriodMonths:'2'}
   const bad={...good,contractNumber:'QACSV-2',propertyId:org+'-csv2'}
   const {msg,status}=await preview([
    {...good,partyRole:'TENANT'}, {...good,lastName:'Other',partyRole:'CO_TENANT'},
    {...bad,partyRole:'TENANT'}, {...bad,lastName:'Other',partyRole:'CO_TENANT',deposit:'5000'},
    {contractEndDate:'2026-12-31'}, {deposit:'-1'}, {noticePeriodMonths:'37'}
   ])
   assert.deepEqual(status,['OK','OK','Fel','Fel','Fel','Fel','Fel'])
   for(const line of msg.slice(0,2))assert.match(line,/Uppsägning 2 mån \(fil\).*deposition 5500.*slutdag 2027-12-31/)
   assert.match(msg[2],/Rätta hela avtalsgruppen/)
   assert.match(msg[4],/Slutdatum måste/)
   assert.match(msg[5],/Ogiltig deposition/)
   assert.match(msg[6],/Ange 0–36/)
 })
 await check('K22-K44-preview',async()=>{
   const rows=Array.from({length:52},(_,i)=>({lastName:'Test'+i,unitNumber:'missing'+i}))
   rows[0].email=rows[50].email=org+'-dup@example.invalid'
   for(const i of [1,51])Object.assign(rows[i],{externalSystem:'qa',externalCustomerId:'dup'})
   const {msg,status}=await preview(rows)
   assert.ok(status.every(s=>s==='Fel'))
   for(const i of [0,50])assert.match(msg[i],/Delad e-post kräver granskning. Datarader 1, 51\./)
   for(const i of [1,51])assert.match(msg[i],/Samma externa kund-ID kräver granskning. Datarader 2, 52\./)
   assert.match(msg[49],/Objektet finns inte/)
 })
 await check('K61-roundtrip',async()=>{
   const {p}=await preview([{unitNumber:'',phone:'+4670'},{unitNumber:'',phone:"'+4670"}])
   const mapped=p.locator('form:has(#csv) input[name="csv"]')
   const before=await mapped.inputValue()
   const [file]=await Promise.all([p.waitForEvent('download'),p.getByRole('button',{name:'Ladda ner felaktiga rader',exact:true}).click()])
   const chunks=[]
   for await(const chunk of await file.createReadStream())chunks.push(chunk)
   await file.delete()
   const csv=Buffer.concat(chunks).toString('utf8')
   assert.match(csv,/FaddeBoEscapedV1/)
   assert.match(csv,/;v1:7/)
   const upload=async content=>p.locator('#csv-file').setInputFiles({name:'correction.csv',mimeType:'text/csv',buffer:Buffer.from(content)})
   await upload(csv)
   await p.getByText(/Innehållet har ändrats/).waitFor()
   await p.waitForFunction(()=>document.querySelector('#csv').value.includes('FaddeBoEscapedV1'))
   assert.equal(await mapped.inputValue(),before)
   await upload(csv.replace('FaddeBoEscapedV1','missing'))
   await p.getByText(/Rättningsfilen är ofullständig/).waitFor()
   assert.ok(await p.getByRole('button',{name:'2. Förhandsgranska',exact:true}).isDisabled())
 })
}
