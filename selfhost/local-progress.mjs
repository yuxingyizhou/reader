import {transaction} from './db.mjs'
import {assertOrigin,body} from '../src/server/cloudflare/security.ts'
import {fail,json,errorResponse} from '../src/server/cloudflare/errors.ts'

function valid({key,rev,value}){
 if(typeof key!=='string'||!/^(rss|audio|pdf):[0-9a-f]{32}$/.test(key)||!Number.isSafeInteger(rev)||rev<0||!value)return false
 if(key.startsWith('rss:'))return typeof value.read==='boolean'&&typeof value.starred==='boolean'&&Object.keys(value).length===2
 return Object.keys(value).every(k=>['position','complete','pageOffset'].includes(k))&&
  typeof value.complete==='boolean'&&Number.isFinite(value.position)&&value.position>=0&&value.position<=1e10&&
  (value.pageOffset===undefined||Number.isFinite(value.pageOffset)&&value.pageOffset>=0&&value.pageOffset<=1)
}

export async function localProgress(request,env){
 try{
  if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405)
  assertOrigin(request,env)
  const actor=await env.AUTH_RUNTIME.get().resolveActor(request)
  if(!actor||actor.isAnonymous)fail('UNAUTHORIZED',401)
  const owner=actor.userId
  const {cursor,updates}=await body(request,32768)??{}
  if(!Number.isSafeInteger(cursor)||cursor<0||!Array.isArray(updates)||updates.length>64||
   !updates.every(v=>v&&valid(v)))fail('INVALID_INPUT')
  const response=await transaction(async c=>{
   // Serialize writes per owner so a later sequence never commits before an earlier one.
   await c.execute('SELECT id FROM user WHERE id=? FOR UPDATE',[owner])
   const results=[]
   for(const {key,rev,value} of updates){
    const [[old]]=await c.execute('SELECT seq,payload FROM device_progress WHERE owner_id=? AND media_key=?',[owner,key])
    if((old?.seq??0)!==rev){
     if(!old)fail('INVALID_REVISION',409)
     results.push({key,rev:old.seq,value:JSON.parse(old.payload),accepted:false})
    }else{
     const [result]=await c.execute('REPLACE INTO device_progress(owner_id,media_key,payload) VALUES(?,?,?)',[owner,key,JSON.stringify(value)])
     results.push({key,rev:result.insertId,value,accepted:true})
    }
   }
   const [rows]=await c.execute('SELECT seq,media_key,payload FROM device_progress WHERE owner_id=? AND seq>? ORDER BY seq LIMIT 129',[owner,cursor])
   const changes=rows.slice(0,128).map(r=>({key:r.media_key,rev:r.seq,value:JSON.parse(r.payload)}))
   return {results,changes,cursor:changes.at(-1)?.rev??cursor,more:rows.length>128}
  })
  return json(response)
 }catch(error){return errorResponse(error)}
}
