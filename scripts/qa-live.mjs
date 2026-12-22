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

 await check('K14',async()=>{
  const p=await tab('tenant')
  await p.goto(app+'/mina-sidor/profil',{waitUntil:'networkidle'})
  const box=p.getByLabel('Ta emot frivillig information i Mina sidor')
  assert.equal(await box.isChecked(),false)
  await p.getByText(/Det påverkar inte kontomejl, viktiga driftmeddelanden/).waitFor()
  for(const enabled of [true,false]){
   await box.setChecked(enabled)
   await p.getByRole('button',{name:'Spara meddelandeinställning'}).click()
   await p.getByText('Din meddelandeinställning är sparad.',{exact:true}).waitFor()
   await p.reload({waitUntil:'networkidle'})
   assert.equal(await box.isChecked(),enabled)
  }
 })
 await check('K108-K109-readback',async()=>{
  for(const name of ['tenant','owner']){
   const p=await tab(name)
   const url=app+(name==='owner'?'/admin':'/mina-sidor')+'/ansokningar/'+org+'-supp'
   for(let i=0;i<2;i++){
    const r=i===0?await p.goto(url,{waitUntil:'networkidle'}):await p.reload({waitUntil:'networkidle'})
    assert.equal(r.status(),200)
    assert.equal(p.url(),url)
    for(const n of [1,2]){
     await p.getByText(name==='owner'?'QA svar '+n:new RegExp('Besvarad .*QA svar '+n),{exact:true}).waitFor()
     await p.getByText(name==='owner'?'QA fråga '+n:new RegExp('Fråga .*QA fråga '+n),{exact:true}).waitFor()
    }
    assert.equal(await p.getByLabel('Ditt svar').count(),0)
    assert.equal(await p.getByText(/QA inaktuellt svar/).count(),0)
    console.log('QA history both answers '+name+' '+i)
   }
  }
 })
 await check('K13-status',async()=>{
  const p=await tab('owner')
  await p.goto(app+'/admin/meddelanden/leveranser',{waitUntil:'networkidle'})
  const rows=p.locator('main ol > li.card')
  assert.equal(await rows.count(),2)
  assert.equal(await p.getByText(/Resend-ID/).count(),0)
  assert.equal(await rows.locator('h2').filter({hasText:/^(Överhoppad|I kö|Bearbetas)$/}).count(),2)
  assert.equal(await rows.getByText('Ingen registrerad läsning i Mina sidor').count(),2)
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
