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
 for(const name of ['owner']){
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
 console.log('QA authenticated 1')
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

 await check('K29-K47',async()=>{
  const ids=[]
  const command=async(key,id,rows)=>{
   const {data,error}=await admin.rpc('tenant_import_job_command',{p_organization_id:org,p_actor_user_id:org+'-u-owner',p_command:key,p_job_id:id,p_rows:rows,p_expected_offset:0})
   if(error)throw Error('DB '+error.code)
   return data
  }
  try{
  for(let i=0;i<11;i++){
   const job=await command('prepare',null,[{firstName:'QA',lastName:'Kontroll',unitNumber:'QA-missing-'+i,contractStartDate:'2027-01-01',rent:5000}])
   assert.equal(job.status,'RUNNING')
   ids.push(job.id)
   const paused=await command('pause',job.id,null)
   assert.ok(paused.pausedAt)
  }
  console.log('QA 11 paused jobs')
  const p=await tab('owner')
  const base=app+'/admin/hyresgaster/import'
  const list=base+'?status=PAUSED&sidstorlek=10'
  await p.goto(list,{waitUntil:'networkidle'})
  const link=p.getByRole('link',{name:'Fortsätt importen',exact:true})
  assert.equal(await link.count(),10)
  const first=new URL(await link.first().getAttribute('href'),app).searchParams.get('jobb')
  await p.getByRole('link',{name:'Sida 2',exact:true}).click()
  await p.getByText('Visar 11–11 av 11 · Sida 2 av 2').waitFor()
  assert.equal(await link.count(),1)
  await link.click()
  await p.getByText(/Pausad. 0 av 1 rader klara/).waitFor()
  const last=new URL(p.url()).searchParams.get('jobb')
  assert.ok(ids.includes(last)&&last!==first)
  const button=name=>p.getByRole('button',{name,exact:true})
  await button('Fortsätt importen').click()
  await p.getByText(/Import klar: 0 skapade, 0 överhoppade, 1 fel/).waitFor()
  await p.reload({waitUntil:'networkidle'})
  await p.getByText(/Import klar: 0 skapade, 0 överhoppade, 1 fel/).waitFor()
  console.log('QA K47 resumed on page 2 and result reloaded')
  await p.goto(base+'?jobb='+first,{waitUntil:'networkidle'})
  await button('Avsluta importen').click()
  await button('Tillbaka').click()
  await button('Avsluta importen').click()
  await button('Bekräfta avslut').click()
  await p.getByText(/Avbruten av förvaltaren.*Underlaget finns kvar till/).waitFor()
  await button('Radera källunderlaget').click()
  await button('Bekräfta radering av underlaget').click()
  await p.getByText(/Avbruten av förvaltaren.*Det sparade underlaget har raderats/).waitFor()
  await p.reload({waitUntil:'networkidle'})
  await p.getByText(/Avbruten av förvaltaren.*Det sparade underlaget har raderats/).waitFor()
  assert.equal(await button('Fortsätt importen').count(),0)
  }finally{
   let cleared=0
   for(const id of ids){
    let j=await command('read',id,null)
    if(j.status==='RUNNING')j=await command('stop',id,null)
    if(j.status==='FAILED'&&j.retainedUntil)j=await command('delete_source',id,null)
    if(!j.retainedUntil&&j.complete)cleared++
   }
   console.log('QA retained sources removed '+cleared+'/'+ids.length)
   assert.equal(cleared,ids.length)
  }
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
