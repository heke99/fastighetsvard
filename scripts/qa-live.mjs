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
 for(const name of ['staff','owner','tenant']){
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
 console.log('QA authenticated 3')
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

 await check('K54',async()=>{
  const p=await tab('owner')
  await p.goto(app+'/admin/hyresgaster?q=QA54',{waitUntil:'networkidle'})
  assert.equal(await p.locator('tr[id^=person-]').count(),0)
  await p.getByRole('link',{name:'Skyddade personer',exact:true}).click()
  await p.waitForURL(u=>u.searchParams.get('skyddade')==='1')
  await p.locator('form:has(#q) input[name=skyddade]').waitFor({state:'attached'})
  await p.locator('#q').fill('QA54')
  await p.locator('form:has(#q) button[type=submit]').click()
  await p.waitForURL(u=>u.searchParams.get('q')==='QA54'&&u.searchParams.get('skyddade')==='1')
  await p.locator('tr[id^=person-]').filter({hasText:'QA54'}).getByRole('link',{name:'Öppna personkort'}).click()
  await p.getByText('Skyddade personuppgifter.',{exact:true}).waitFor()
 })
 const viewing=async n=>{
  const p=await tab('owner')
  await p.goto(app+'/admin/visningar?period=all&visning='+org+'-v'+n,{waitUntil:'networkidle'})
  await p.locator('summary').filter({hasText:'Boka om visningen'}).click()
  return p
 }
 const submit=async p=>{
  await p.locator('textarea[name=reason]:visible').fill('QA schema')
  await p.getByRole('button',{name:'Boka om visningen',exact:true}).click()
 }
 await check('K107',async()=>{
  const a=await viewing(3),b=await viewing(3)
  await b.locator('input[name=location]').fill('QA gammalt')
  await a.locator('input[name=location]').fill('QA aktuellt')
  await submit(a)
  await a.getByText('Visningen bokades om.',{exact:true}).waitFor()
  await submit(b)
  await b.getByText(/Visningstiden har ändrats|Uppgifterna har ändrats/).first().waitFor()
  assert.equal(await b.locator('input[name=location]').inputValue(),'QA gammalt')
  const c=await viewing(3)
  assert.equal(await c.locator('input[name=location]').inputValue(),'QA aktuellt')
 })
 await check('K106',async()=>{
  const a=await viewing(1),b=await viewing(2)
  const input=(p,k)=>p.locator('input[name='+k+']')
  const old=await input(a,'startsAt').inputValue()
  for(const k of ['startsAt','endsAt'])await input(a,k).fill(await input(b,k).inputValue())
  await submit(a)
  await a.getByText(/En deltagare är redan bokad/).waitFor()
  assert.equal(await input(await viewing(1),'startsAt').inputValue(),old)
 })
 const application=async()=>{
  const p=await tab('tenant')
  await p.goto(app+'/mina-sidor/ansokningar/'+org,{waitUntil:'networkidle'})
  return p
 }
 await check('K117',async()=>{
  const p=await application()
  const email=p.getByLabel('Medsökandens e-postadress')
  await email.fill('synthetic-a@example.invalid')
  await p.getByRole('button',{name:'Skapa inbjudningskod',exact:true}).click()
  await p.getByRole('button',{name:'Kopiera Inbjudningskod'}).waitFor()
  await email.fill('synthetic-b@example.invalid')
  await p.getByText(/Skapa en ny inbjudningskod för den ändrade adressen/).waitFor()
  assert.equal(await p.locator('input[readonly]').count(),0)
  assert.equal(await p.getByRole('button',{name:'Kopiera Inbjudningskod'}).count(),0)
 })
 await check('K105',async()=>{
  const p=await application()
  await p.locator('summary').filter({hasText:'Återkalla ansökan'}).click()
  await p.getByLabel('Behåll bokningen').check()
  const button=p.getByRole('button',{name:'Bekräfta återkallelse'})
  assert.equal(await button.evaluate(e=>e.form.checkValidity()),false)
  await p.getByLabel('Behåll köplatsen').check()
  await button.click()
  await p.getByText(/Ansökan är återkallad|Din ansökan har återkallats/).first().waitFor()
  await p.reload({waitUntil:'networkidle'})
  await p.getByText(/Ansökan är återkallad/).waitFor()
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
