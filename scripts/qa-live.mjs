import {createClient} from '@supabase/supabase-js'
import {createServerClient} from '@supabase/ssr'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import binary from '@sparticuz/chromium'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const env=process.env,app='https://www.faddebo.se',org='qa20-e9478ba2'
if(env.VERCEL_ENV!=='production'||env.VERCEL_GIT_COMMIT_REF!=='qa/portal-k20')process.exit(0)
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
 for(const name of ['current','future','former']){
  const email=org+'-'+name+'@example.invalid',password='Aa9!'+randomUUID()
  const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{claim_mode:'invitation',first_name:'Synthetic',last_name:'QA'}})
  if(error)throw Error('fixture '+error.code)
  accounts[name]={email,password,id:data.user.id}
  assert.ok(!await profile(accounts[name]))
 }
 console.log('QA accounts ready')
 step='profiles'
 for(let i=0;i<120&&!await profile(accounts.current);i++)await delay(4000)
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
 console.log('QA authenticated 3')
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

 for(const [name,title] of Object.entries({current:'Mitt boende',future:'Inför inflyttning',former:'Boendehistorik'})){
  await check('K20-'+name,async()=>{
   const p=await tab(name)
   const active=name==='current'
   const n=p.locator('#mina-sidor-navigation')
   const dest=active?'boende':'avtal'
   const id=org+'-'+name
   for(const width of [1280,320,375,768,1024,1440]){
    await p.setViewportSize({width,height:840})
    assert.equal((await p.goto(app+'/mina-sidor',{waitUntil:'networkidle'})).status(),200)
    if(width<1024){
     const quick=p.getByRole('navigation',{name:'Snabbnavigation'})
     await quick.getByRole('link',{name:active?'Ärenden':'Avtal',exact:true}).waitFor()
     await p.locator('button[aria-controls="mina-sidor-navigation"]').press('Enter')
    }
    await n.getByRole('heading',{name:title,exact:true}).waitFor()
    assert.equal(await n.locator('a[href="/mina-sidor/boende"]').count(),active?1:0)
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    assert.ok(await n.locator('a').evaluateAll(as=>as.every(a=>a.scrollWidth<=a.clientWidth+1)))
    if(width<1024){
     await p.keyboard.press('Escape')
     await n.waitFor({state:'hidden'})
     const toggle=p.locator('button[aria-controls="mina-sidor-navigation"]')
     assert.ok(await toggle.evaluate(b=>b===document.activeElement))
     await toggle.press('Enter')
    }
    await n.locator('a[href="/mina-sidor/'+dest+'"]').click()
    await p.waitForURL(app+'/mina-sidor/'+dest)
    await p.locator('main').getByText(id,{exact:false}).first().waitFor()
    for(const other of Object.keys(accounts))if(other!==name)assert.equal(await p.locator('main').getByText(org+'-'+other,{exact:false}).count(),0)
    console.log('QA K20 '+name+' '+width+' OK')
   }
  })
 }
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
