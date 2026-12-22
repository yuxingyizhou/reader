import {createCipheriv,createDecipheriv,createHmac,randomBytes} from 'node:crypto'
import {pool} from './db.mjs'
import {requireAdmin} from '../src/server/cloudflare/auth/auth-guard.ts'
import {assertOrigin,body} from '../src/server/cloudflare/security.ts'
import {json,errorResponse,fail} from '../src/server/cloudflare/errors.ts'
import {lookupJisu} from '../src/server/cloudflare/catalog/isbn-jisu.ts'

export async function initIsbn(){
 await pool.query('CREATE TABLE IF NOT EXISTS server_isbn(id INT PRIMARY KEY, secret VARCHAR(512), revision INT NOT NULL)')
 await pool.query('INSERT IGNORE INTO server_isbn VALUES(1,NULL,0)')
}
function key(env){
 return createHmac('sha256',env.AUTH_SECRET).update('reader:isbn:jisu:v1').digest()
}
function seal(env,value){
 const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',key(env),iv)
 const data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()])
 return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64')
}
function code(env,row){
 if(!row.secret)return env.ISBN_JISU_APPCODE?.trim()
 const data=Buffer.from(row.secret,'base64')
 const cipher=createDecipheriv('aes-256-gcm',key(env),data.subarray(0,12))
 cipher.setAuthTag(data.subarray(12,28))
 return Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString('utf8')
}
async function settings(){
 const [[row]]=await pool.query('SELECT secret,revision FROM server_isbn WHERE id=1')
 return row
}
export async function isbnEnv(env){
 try{return {...env,ISBN_JISU_APPCODE:code(env,await settings())}}
 catch{return {...env,ISBN_JISU_APPCODE:undefined}}
}
export async function adminIsbn(request,env){
 try{
  requireAdmin(await env.AUTH_RUNTIME.get().resolveActor(request))
  const view=row=>json({revision:row.revision,custom:!!row.secret,environment:!!env.ISBN_JISU_APPCODE?.trim()})
  const row=await settings()
  if(request.method==='GET')return view(row)
  if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405)
  assertOrigin(request,env)
  const input=await body(request,1024)
  if(!['test','save','clear'].includes(input?.action)||typeof input.code!=='string')fail('INVALID_INPUT')
  if(row.revision!==input.revision)fail('REVISION_CONFLICT',409)
  const value=input.code.trim()
  if(value&&!/^[A-Za-z0-9_-]{8,256}$/.test(value))fail('INVALID_INPUT')
  if(input.action==='test'){
   const result=await lookupJisu({...env,ISBN_JISU_APPCODE:value||code(env,row)},'9787506365437')
   return json({found:result.found})
  }
  if(input.action==='save'&&!value)return view(row)
  const [updated]=await pool.execute('UPDATE server_isbn SET secret=?,revision=revision+1 WHERE id=1 AND revision=?',
   [input.action==='clear'?null:seal(env,value),row.revision])
  if(!updated.affectedRows)fail('REVISION_CONFLICT',409)
  return view(await settings())
 }catch(error){return errorResponse(error)}
}
