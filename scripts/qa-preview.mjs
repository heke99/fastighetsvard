import {createClient} from '@supabase/supabase-js'
const env=process.env
if(env.VERCEL_ENV!=='preview'||env.VERCEL_GIT_COMMIT_REF!=='qa/preview-roles-128'||env.NEXT_PUBLIC_SUPABASE_URL!=='https://jthvjxgsjzlmbtfxohqw.supabase.co'||env.RESEND_API_KEY||env.PORTAL_EMAIL_ENABLED==='true')throw Error('QA scope')
const admin=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
const check=await admin.auth.admin.listUsers({page:1,perPage:1})
if(check.error)throw Error('QA staging Auth Admin denied '+check.error.status)
const table=await admin.from('Organization').select('id',{head:true,count:'exact'})
if(table.error||table.count!==1)throw Error('QA staging DB unavailable')
console.log('QA staging Auth Admin + DB OK')
