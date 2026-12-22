import {verify as rental} from './extra-rental.mjs'
import {verify as person} from './extra-person.mjs'
import {verify as csv} from './extra-csv.mjs'
import {verify as portal} from './extra-portal.mjs'
import {verify as fin} from './extra-fin.mjs'
import {createClient} from '@supabase/supabase-js'
import {createServerClient} from '@supabase/ssr'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import binary from '@sparticuz/chromium'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const env=process.env,app='https://www.faddebo.se',org='qafinal-f0d29a'
if(env.VERCEL_ENV!=='production'||env.VERCEL_GIT_COMMIT_REF!=='qa/extended-132')process.exit(0)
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
  if(!['K90-K91-selection','K101-K131','K70','K66-handoff','K118'].includes(id))return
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

 await check('K101-K131',async()=>{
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
  const payload=await res.text().catch(e=>{console.log('QA response read error '+(e.message.includes('Protocol error')?'protocol':'other'));throw e})
  assert.ok(payload.includes('"status":"success"'))
  await p.waitForTimeout(450)
  assert.equal(posts,1)
  assert.equal(await p.getByText('Försök igen med läsmarkeringen',{exact:true}).count(),0)
  const {count,error}=await admin.from('MaintenanceCommunicationRead').select('*',{head:true,count:'exact'}).eq('organizationId',org)
  assert.ok(!error&&count===1)
  console.log('QA receipt partly covered 0 fully visible 1')
 })
 for(const suite of [rental,portal,fin,person,csv])await suite({tab,check,app,org})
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
