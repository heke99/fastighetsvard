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
 step='create'
 for(const name of ['staff','owner','tenant']){
  const email=org+'-'+name+'@example.invalid',password='Aa9!'+randomUUID()
  const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{claim_mode:'invitation',first_name:'Synthetic',last_name:'QA'}})
  if(error)throw Error('fixture '+error.code)
  accounts[name]={email,password,id:data.user.id}
  assert.ok(!await profile(accounts[name]))
 }
 console.log('QA accounts ready')
 step='profiles'
 for(let i=0;i<120&&!await profile(accounts.owner);i++)await delay(4000)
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

 await check('K74',async()=>{
  const p=await tab(null)
  await p.setViewportSize({width:375,height:812})
  const base='/lediga-bostader'
  await p.goto(app+base+'?city=Vadstena&rentMax=8000&elevator=1',{waitUntil:'networkidle'})
  const rent=p.locator('#rentMax')
  await rent.fill('6800.12')
  await p.getByText('Tillämpa ändringar',{exact:true}).click()
  const link=p.getByText('Logga in för att spara sökningen',{exact:true})
  await link.waitFor()
  const target=new URL((new URL(await link.getAttribute('href'),app)).searchParams.get('next'),app)
  for(const [k,v] of Object.entries({rentMax:'6800.12',city:'Vadstena',elevator:'1'}))assert.equal(target.searchParams.get(k),v)
  await link.click()
  await p.waitForURL(u=>u.pathname==='/logga-in')
  const form=p.locator('form:has(#password)')
  assert.equal(await form.locator('input[name=next]').inputValue(),target.pathname+target.search)
  await form.locator('#email').fill(accounts.tenant.email)
  await form.locator('#password').fill(accounts.tenant.password)
  await form.getByRole('button',{name:'Logga in',exact:true}).click()
  await p.waitForURL(target.href)
  await p.getByText('Spara sökning',{exact:true}).waitFor()
  assert.equal(await rent.inputValue(),'6800.12')
  await p.reload({waitUntil:'networkidle'})
  assert.equal(p.url(),target.href)
  await p.getByText('Spara sökning',{exact:true}).waitFor()
 })
 await check('K01',async()=>{
  const p=await tab('owner')
  const prefix=org+'-contact'
  const csv=['Förnamn;Efternamn;E-post;Källsystem;Kundnummer',...Array.from({length:10},(_,i)=>['Östen','Qakontakt',prefix+'-'+i+'@example.invalid',prefix,String(i)].join(';'))].join('\n')
  for(let n=0;n<2;n++){
   await p.goto(app+'/admin/hyresgaster/import/kontakter',{waitUntil:'networkidle'})
   await p.getByLabel('Kontaktuppgifter i CSV-format').fill(csv)
   await p.getByRole('button',{name:'Granska kontakter'}).click()
   await p.getByText(n?'10 kontakter, 0 nya.':'10 kontakter, 10 nya.',{exact:false}).waitFor()
   await p.getByRole('button',{name:'Bekräfta och spara kontakter'}).click()
   await p.getByText(n?'Redan behandlad fil.':'Kontaktimport klar.',{exact:false}).waitFor()
   console.log('QA K01 '+(n?'replayed':'saved'))
  }
  await p.goto(app+'/admin/hyresgaster?q=Qakontakt',{waitUntil:'networkidle'})
  assert.equal(await p.locator('tr[id^="person-"]').count(),10)
 })
 await check('K100',async()=>{
  const page=await tab('tenant')
  const detail=app+'/mina-sidor/felanmalan/'+org
  const queue=app+'/admin/felanmalan?status=follow_up'
  const title='QA100 isolerat',text='QA100 problemet kvarstår',note='QA100 ärendet återöppnat'
  await page.goto(detail,{waitUntil:'networkidle'})
  await page.getByLabel('Skriv till förvaltaren').fill(text)
  await page.getByLabel(/Problemet kvarstår/).check()
  await page.getByRole('button',{name:'Begär återöppning',exact:true}).dblclick()
  await page.getByText(/Din begäran om återöppning har registrerats/).waitFor()
  console.log('QA K100 requested')
  const other=await tab('owner')
  await other.goto(app+'/admin/felanmalan?status=all&arende='+org,{waitUntil:'networkidle'})
  await other.getByText(/Den boende begärde återöppning/).waitFor()
  assert.equal(await other.locator('select[name="toStatus"]').count(),0)
  assert.equal(await other.getByRole('link',{name:/Begärd återöppning/}).count(),0)
  console.log('QA K100 non-manager restricted')
  const manager=await tab('staff')
  await manager.goto(queue,{waitUntil:'networkidle'})
  await manager.getByRole('heading',{name:title,exact:true}).click()
  await manager.getByText(/Den boende begärde återöppning/).waitFor()
  await manager.getByText(text,{exact:true}).waitFor()
  await manager.getByLabel('Nästa steg').selectOption('REOPENED')
  await manager.getByLabel(/Kommentar till hyresgästen/).fill(note)
  await manager.getByRole('button',{name:'Uppdatera status',exact:true}).click()
  for(let i=0;i<20;i++){
   await delay(700)
   const {data,error}=await admin.from('MaintenanceRequest').select('status,followUpRequestedAt').eq('organizationId',org).eq('id',org).single()
   if(!error&&data.status==='REOPENED'&&!data.followUpRequestedAt)break
   if(error) {await delay(4000);break}
  }
  await manager.goto(queue,{waitUntil:'networkidle'})
  await manager.getByText(/Förvaltaren ansvarar för dessa begäranden/).waitFor()
  assert.equal(await manager.getByText(title,{exact:true}).count(),0)
  await page.reload({waitUntil:'networkidle'})
  await page.getByText(note,{exact:true}).waitFor()
  assert.equal(await page.getByLabel(/Problemet kvarstår/).count(),0)
 })
 await check('K82',async()=>{
  const p=await tab('owner')
  const f={fran:'2026-10-01',till:'2026-10-31',jamfor:'ingen',matt:'invoices',period:'current',valuta:'SEK'}
  await p.goto(app+'/admin/rapporter?'+new URLSearchParams(f),{waitUntil:'networkidle'})
  for(const ref of ['QA82-TEST-1','QA82-TEST-2'])await p.locator('h3').filter({hasText:ref}).waitFor()
  assert.equal(await p.getByText(/QA82-TEST-3/).count(),0)
  const [d]=await Promise.all([p.waitForEvent('download'),p.locator('a[download][href^="/admin/rapporter/export?"]').click()])
  const parts=[]
  for await(const part of await d.createReadStream())parts.push(part)
  const content=Buffer.concat(parts).toString('utf8')
  await d.delete()
  assert.deepEqual(content.match(/QA82-TEST-\d/g)?.sort(),['QA82-TEST-1','QA82-TEST-2'])
 })
 await check('K54',async()=>{
  const p=await tab('owner')
  await p.goto(app+'/admin/hyresgaster?q=QA54',{waitUntil:'networkidle'})
  assert.equal(await p.locator('tr[id^=person-]').count(),0)
  await p.getByRole('link',{name:'Skyddade personer',exact:true}).click()
  await p.locator('#q').fill('QA54')
  await p.locator('form:has(#q) button[type=submit]').click()
  await p.waitForURL(u=>u.searchParams.get('q')==='QA54'&&u.searchParams.get('skyddade')==='1')
  await p.locator('tr[id^=person-]').filter({hasText:'QA54'}).getByRole('link',{name:'Öppna personkort'}).click()
  await p.getByText('Skyddade personuppgifter.',{exact:true}).waitFor()
 })
 await check('K13-history',async()=>{
  const p=await tab('owner')
  await p.goto(app+'/admin/meddelanden/leveranser',{waitUntil:'networkidle'})
  await p.getByRole('heading',{name:'Leveranshistorik för portalmejl'}).waitFor()
  assert.equal(await p.getByText(/Historiken kunde inte hämtas/).count(),0)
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
