import {createClient} from '@supabase/supabase-js'
import {createServerClient} from '@supabase/ssr'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import binary from '@sparticuz/chromium'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const env=process.env,app='https://www.faddebo.se',org='qa-ret-8b962e'
if(env.VERCEL_ENV!=='production'||env.VERCEL_GIT_COMMIT_REF!=='qa/retained-132')process.exit(0)
if(env.NEXT_PUBLIC_SUPABASE_URL!=='https://dmigdfbvudzexvdnbvrj.supabase.co'||env.FADDEBO_CONTACT_IMPORT_ENABLED!=='true'||env.MAINTENANCE_FOLLOW_UP_ENABLED!=='true')throw Error('QA scope')
const admin=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
const accounts={}
let browser,step='browser'
const fail=(key,e)=>{
 console.log('QA FAIL '+key+' '+e.name+' '+e.stack?.match(/(?:extra-\w+|qa-live)\.mjs:\d+/g)?.slice(0,3).join(' ')+' '+(e.message?.match(/^(?:fixture |DB )\w+$/)?.[0]||''))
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
 step='profiles'
 for(const name of ['owner','tenant']){
  const email=org+'-'+name+'@example.invalid',password='Aa9!'+randomUUID()
  const {data:u,error}=await admin.from('User').select('authUserId,isActive').eq('organizationId',org).eq('id',org+'-u-'+name).eq('email',email).single()
  assert.ok(!error&&u?.isActive)
  const {data}=await admin.auth.admin.getUserById(u.authUserId)
  assert.ok(data.user?.email===email&&data.user.user_metadata.claim_mode==='invitation'&&Date.parse(data.user.banned_until)>Date.now())
  accounts[name]={id:u.authUserId,email,password}
  const res=await admin.auth.admin.updateUserById(u.authUserId,{password,ban_duration:'none'})
  assert.ok(!res.error)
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
 console.log('QA authenticated 2')
 const tab=async name=>{
  const c=await browser.newContext({serviceWorkers:'block'})
  if(name)await c.addCookies([...accounts[name].cookies].map(([name,value])=>({name,value:encodeURIComponent(value),url:app})))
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
    if(/^\/(admin|entreprenor|mina-sidor)(\/[a-z-]+)*$/.test(path))console.log('QA path '+path+' error '+(await p.locator('[role=alert]').count().catch(()=>-1)))
   }
  }
  finally{for(const c of browser.contexts())await c.close().catch(()=>{})}
 }

 await check('K108-K109',async()=>{
  const id=org+'-supp'
  const staff=await tab('owner'), first=await tab('tenant'),second=await tab('tenant')
  const ask=async n=>{
   await staff.goto(app+'/admin/ansokningar/'+id,{waitUntil:'networkidle'})
   await staff.getByLabel('Vilka uppgifter behöver kompletteras?').fill('QA fråga '+n)
   await staff.getByRole('button',{name:'Begär komplettering',exact:true}).click()
   await staff.getByText('QA fråga '+n,{exact:true}).waitFor()
   console.log('QA asked '+n)
  }
  const open=async(p,n)=>{
   await p.goto(app+'/mina-sidor/ansokningar/'+id,{waitUntil:'networkidle'})
   await p.getByText('QA fråga '+n,{exact:true}).waitFor()
  }
  const submit=p=>p.getByRole('button',{name:'Skicka komplettering',exact:true}).click()
  const send=async n=>{
   await first.getByLabel('Ditt svar').fill('QA svar '+n)
   await submit(first)
   await first.getByText(new RegExp('Besvarad .*QA svar '+n)).waitFor()
   await first.reload({waitUntil:'networkidle'})
   await first.getByText(new RegExp('Besvarad .*QA svar '+n)).waitFor()
   assert.equal(await first.getByLabel('Ditt svar').count(),0)
   console.log('QA answered '+n)
  }
  await staff.goto(app+'/admin/ansokningar/'+id,{waitUntil:'networkidle'})
  await staff.getByText('QA fråga 1',{exact:true}).waitFor()
  await open(first,1)
  await open(second,1)
  await second.getByLabel('Ditt svar').fill('QA inaktuellt svar')
  await send(1)
  await ask(2)
  await submit(second)
  await second.getByText(/Frågan har ändrats/).first().waitFor()
  await open(first,2)
  assert.equal(await first.getByText(/QA inaktuellt svar/).count(),0)
  await send(2)
  await staff.reload({waitUntil:'networkidle'})
  for(const n of [1,2])await staff.getByText('QA svar '+n,{exact:true}).waitFor()
  assert.equal(await staff.getByText(/QA inaktuellt svar/).count(),0)
 })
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
 await check('K90-K91',async()=>{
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
   await p.getByRole('button',{name:'Matcha och kör om',exact:true}).click()
   await p.getByText(/Kön är tom – allt är matchat/).waitFor()
   await p.goto(app+'/admin/hyresgaster?q=QA-customer-51',{waitUntil:'networkidle'})
   assert.deepEqual(await ids(p),second)
 })
} catch(e){fail(step,e)}
finally{
 await browser?.close().catch(()=>{})
 let done=0
 for(const a of Object.values(accounts)){
  if(a.client)await a.client.auth.signOut().catch(()=>{})
  const disable=()=>admin.auth.admin.updateUserById(a.id,{ban_duration:'876000h',password:'Aa9!'+randomUUID()})
  let res=await disable().catch(()=>({error:true}))
  if(res.error)res=await disable().catch(()=>({error:true}))
  if(!res.error)done++
 }
 console.log('QA Auth banned '+done+'/'+Object.keys(accounts).length)
 if(done!==Object.keys(accounts).length)process.exitCode=1
}
