import {readFileSync,writeFileSync,appendFileSync} from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
const {tables,logins}=JSON.parse(readFileSync('/probe/sample.json'))
const origin='http://web',deviceId=randomUUID()
const {book_id:bookId,sha256:hash,id}=tables.reader_uploads[0]
const scope={bookId,hash}
const state='reader/state?'+new URLSearchParams(scope)
const start=Date.now(),duration=Number(process.env.DURATION_MINUTES)*60000
assert.ok(duration>=60000&&duration<=86400000)
const end=start+duration
const summary={start:new Date(start),end:new Date(end),cycles:0,failed:0,maxGap:0,requests:0,maxLatency:0,rss:0,saved:0}
const log=()=>writeFileSync('/results/status.json',JSON.stringify({...summary,updated:new Date()},null,2))
function client({email,password}){
 let cookie=''
 return async function api(path,data,status=200,method=data?'POST':'GET'){
  if(!cookie&&path!=='auth/sign-in/email')await api('auth/sign-in/email',{email,password})
  const t=Date.now()
  const r=await fetch(origin+'/api/'+path,{headers:{origin:'http://localhost:17840',cookie,'content-type':'application/json'},method,body:data?JSON.stringify(data):undefined,redirect:'error',signal:AbortSignal.timeout(12000)})
  summary.requests++
  if(r.status===401)cookie=''
  if(r.status!==status)throw Error(path.split('?')[0]+' HTTP '+r.status)
  if(r.headers.has('set-cookie'))cookie=r.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ')
  const body=r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer())
  summary.maxLatency=Math.max(summary.maxLatency,Date.now()-t)
  return body
 }
}
const api=client(logins[0]),other=client(logins[1])
const base='library/rss',url='https://reader-feed.example.org/soak',path=base+'/feishu'
async function setup(){
 const sources=Array.from({length:6},(_,i)=>'<outline text="Soak '+i+'" type="rss" xmlUrl="'+(i?url+'/'+i:url)+'"/>')
 const opml='<opml version="2.0"><body>'+sources.join('')+'</body></opml>'
 await api(base+'/opml',{opml,keepGroups:true})
 const settings=await api(path)
 const time=new Date(start+8*3600000+120000).toISOString().slice(11,16)
 const cfg=await api(path,{time,timezone:'Asia/Shanghai',enabled:true,revision:settings.revision,webhook:'https://open.feishu.cn/open-apis/bot/v2/hook/reader-local-fixture',secret:'lab'},200,'PATCH')
 summary.due=cfg.nextRunAt
}
async function read(){
 const current=(await api(state)).progress
 const value={...current.value,progress:0.1+(summary.cycles%80)/100}
 await api('reader/sync',{scope,operations:[{opId:randomUUID(),deviceId,kind:'progress',baseRevision:current.revision,value}]})
 const next=(await api(state)).progress
 assert.equal(next.revision,current.revision+1)
 assert.equal(next.value.progress,value.progress)
 summary.saved++
 const file=await api('reader/uploads/'+id+'/content')
 assert.equal(createHash('sha256').update(file).digest('hex'),hash)
}
async function rss(){
 const page=await api(base,{url,refresh:true,summaries:true})
 assert.ok(!page.stale&&page.items.length===50)
 assert.equal((await api(base,{url,before:page.nextCursor})).items.length,6)
 summary.rss++
 if(summary.cycles%10===0){
  const result=await api('rpc',{method:'my_personal_shelf',args:{p_page:1,p_query:''}})
  summary.books=result.data.total
  assert.ok(summary.books>=130)
 }
 const {lastRun}=await api(path)
 if(lastRun?.finishedAt>=start)summary.digest=lastRun
}
async function cycle(){
 const results=await Promise.allSettled([read(),rss(),other(state,undefined,404),other(base,{url:'https://openai.com/news/rss.xml',cacheOnly:true,summaries:true}).then(p=>assert.ok(p.items.length))])
 for(const r of results)if(r.status==='rejected')throw r.reason
}
log()
try{
 await setup()
 let prev=start
 while(Date.now()<end){
  const now=Date.now()
  summary.maxGap=Math.max(summary.maxGap,now-prev)
  prev=now
  try{await cycle()}catch(e){
   summary.failed++
   console.error('cycle',summary.cycles,e.name,e.code||e.message.slice(0,90))
  }
  summary.cycles++
  log()
  appendFileSync('/results/metrics.jsonl',JSON.stringify({at:now,ms:Date.now()-now,...summary})+'\n')
  await wait(Math.max(0,Math.min(end,now+60000)-Date.now()))
 }
 summary.maxGap=Math.max(summary.maxGap,Date.now()-prev)
 const digest=summary.digest
 summary.passed=!summary.failed&&summary.maxGap<90000&&summary.cycles>=Math.floor(duration/60000)&&
  (duration<240000||digest?.status==='sent'&&digest.failed===0&&digest.sources>=40)
 if(!summary.passed)process.exitCode=1
}finally{
 summary.finished=new Date()
 if(summary.passed===undefined)summary.passed=false
 log()
 console.log(summary)
}
