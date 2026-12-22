import {createClient} from '@supabase/supabase-js'
import {createServerClient} from '@supabase/ssr'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import binary from '@sparticuz/chromium'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const env=process.env,app='http://127.0.0.1:38381',org='qafinal-f0d29a'
if(env.VERCEL_ENV!=='preview'||env.VERCEL_GIT_COMMIT_REF!=='qa/final-staging')process.exit(0)
if(env.NEXT_PUBLIC_SUPABASE_URL!=='https://jthvjxgsjzlmbtfxohqw.supabase.co'||env.RESEND_API_KEY||env.PORTAL_EMAIL_ENABLED==='true')throw Error('QA scope')
const admin=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
const accounts={}
import {spawn} from 'node:child_process'
const proc=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','38381'],{stdio:'ignore',env:{...env,APP_URL:app,FADDEBO_CONTACT_IMPORT_ENABLED:'true',MAINTENANCE_FOLLOW_UP_ENABLED:'true',PORTAL_EMAIL_ENABLED:'false',EMAIL_LOG_LINKS:'false'}})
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
 for(let i=0;i<60;i++){if(await fetch(app+"/logga-in").then(r=>r.ok).catch(()=>false))break;await delay(1000)}
 browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args.filter(a=>a!=='--single-process')})
 const warm=await browser.newPage()
 assert.equal((await warm.goto(app+'/logga-in')).status(),200)
 await warm.close()
 step='create'
 for(const name of ['importer','staff']){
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
 console.log('QA authenticated 2')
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
} catch(e){fail(step,e)}
finally{
 proc.kill()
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
