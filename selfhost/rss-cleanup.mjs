import {pool,transaction} from './db.mjs'
import {digest} from './files.mjs'
import {entryKey,markKey} from './device-sync.mjs'
import {assertOrigin,body} from '../src/server/cloudflare/security.ts'
import {json,errorResponse,fail} from '../src/server/cloudflare/errors.ts'

const day=86400000,deleted=JSON.stringify({deleted:true})
const valid=v=>[30,90,180].includes(v?.days)&&typeof v.articles==='boolean'&&typeof v.history==='boolean'&&(v.articles||v.history)
async function lock(c,owner){
 await c.execute('SELECT id FROM user WHERE id=? FOR UPDATE',[owner])
}
async function preferences(c,owner){
 const [[r]]=await c.execute('SELECT * FROM rss_retention WHERE owner_id=?',[owner])
 return {days:r?.keep_days??30,articles:r?!!r.articles:true,history:!!r?.history,auto:!!r}
}

// Read state is private; shared feed rows and saved items must never be deleted here.
export async function clean(c,owner,options,commit=false,automatic=false){
 if(!valid(options))fail('INVALID_INPUT')
 const {days,articles,history}=options,cutoff=Date.now()-days*day
 const [saved]=await c.execute("SELECT source_url FROM library_content_items WHERE owner_id=? AND kind='article'",[owner])
 const protectedUrls=new Set(saved.map(r=>r.source_url))
 const [states]=await c.execute(`SELECT s.subscription_id,s.article_id,s.read_at,s.opened_at,s.updated_at,
  JSON_UNQUOTE(JSON_EXTRACT(s.article_json,'$.url')) url,
  JSON_UNQUOTE(JSON_EXTRACT(s.article_json,'$.publishedAt')) published,c.source_url,
  OCTET_LENGTH(s.article_json) bytes
  FROM library_rss_article_state s JOIN library_content_items c ON c.id=s.subscription_id
  WHERE c.owner_id=? AND c.kind='newsletter' AND c.source_url IS NOT NULL AND s.starred=0
  AND s.read_at<? AND COALESCE(s.opened_at,0)<? AND s.updated_at<?
  ORDER BY s.subscription_id,s.article_hash`+(commit?' FOR UPDATE':''),[owner,cutoff,cutoff,cutoff])
 const candidates=[]
 for(const s of states){
  if(protectedUrls.has(s.url)||Date.parse(s.published)>=cutoff)continue
  const key=entryKey(digest(s.source_url).slice(0,32),s.article_id)
  candidates.push({...s,key})
 }
 const docs=new Map()
 for(let i=0;i<candidates.length;i+=300){
  const [rows]=await c.query(`SELECT d.doc_key,d.seq,OCTET_LENGTH(d.payload) bytes,d.payload=? gone,
   IF(b.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM rss_articles a WHERE a.rss_body_id=b.id)
    AND NOT EXISTS(SELECT 1 FROM device_documents x WHERE x.rss_body_id=b.id AND x.seq<>d.seq),OCTET_LENGTH(b.packed),0) exclusive_bytes
   FROM device_documents d LEFT JOIN rss_bodies b ON d.rss_body_id=b.id
   WHERE d.owner_id=? AND d.doc_key IN (?)`,[deleted,owner,candidates.slice(i,i+300).map(r=>r.key)])
  for(const r of rows)docs.set(r.doc_key,r)
 }
 const items=candidates.filter(s=>history||!docs.get(s.key)?.gone)
 const result={articles:0,history:0,bytes:0,token:digest(JSON.stringify([owner,days,articles,history,items.map(s=>[s.key,s.read_at,s.opened_at,s.updated_at,docs.get(s.key)?.seq])]))}
 if(commit&&!automatic&&options.token!==result.token)fail('VERSION_CONFLICT',409)
 const replace=async(key,value)=>c.execute('REPLACE INTO device_documents(owner_id,doc_key,payload,stamp) VALUES(?,?,?,?)',[owner,key,value,digest(value)])
 for(const s of items){
  const d=docs.get(s.key),remove=articles&&!d?.gone
  const args=[s.subscription_id,s.article_id]
  if(history&&commit){
   const mark=markKey(s.key)
   const [legacy]=await c.execute('DELETE FROM device_progress WHERE owner_id=? AND media_key=?',[owner,mark])
   if(legacy.affectedRows)await c.execute('INSERT INTO device_progress(owner_id,media_key,payload) VALUES(?,?,?)',[owner,mark,JSON.stringify({read:false,starred:false})])
  }
  if(remove){
   result.articles++
   result.bytes+=Number(d?.exclusive_bytes||0)+Number(d?.bytes||0)-deleted.length
   if(commit)await replace(s.key,deleted)
  }
  if(history){
   result.history++
   if(remove||d?.gone){
    result.bytes+=Number(s.bytes)
    if(commit){
     await c.execute('DELETE FROM library_rss_article_state WHERE subscription_id=? AND article_id=?',args)
     await replace(markKey(s.key),deleted)
    }
   }else if(commit){
    // A history-only reset must allow a later genuine read with the new revision.
    await c.execute('UPDATE library_rss_article_state SET read_at=NULL,opened_at=NULL WHERE subscription_id=? AND article_id=?',args)
    await replace(markKey(s.key),JSON.stringify({read:false,starred:false}))
   }
  }else if(remove){
   const minimal=JSON.stringify({id:s.article_id})
   result.bytes+=Number(s.bytes)-Buffer.byteLength(minimal)
   if(commit)await c.execute('UPDATE library_rss_article_state SET article_json=? WHERE subscription_id=? AND article_id=?',[minimal,...args])
  }
 }
 result.bytes=Math.max(0,result.bytes)
 return result
}

export async function rssCleanup(request,env){
 try{
  const actor=await env.AUTH_RUNTIME.get().resolveActor(request)
  if(!actor||actor.isAnonymous)fail('UNAUTHORIZED',401)
  const owner=actor.userId
  if(request.method==='GET')return json(await preferences(pool,owner))
  if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405)
  assertOrigin(request,env)
  const input=await body(request,2048)
  if(!valid(input)||!['preview','clean','settings'].includes(input.action))fail('INVALID_INPUT')
  return json(await transaction(async c=>{
   await lock(c,owner)
   if(input.action!=='settings')return clean(c,owner,input,input.action==='clean')
   if(typeof input.auto!=='boolean')fail('INVALID_INPUT')
   if(input.auto)await c.execute('REPLACE INTO rss_retention(owner_id,keep_days,articles,history,next_run) VALUES(?,?,?,?,?)',
    [owner,input.days,+input.articles,+input.history,Date.now()+day])
   else await c.execute('DELETE FROM rss_retention WHERE owner_id=?',[owner])
   return preferences(c,owner)
  }))
 }catch(e){return errorResponse(e)}
}
export async function dailyCleanup(){
 const [due]=await pool.execute('SELECT owner_id FROM rss_retention WHERE next_run<=? ORDER BY next_run LIMIT 10',[Date.now()])
 for(const {owner_id:owner} of due)await transaction(async c=>{
  await lock(c,owner)
  const [r]=await c.execute('UPDATE rss_retention SET next_run=? WHERE owner_id=? AND next_run<=?',[Date.now()+day,owner,Date.now()])
  if(r.affectedRows)await clean(c,owner,await preferences(c,owner),true,true)
 })
}
