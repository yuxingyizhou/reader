import {rssUsage} from './rss-storage.mjs'
import {pool} from './db.mjs'
import {createConnection} from 'node:net'
import {requireAdmin} from '../src/server/cloudflare/auth/auth-guard.ts'
import {assertOrigin,body} from '../src/server/cloudflare/security.ts'
import {json,errorResponse,fail} from '../src/server/cloudflare/errors.ts'

function exchange(message){
 return new Promise((resolve,reject)=>{
  const socket=createConnection('/run/reader-updater/control.sock')
  let text=''
  socket.setTimeout(['storage','cleanup'].includes(message.action)?55000:4000,()=>socket.destroy(Error('timeout')))
  socket.on('connect',()=>socket.write(JSON.stringify(message)+'\n'))
  socket.on('error',reject)
  socket.on('data',chunk=>{
   text+=chunk
   if(text.length>1048576)socket.destroy(Error('oversize'))
  })
  socket.on('end',()=>{
   try{resolve(JSON.parse(text))}catch(error){reject(error)}
  })
 })
}

export async function adminUpdates(request,env){
 try{
  requireAdmin(await env.AUTH_RUNTIME.get().resolveActor(request))
  let message={action:'status'}
  if(request.method==='POST'){
   assertOrigin(request,env)
   message=await body(request,1024)
   if(!['storage','cleanup','retention','check','settings','install','rollback'].includes(message?.action))fail('INVALID_INPUT')
  }else if(request.method!=='GET')fail('METHOD_NOT_ALLOWED',405)
  const result=await exchange(message).catch(()=>null)
  if(!result){
   if(request.method==='GET')return json({enabled:false})
   fail('SERVICE_UNAVAILABLE',503)
  }
  if(message.action==='storage'&&!result.error)result.rss=await rssUsage(pool)
  return json(result,result.error?409:200)
 }catch(error){return errorResponse(error)}
}
