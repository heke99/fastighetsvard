import {verify as nav} from './p24nav.mjs'
import {verify as csv} from './p24csv.mjs'
import {verify as ops} from './p24ops.mjs'
import {createClient} from '@supabase/supabase-js'
import {createServerClient} from '@supabase/ssr'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import binary from '@sparticuz/chromium'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const env=process.env,app='https://www.faddebo.se',org='qafinal-f0d29a'
if(env.VERCEL_ENV!=='production'||env.VERCEL_GIT_COMMIT_REF!=='qa/final-verification')process.exit(0)
if(env.NEXT_PUBLIC_SUPABASE_URL!=='https://dmigdfbvudzexvdnbvrj.supabase.co'||env.FADDEBO_CONTACT_IMPORT_ENABLED!=='true'||env.MAINTENANCE_FOLLOW_UP_ENABLED!=='true')throw Error('QA scope')
const admin=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
const accounts={}
let browser,step='browser'
const fail=(key,e)=>{
 console.log('QA FAIL '+key+' '+e.name+' '+e.stack?.match(/(?:p24\w+|qa-live)\.mjs:\d+/g)?.slice(0,3).join(' ')+' '+(e.message?.match(/^(?:fixture |DB )\w+$/)?.[0]||''))
 process.exitCode=1
}
const profile=async a=>{
 const {error,data}=await admin.from('User').select('id,organizationId,isActive').eq('authUserId',a.id)
 if(error)throw Error('DB '+error.code)
 return data[0]
}
try{
 browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args.filter(a=>a!=='--single-process')})
 const warm=await browser.newPage()
 assert.equal((await warm.goto(app+'/logga-in')).status(),200)
 await warm.close()
 step='create'
 for(const name of ['importer','staff','owner','limited','report','sales','scoped','tenant','worker','applicant']){
  const email=org+'-'+name+'@example.invalid',password='Aa9!'+randomUUID()
  const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{claim_mode:'invitation',first_name:'Synthetic',last_name:'QA'}})
  if(error)throw Error('fixture '+error.code)
  accounts[name]={email,password,id:data.user.id}
  assert.ok(!await profile(accounts[name]))
 }
 console.log('QA accounts ready')
 step='profiles'
 for(let i=0;i<120&&!await profile(accounts.importer);i++)await delay(4000)
 for(const [name,a] of Object.entries(accounts)){
  const u=await profile(a)
  assert.ok(u?.organizationId===org&&u.id===org+'-u-'+name&&u.isActive)
 }
 step='signin'
 for(const a of Object.values(accounts)){
  const cookies=new Map()
  const client=createServerClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{cookies:{getAll:()=>[...cookies].map(([name,value])=>({name,value})),setAll:values=>values.forEach(({name,value})=>cookies.set(name,value))}})
  const {data,error}=await client.auth.signInWithPassword({email:a.email,password:a.password})
  assert.ok(!error&&data.user?.id===a.id&&cookies.size)
  a.cookies=cookies
  a.client=client
 }
 console.log('QA authenticated 10')
 const tab=async name=>{
  const c=await browser.newContext({serviceWorkers:'block'})
  await c.addCookies([...accounts[name].cookies].map(([name,value])=>({name,value:encodeURIComponent(value),url:app})))
  await c.route('**/*',r=>[app,env.NEXT_PUBLIC_SUPABASE_URL].includes(new URL(r.request().url()).origin)?r.continue():r.abort())
  const p=await c.newPage()
  p.setDefaultTimeout(20000)
  p.setDefaultNavigationTimeout(25000)
  return p
 }
 const check=async(id,fn)=>{
  console.log('QA start '+id)
  try{await fn();console.log('QA PASS '+id)}
  catch(e){
   fail(id,e)
   for(const c of browser.contexts())for(const p of c.pages()){
    const path=new URL(p.url()).pathname
    if(/^\/(admin|entreprenor|mina-sidor)(\/[a-z-]+)*$/.test(path))console.log('QA path '+path+' error '+(await p.locator('[role=alert]').count()))
   }
  }
  finally{for(const c of browser.contexts())await c.close().catch(()=>{})}
 }

 const path='/admin/hyresgaster/import'
 const loadImport=async()=>{
  const p=await tab('importer')
  await p.goto(app+path,{waitUntil:'networkidle'})
  await p.locator('#csv:not(:disabled)').waitFor()
  return p
 }
 await check('K130',async()=>{
  const p=await loadImport()
  assert.equal(await p.locator('a[href="/admin/hyresgaster"]').count(),0)
  assert.equal(await p.locator('nav[aria-label="Sidans plats"] [aria-current=page]').innerText(),'Import')
  await p.locator('nav[aria-label="Brödsmulor"] a[href="/admin"]').click()
  await p.waitForURL(app+'/admin')
 })
 for(const big of [true,false])await check(big?'K129':'K132',async()=>{
  const p=await loadImport()
  const header=['firstName','lastName','unitNumber','contractStartDate','rent']
  const fields=big?['A','B'.repeat(749907),'C','2026-01-01','fel']:[' Åsa ','Öberg ','C','2026-01-01','fel',' +4670 ']
  if(!big)header.push('phone')
  const csv=[header,fields].map(r=>r.map(s=>'"'+s+'"').join(';')).join('\r\n')
  if(big)assert.equal(Buffer.byteLength(csv),750000)
  const upload=async buffer=>{
   await p.locator('#csv-file').setInputFiles({name:'qa.csv',buffer,mimeType:'text/csv'})
   await p.locator('#map-firstName').waitFor()
   await p.waitForFunction(()=>document.querySelector('form:has(#csv) input[name=csv]').value.length>0)
   assert.ok(await p.locator('form:has(#csv) input[name=csv]').inputValue()===csv)
  }
  await upload(Buffer.from(csv))
  await p.getByRole('button',{name:'2. Förhandsgranska',exact:true}).click()
  await p.getByText('Förhandsgranskning klar: 1 rader.',{exact:true}).waitFor()
  if(big)await p.getByText(/En stor datarad sparas med enbart importkolumner/).waitFor()
  const [d]=await Promise.all([p.waitForEvent('download'),p.getByRole('button',{name:'Ladda ner felaktiga rader',exact:true}).click()])
  const chunks=[]
  for await(const chunk of await d.createReadStream())chunks.push(chunk)
  const out=Buffer.concat(chunks)
  assert.ok(out.length<=750000)
  await p.reload({waitUntil:'networkidle'})
  await p.locator('#csv:not(:disabled)').waitFor()
  await upload(out)
  console.log('QA CSV exact round trip '+out.length)
 })
 await check('K131',async()=>{
  const p=await tab('staff')
  await p.setViewportSize({width:1440,height:210})
  let posts=0
  p.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/admin/felanmalan'))posts++})
  const url=app+'/admin/felanmalan?arende='+org
  await p.goto(url,{waitUntil:'networkidle'})
  const msg=p.locator('[data-maintenance-read="initial"]')
  await msg.waitFor()
  const measure=()=>msg.evaluate(e=>{
   const t=document.querySelector('#admin-header').getBoundingClientRect().bottom
   const r=e.getBoundingClientRect()
   return {top:r.top,h:r.height,t}
  })
  const rect=await measure()
  assert.ok(rect.h>10&&rect.h<=48&&rect.top>rect.t)
  await p.evaluate(y=>scrollTo(0,y),rect.top-rect.t+6)
  await p.waitForTimeout(650)
  const partly=await measure()
  assert.ok(partly.top<partly.t&&partly.top+partly.h/2>partly.t)
  assert.equal(posts,0)
  const ack=p.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/admin/felanmalan'))
  await p.evaluate(()=>scrollBy(0,-14))
  const res=await ack
  assert.ok(res.ok())
  assert.ok((await res.text()).includes('"status":"success"'))
  await p.waitForTimeout(450)
  assert.equal(posts,1)
  console.log('QA receipt partly covered 0 fully visible 1')
 })
 await check('K100-control',async()=>{
  const p=await tab('tenant')
  await p.goto(app+'/mina-sidor/felanmalan/'+org,{waitUntil:'networkidle'})
  await p.getByLabel(/Problemet kvarstår/).check()
  await p.getByRole('button',{name:'Begär återöppning',exact:true}).waitFor()
 })
 await check('K01-preview',async()=>{
  const p=await tab('limited')
  await p.goto(app+'/admin/hyresgaster/import/kontakter',{waitUntil:'networkidle'})
  const prefix='qa24-'+randomUUID()
  const csv=['Förnamn;Efternamn;E-post;Källsystem;Kundnummer',...Array.from({length:10},(_,i)=>['Östen','Test',prefix+'-'+i+'@example.invalid',prefix,String(i)].join(';'))].join('\n')
  await p.getByLabel('Kontaktuppgifter i CSV-format').fill(csv)
  await p.getByRole('button',{name:'Granska kontakter'}).click()
  await p.getByText('10 kontakter, 10 nya.',{exact:false}).waitFor()
  await p.getByRole('button',{name:'Bekräfta och spara kontakter'}).waitFor()
 })
 await check('K20-applicant',async()=>{
  const p=await tab('applicant')
  await p.goto(app+'/mina-sidor',{waitUntil:'networkidle'})
  const n=p.locator('#mina-sidor-navigation')
  await n.getByText('Avtal och handlingar').waitFor()
  assert.equal(await n.locator('a[href="/mina-sidor/boende"]').count(),0)
  await n.getByText('Mina ansökningar').click()
  await p.waitForURL(app+'/mina-sidor/ansokningar')
 })
 const visit=async(role,path)=>{
  const p=await tab(role)
  assert.equal((await p.goto(app+path,{waitUntil:'networkidle'})).status(),200)
  assert.equal(new URL(p.url()).pathname,path.split('?')[0])
  return p
 }
 await check('K17',async()=>{
  const p=await visit('owner','/admin')
  await p.locator('#admin-navigation a[href="/admin/omflyttningar"]').click()
  await p.waitForURL(app+'/admin/omflyttningar')
  await p.locator('#admin-navigation a[aria-current=page][href="/admin/omflyttningar"]').waitFor()
 })
 await check('K24-K26-K28',async()=>{
  const p=await loadImport()
  const src="Förnamn;Efternamn;Objekt;Start;Hyra;Extra\nÅsa;Öberg;XX;2027-01-01;fel;test"
  const upload=()=>p.locator('#csv-file').setInputFiles({name:'legacy.csv',mimeType:'text/csv',buffer:Buffer.from(src,'latin1')})
  await upload()
  await p.getByText(/Filen kunde inte läsas. Kontrollera teckenkodningen/).waitFor()
  await p.getByLabel('Teckenkodning för nästa fil').selectOption('windows-1252')
  await upload()
  const omit=p.getByRole('checkbox',{name:/utelämna följande kolumner.*Extra/})
  await omit.waitFor()
  const preview=p.getByRole('button',{name:'2. Förhandsgranska',exact:true})
  assert.ok(await preview.isDisabled())
  await omit.check()
  const csv=await p.locator('form:has(#csv) input[name=csv]').inputValue()
  assert.ok(csv.includes('Åsa')&&csv.includes('Öberg')&&!csv.includes('Extra'))
  await preview.click()
  await p.getByText(/Inga körbara rader/).waitFor()
  assert.equal(await p.getByRole('button',{name:'3. Kör import'}).count(),0)
 })
 await check('K83-K85',async()=>{
  const p=await visit('tenant','/mina-sidor/fakturor?status=paid')
  const box=p.getByRole('checkbox',{name:/Välj faktura QA121-/})
  await box.check()
  await p.getByRole('button',{name:'Ladda ner valda (1)'}).waitFor()
  await p.getByRole('navigation',{name:'Fakturastatus'}).getByText('Obetalda').click()
  await p.waitForURL(u=>u.searchParams.get('status')==='unpaid')
  assert.equal(await box.count(),0)
  assert.equal(await p.getByRole('button',{name:'Ladda ner valda (1)'}).count(),0)
  await p.goBack()
  await box.waitFor()
  assert.equal(await p.locator('form:has(#invoice-year) input[name=status]').inputValue(),'paid')
 })
 await check('K84',async()=>{
  const p=await visit('tenant','/mina-sidor/fakturor?ar=2026&manad=12')
  assert.equal(await p.locator('#invoice-month').inputValue(),'12')
  await p.getByRole('link',{name:'Alla år',exact:true}).click()
  await p.waitForURL(u=>!u.searchParams.has('ar'))
  assert.equal(await p.locator('#invoice-year').inputValue(),'')
  assert.equal(await p.locator('#invoice-month').inputValue(),'')
 })
 await check('K87',async()=>{
  const p=await visit('tenant','/mina-sidor/dokument?typ=CONTRACT&q=QA')
  assert.equal(await p.locator('#document-type').inputValue(),'CONTRACT')
  await p.getByRole('link',{name:'Rensa filter',exact:true}).click()
  await p.waitForURL(app+'/mina-sidor/dokument')
  assert.equal(await p.locator('#document-type').inputValue(),'')
  assert.equal(await p.locator('#document-search').inputValue(),'')
 })
 await check('K89',async()=>{
  const p=await visit('worker','/entreprenor/kalender?manad=2026-12')
  await p.getByRole('link',{name:'Nästa månad',exact:true}).click()
  await p.waitForURL(u=>u.searchParams.get('manad')==='2027-01')
  assert.equal(await p.locator('#calendar-month').inputValue(),'2027-01')
  await p.goBack()
  await p.waitForFunction(()=>document.querySelector('#calendar-month')?.value==='2026-12')
 })
 for(const suite of [nav,ops,csv])await suite({tab,check,app})
} catch(e){fail(step,e)}
finally{
 await browser?.close().catch(()=>{})
 let done=0
 for(const a of Object.values(accounts)){
  if(a.client)await a.client.auth.signOut().catch(()=>{})
  let res=await admin.auth.admin.deleteUser(a.id)
  if(res.error)res=await admin.auth.admin.deleteUser(a.id,true)
  if(!res.error)done++
 }
 console.log('QA Auth removed '+done+'/'+Object.keys(accounts).length)
 if(done!==Object.keys(accounts).length)process.exitCode=1
}
