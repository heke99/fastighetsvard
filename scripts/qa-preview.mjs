import {createClient} from '@supabase/supabase-js'
const env=process.env
if(env.VERCEL_ENV!=='preview'||env.VERCEL_GIT_COMMIT_REF!=='qa/preview-roles-128'||env.NEXT_PUBLIC_SUPABASE_URL!=='https://jthvjxgsjzlmbtfxohqw.supabase.co'||env.RESEND_API_KEY||env.PORTAL_EMAIL_ENABLED==='true')throw Error('QA scope')
const admin=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
const check=await admin.auth.admin.listUsers({page:1,perPage:1})
if(check.error)throw Error('QA staging Auth Admin denied '+check.error.status)
const table=await admin.from('Organization').select('id',{head:true,count:'exact'})
if(table.error||table.count!==1)throw Error('QA staging DB unavailable')
console.log('QA staging Auth Admin + DB OK')
import {randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {createServerClient} from '@supabase/ssr'
import binary from '@sparticuz/chromium'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {verifyReopen} from './qa-reopen.mjs'
import {verifyContacts} from './qa-contacts.mjs'
import {verifyRoles} from './qa-roles.mjs'

const app='http://127.0.0.1:38381'
const db=async q=>{const {data,error}=await q;if(error) throw Error('DB '+error.code);return data}
async function until(fn,label){
 for(let i=0;i<100;i++){if(await fn())return;await delay(4000)}
 throw Error(label)
}
const accounts={},ids=[]
const run='qa128-'+randomUUID().slice(0,12)
const proc=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','38381'],{stdio:'ignore',env:{...env,APP_URL:app,FADDEBO_CONTACT_IMPORT_ENABLED:'true',MAINTENANCE_FOLLOW_UP_ENABLED:'true',PORTAL_EMAIL_ENABLED:'false',EMAIL_LOG_LINKS:'false'}})
let browser,step='startup'
try{
 await until(async()=>fetch(app+'/logga-in').then(r=>r.ok).catch(()=>false),'server')
 step='chromium'
 browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args.filter(a=>a!=='--single-process')})
 const warm=await browser.newPage()
 await warm.goto(app+'/logga-in')
 await warm.close()
 console.log('QA browser OK')
 step='create'
 for(const name of ['RoleApplicant','RoleOwner','Manager','Limited','Contract']){
  const email=run+'-'+name.toLowerCase()+'@example.invalid',password='Aa9!'+randomUUID()
  const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{first_name:name,last_name:'CITest'}})
  if(error)throw Error('fixture '+error.code)
  ids.push(data.user.id)
  accounts[name]={email,password,id:data.user.id}
 }
 step='profiles'
 for(const a of Object.values(accounts)){
  const u=await db(admin.from('User').select('id,personId').eq('authUserId',a.id).single())
  a.uid=u.id
  assert.ok(u.personId)
 }
 console.log('QA accounts ready, awaiting staging roles')
 step='roles'
 const role=async name=>(await db(admin.from('UserRole').select('roleId').eq('userId',accounts[name].uid))).length
 await until(async()=>await role('Manager')>=2 && await role('Limited')>0 && await role('Contract')>0,'roles')
 step='signin'
 for(const a of Object.values(accounts)){
  const cookies=new Map()
  const client=createServerClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,{cookies:{getAll:()=>[...cookies].map(([name,value])=>({name,value})),setAll:values=>values.forEach(({name,value})=>cookies.set(name,value))}})
  const {data,error}=await client.auth.signInWithPassword({email:a.email,password:a.password})
  assert.ok(!error&&data.user?.id===a.id&&cookies.size)
  a.cookies=cookies
  a.client=client
 }
 console.log('QA five authenticated staging users')
 const context={app,admin,browser,accounts,db,createAccount:async name=>accounts[name]}
 const results=[]
 for(const [name,fn] of Object.entries({contact:verifyContacts,reopen:verifyReopen,roles:verifyRoles})){
  step=name
  try{await fn(context);console.log('QA PASS '+name)}
  catch(e){results.push(name); console.log('QA FAIL '+name+' '+e.name+' '+e.stack?.match(/qa-[\w-]+\.mjs:\d+/)?.[0])}
 }
 assert.equal(results.length,0)
} catch(e){
 console.log('QA FAIL step '+step+' '+e.name+' '+e.stack?.match(/qa-[\w-]+\.mjs:\d+/)?.[0]+' '+(/^(fixture |DB )\w+$/.test(e.message)?e.message:''))
 process.exitCode=1
} finally{
 proc.kill()
 await browser?.close().catch(()=>{})
 let done=0
 for(const a of Object.values(accounts)){
  if(a.client)await a.client.auth.signOut().catch(()=>{})
 }
 for(const id of ids){
  const res=await admin.auth.admin.deleteUser(id,true)
  if(!res.error)done++
 }
 console.log('QA Auth anonymized '+done+'/'+ids.length)
 if(done!==ids.length)process.exitCode=1
}
