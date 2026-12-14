import {createHmac} from 'node:crypto'
import {isIP} from 'node:net'
import {promisify} from 'node:util'
import {publicLookup} from './network.mjs'
import {pool,transaction} from './db.mjs'
import {requireAdmin} from '../src/server/cloudflare/auth/auth-guard.ts'
import {assertOrigin,body} from '../src/server/cloudflare/security.ts'
import {json,errorResponse,fail} from '../src/server/cloudflare/errors.ts'
import {musicApiBase,netease} from '../src/server/cloudflare/music/upstream.ts'

export async function initMusic(){
 await pool.query('CREATE TABLE IF NOT EXISTS server_music(id INT PRIMARY KEY,base VARCHAR(1024) NOT NULL,enabled BOOLEAN NOT NULL,revision INT NOT NULL)')
 await pool.query("INSERT IGNORE INTO server_music(id,base,enabled,revision) VALUES(1,'',1,0)")
}
async function settings(c=pool,lock=false){
 const [[row]]=await c.query('SELECT base,enabled,revision FROM server_music WHERE id=1'+(lock?' FOR UPDATE':''))
 return {...row,enabled:!!row.enabled}
}
export async function musicEnv(env){
 const {base,enabled}=await settings()
 // Credentials are bound to the destination, including requests in flight during an edit.
 return {...env,NETEASE_API_BASE:base,MUSIC_ENABLED:String(enabled),
  MUSIC_CREDENTIAL_KEY:createHmac('sha256',env.AUTH_SECRET).update('reader:netease:v1:'+base).digest('base64')}
}
export async function adminMusic(request,env){
 try{
  const actor=requireAdmin(await env.AUTH_RUNTIME.get().resolveActor(request))
  if(request.method==='GET')return json(await settings())
  if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405)
  assertOrigin(request,env)
  const input=await body(request,4096)
  if(typeof input?.base!=='string'||typeof input.enabled!=='boolean')fail('INVALID_INPUT')
  let base=input.base.trim()
  if(base||input.enabled||input.test){
   if(!base||base.length>1024||/[?#\\\s]/.test(base))fail('MUSIC_API_BASE_INVALID')
   const url=musicApiBase(base)
   if(!url.hostname.includes('.')||isIP(url.hostname.replace(/^\[|\]$/g,''))||url.hostname.endsWith('.local'))fail('MUSIC_API_BASE_INVALID')
   base=url.href.replace(/\/+$/,'')
   if(base.length>1024)fail('MUSIC_API_BASE_INVALID')
   if(input.enabled||input.test)await promisify(publicLookup)(url.hostname,{all:true}).catch(()=>fail('MUSIC_HOST_UNAVAILABLE',422))
  }
  if(input.test===true){
   const result=await netease({NETEASE_API_BASE:base},'qrKey',{})
   if(typeof result?.data?.unikey!=='string'||!result.data.unikey)fail('MUSIC_UPSTREAM_INVALID',502)
   return json({ok:true})
  }
  const result=await transaction(async c=>{
   const old=await settings(c,true)
   if(input.revision!==old.revision)fail('REVISION_CONFLICT',409)
   if(old.base!==base){
    if(old.base&&input.confirm!==true)fail('CONFIRM_CHANGE',409)
    for(const table of ['music_challenges','music_generations','music_connections'])await c.query('DELETE FROM '+table)
   }
   await c.execute('UPDATE server_music SET base=?,enabled=?,revision=revision+1 WHERE id=1',[base,input.enabled])
   await c.execute("INSERT INTO admin_audit VALUES(UUID(),?,NULL,'music-settings',?)",[actor.userId,Date.now()])
   return settings(c)
  })
  return json(result)
 }catch(error){return errorResponse(error)}
}
