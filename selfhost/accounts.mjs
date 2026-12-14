import {hashPassword,verifyPassword} from 'better-auth/crypto'
import {pool,transaction} from './db.mjs'
import {assertOrigin,body} from '../src/server/cloudflare/security.ts'
import {fail,json,errorResponse} from '../src/server/cloudflare/errors.ts'
import {requireAdmin,assertNoActiveVisit} from '../src/server/cloudflare/auth/auth-guard.ts'
import {AuthRate} from '../src/server/cloudflare/auth/auth-rate.ts'
import {accountInput} from '../src/server/cloudflare/admin/admin.ts'
import {wereadEnabled} from '../src/lib/weread/config.ts'

const initialEmail='admin@outlook.com'
const policy=async(c=pool,lock=false)=>{
 const [[row]]=await c.query('SELECT pending, registration FROM server_accounts WHERE id=1'+(lock?' FOR UPDATE':''))
 return row
}
const audit=(c,id,action)=>c.execute('INSERT INTO admin_audit VALUES(UUID(),?,?,?,?)',[id,id,action,Date.now()])
async function create(c,email,name,hash,admin=false){
 const id=crypto.randomUUID()
 await c.execute("INSERT INTO user(id,email,name,emailVerified,role,banned,isAnonymous,createdAt,updatedAt) VALUES(?,?,?,0,?,?,0,NOW(3),NOW(3))",[id,email,name,admin?'admin':'user',Number(admin)])
 await c.execute("INSERT INTO account(id,userId,accountId,providerId,password,createdAt,updatedAt) VALUES(UUID(),?,?,'credential',?,NOW(3),NOW(3))",[id,id,hash])
 return id
}
export async function initAccounts(){
 await pool.query('CREATE TABLE IF NOT EXISTS server_accounts(id INT PRIMARY KEY,pending VARCHAR(160),registration BOOLEAN NOT NULL DEFAULT FALSE)')
 await transaction(async c=>{
  const [result]=await c.query('INSERT IGNORE INTO server_accounts(id) VALUES(1)')
  if(!result.affectedRows)return
  const [[existing]]=await c.query('SELECT 1 FROM user LIMIT 1')
  const [[bootstrap]]=await c.query('SELECT closed FROM bootstrap_state WHERE id=1')
  if(existing||bootstrap?.closed)return
  // The initial credential is accepted only by setup. Normal sessions are blocked until rotation.
  const id=await create(c,initialEmail,'管理员',await hashPassword('123456'),true)
  await c.execute('UPDATE server_accounts SET pending=? WHERE id=1',[id])
  await c.query('INSERT INTO bootstrap_state(id,closed) VALUES(1,1) ON DUPLICATE KEY UPDATE closed=1')
  await audit(c,id,'bootstrap')
 })
}
export function accountRoutes(env,storage){
 const rate=new AuthRate(storage)
 const remote=env.APP_ORIGIN!=='http://localhost:17840'
 return async request=>{
  const path=new URL(request.url).pathname
  try{
   if(path==='/api/bookshelf/config'&&request.method==='GET'){
    const row=await policy()
    return json({selfHosted:true,setupRequired:!!row.pending,setupSecret:!!row.pending&&remote,
     registrationEnabled:!!row.registration&&!row.pending,mailEnabled:env.MAIL_ENABLED==='true',wereadImportEnabled:wereadEnabled(env)})
   }
   if(!['/api/auth/setup','/api/auth/register','/api/admin/registration','/api/admin/email'].includes(path))return null
   if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405)
   assertOrigin(request,env)
   const input=await body(request,4096)
   if(!input||typeof input!=='object')fail('INVALID_INPUT')
   const ip=request.headers.get('cf-connecting-ip')||'local'
   if(path==='/api/auth/register'){
    if(!(await policy()).registration)fail('REGISTRATION_CLOSED',403)
    const {email,name,password}=accountInput({email:input.email,password:input.password,name:'读者'})
    rate.consume('register:'+ip,15)
    const hash=await hashPassword(password)
    await transaction(async c=>{
     const row=await policy(c,true)
     if(!row.registration||row.pending)fail('REGISTRATION_CLOSED',403)
     await create(c,email,name,hash)
    })
    return json({ok:true},201)
   }
   if(path==='/api/auth/setup'){
    rate.consume('setup:'+ip,10)
    if(remote&&(!env.ADMIN_BOOTSTRAP_SECRET||env.ADMIN_BOOTSTRAP_SECRET!==input.secret))fail('SETUP_SECRET_REQUIRED',403)
    const {email,password}=accountInput({email:input.email,name:'管理员',password:input.newPassword})
    if(email!==initialEmail||typeof input.password!=='string')fail('INVALID_CREDENTIALS',401)
    await transaction(async c=>{
     const {pending}=await policy(c,true)
     if(!pending)fail('BOOTSTRAP_CLOSED',409)
     const [[candidate]]=await c.execute("SELECT password FROM account WHERE userId=? AND providerId='credential' FOR UPDATE",[pending])
     if(!candidate||!await verifyPassword({hash:candidate.password,password:input.password}))fail('INVALID_CREDENTIALS',401)
     await c.execute("UPDATE account SET password=?,updatedAt=NOW(3) WHERE userId=? AND providerId='credential'",[await hashPassword(password),pending])
     await c.execute("UPDATE user SET banned=0,updatedAt=NOW(3) WHERE id=? AND role='admin'",[pending])
     await c.query('UPDATE server_accounts SET pending=NULL WHERE id=1')
     await audit(c,pending,'activate')
    })
    return json({ok:true})
   }
   const actor=requireAdmin(await env.AUTH_RUNTIME.get().resolveActor(request))
   const id=actor.userId
   if(path==='/api/admin/registration'){
    if(typeof input.enabled!=='boolean')fail('INVALID_INPUT')
    await transaction(async c=>{
     await c.execute('UPDATE server_accounts SET registration=? WHERE id=1 AND pending IS NULL',[input.enabled])
     await audit(c,id,input.enabled?'registration-open':'registration-close')
    })
    return json({enabled:input.enabled})
   }
   await assertNoActiveVisit(env.DB,actor)
   const email=typeof input.email==='string'?input.email.trim().toLowerCase():''
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)fail('INVALID_INPUT')
   if(typeof input.password!=='string'||input.password.length>128)fail('INVALID_INPUT')
   const sessions=await transaction(async c=>{
    const [[credential]]=await c.execute("SELECT password FROM account WHERE userId=? AND providerId='credential' FOR UPDATE",[id])
    if(!credential||!await verifyPassword({hash:credential.password,password:input.password})){
     rate.consume('admin-email:'+id,10)
     fail('INVALID_CREDENTIALS',401)
    }
    const [other]=await c.execute('SELECT id FROM session WHERE userId=? AND id<>?',[id,actor.sessionId])
    await c.execute("UPDATE user SET email=?,emailVerified=0,updatedAt=NOW(3) WHERE id=? AND role='admin'",[email,id])
    await c.execute('DELETE FROM session WHERE userId=? AND id<>?',[id,actor.sessionId])
    await audit(c,id,'admin-email')
    return other.map(s=>s.id)
   })
   await env.READING_COORDINATOR.get().closeSessions(sessions)
   return json({email})
  }catch(e){
   if(e.code==='ER_DUP_ENTRY')return json({error:{code:'EMAIL_TAKEN'}},409)
   return errorResponse(e)
  }
 }
}
