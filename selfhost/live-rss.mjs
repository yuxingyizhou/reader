import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
const {email,password,id}=JSON.parse(readFileSync('selfhost/sample/test.json','utf8')).logins[1]
const origin='http://localhost:17840'
let cookie=''
async function api(path,data,method=data?'POST':'GET'){
 const r=await fetch(origin+'/api/'+path,{method,headers:{origin,cookie,'content-type':'application/json'},body:data?JSON.stringify(data):undefined,redirect:'error'})
 if(r.headers.has('set-cookie'))cookie=r.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ')
 const result=await r.json()
 if(!r.ok)throw Error(path+' '+r.status+' '+result.error?.code)
 return result
}
await api('auth/sign-in/email',{email,password})
assert.equal((await api('session')).user.id,id)
const base='library/rss'
const urls=["https://www.johndcook.com/blog/feed/","https://openai.com/news/rss.xml","https://eli.thegreenplace.net/feeds/all.atom.xml","https://blog.cloudflare.com/rss/"]
if(process.argv.includes('--verify-restored')){
 const {lastRun,enabled}=await api(base+'/feishu')
 assert.equal(lastRun?.status,'sent')
 assert.equal(enabled,false)
 const {days}=await api(base+'/settings')
 try{
 if(days!==null)await api(base+'/settings',{days:null},'PATCH')
 for(const url of urls){
  const ids=new Set()
  let before
  do{
   const page=await api(base,{url,cacheOnly:true,summaries:true,before})
   assert.ok(Date.parse(page.fetchedAt)<=lastRun.finishedAt,'Unexpected fetch during recovery check')
   for(const item of page.items){
    assert.ok(!ids.has(item.id))
    ids.add(item.id)
   }
   before=page.nextCursor
  }while(before)
  assert.ok(ids.size)
  console.log('Recovered',new URL(url).hostname,ids.size)
 }
 }finally{
  if(days!==null)await api(base+'/settings',{days},'PATCH')
 }
 process.exit(0)
}
const before=new Map()
for(const url of urls){
 try{
  const page=await api(base,{url,refresh:true,summaries:true})
  assert.ok(!page.stale&&page.items.length>0)
  const cached=await api(base,{url,cacheOnly:true,summaries:true})
  assert.deepEqual(cached,page)
  before.set(url,page.fetchedAt)
  console.log(new URL(url).hostname,page.items.length,page.fetchedAt)
 }catch(e){console.error(new URL(url).hostname,e.message.slice(0,100))}
}
assert.equal(before.size,urls.length)
const opml='<opml version="2.0"><body><outline text="公开订阅测试">'+urls.map(url=>'<outline type="rss" text="'+new URL(url).hostname+'" xmlUrl="'+url+'"/>').join('')+'</outline></body></opml>'
console.log('Added',(await api(base+'/opml',{opml,keepGroups:true})).added)
if(process.argv.includes('--schedule')){
 const path=base+'/feishu'
 const settings=await api(path)
 assert.ok(!settings.configured&&!settings.enabled,'Refusing to replace existing binding')
 const timezone='Asia/Shanghai'
 const time=new Date(Date.now()+8*3600000+75000).toISOString().slice(11,16)
 const cfg=await api(path,{time,timezone,enabled:true,revision:settings.revision,webhook:'https://open.feishu.cn/open-apis/bot/v2/hook/reader-local-fixture',secret:'lab'},'PATCH')
 let revision=cfg.revision
 console.log('Due',time,timezone)
 try{
  assert.ok(cfg.nextRunAt-Date.now()<90000,'Already ran today')
  let run
  while(Date.now()<cfg.nextRunAt+110000){
   await sleep(4000)
   run=(await api(path)).lastRun
   if(run?.finishedAt>=cfg.nextRunAt)break
  }
  console.log(run)
  assert.equal(run?.status,'sent')
  assert.equal(run.failed,0)
  assert.equal(run.sources,urls.length)
  for(const url of urls){
   const page=await api(base,{url,cacheOnly:true,summaries:true})
   assert.ok(Date.parse(page.fetchedAt)>Date.parse(before.get(url)))
  }
  console.log('All archives refreshed by timer')
  const later=new Date(Date.now()+8*3600000+120000).toISOString().slice(11,16)
  const moved=await api(path,{time:later,timezone,enabled:true,revision:cfg.revision},'PATCH')
  revision=moved.revision
  assert.ok(moved.nextRunAt>Date.now()+23*3600000)
  console.log('Same-day reschedule suppressed')
 }finally{
  const current=await api(path)
  if(current.revision===revision)await api(path,{time:settings.time,timezone:settings.timezone,enabled:false,revision:current.revision,disconnect:true},'PATCH')
 }
}
