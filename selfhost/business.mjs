import WebSocket from 'ws'
import {chromium} from 'playwright'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
const origin='http://localhost:17840'
const {logins,tables}=JSON.parse(readFileSync('selfhost/sample/test.json','utf8'))
const entry=tables.shelf_entries[0].id
async function account({email,password}){
 let cookie=''
 async function api(path,data,method=data?'POST':'GET',status=200,extra={}){
  const r=await fetch(origin+'/api/'+path,{method,headers:{origin,cookie,'content-type':'application/json',...extra},body:data?JSON.stringify(data):undefined})
  if(r.status!==status)throw Error(method+' '+path+' '+r.status+' '+(await r.text()).slice(0,140))
  if(r.headers.has('set-cookie'))cookie=r.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ')
  return r.headers.get('content-type')?.includes('json')?r.json():r.arrayBuffer()
 }
 await api('auth/sign-in/email',{email,password})
 api.connect=room=>new WebSocket('ws://localhost:17840/api/ws/rooms/'+room,{headers:{origin,cookie}})
 return api
}
const api=await account(logins[0]),other=await account(logins[1])
const cases=[]
function test(label,fn){cases.push([label,fn])}
for(const path of ['overview','export','reading/annual?year=2026','organizer/settings','organizer/activity','organizer/books','rss/feishu','rss/groups','content','publications'])test(path,()=>api('library/'+path))
test('profile and book details',async()=>{
 const p=await api('library/profile')
 await api('library/profile',{expectedRevision:p.revision,displayTitle:'隔离书库',bio:'试读',links:[]},'PATCH')
 const path='library/entries/'+entry+'/details'
 const d=await api(path)
 await api(path,{expectedRevision:d.revision,rating:5,category:'文学',tags:['小说']},'PATCH')
 assert.equal((await api(path)).rating,5)
 await api(path,{expectedRevision:d.revision,rating:1},'PATCH',409)
})
test('article CRUD',async()=>{
 const a=await api('library/content',{kind:'article',title:randomUUID(),requestId:randomUUID()})
 await api('library/content/'+a.id,{expectedRevision:1,status:'read'},'PATCH')
 await api('library/content/'+a.id,{expectedRevision:2},'DELETE')
})
test('public library and revoke',async()=>{
 const path='library/publications',previous=await api(path)
 const p=await api(path,{entryIds:[entry],contentIds:[],fields:['rating'],includeProfile:true,expectedRevision:previous?.revision||0,confirmed:true})
 const read='public/library/'+p.slug
 assert.equal((await other(read)).books.length,1)
 await api(path,{expectedRevision:p.revision},'DELETE')
 await other(read,null,'GET',404)
})
test('RSS import history mark delete retain',async()=>{
 const base='library/rss',url='https://reader-feed.example.org/'+randomUUID(),group=randomUUID()
 const input={opml:'<opml version="2.0"><body><outline text="'+group+'"><outline text="测试源" type="rss" xmlUrl="'+url+'"/></outline></body></opml>',keepGroups:true}
 await api(base+'/settings',{days:null},'PATCH')
 assert.equal((await api(base+'/opml',input)).added,1)
 assert.equal((await api(base+'/opml',input)).added,0)
 assert.ok((await api(base+'/groups')).some(g=>g.name===group))
 const source=(await api('library/content?kind=newsletter&category='+group)).items[0]
 const page=await api(base,{url})
 assert.equal(page.items.length,50)
 assert.equal((await api(base,{url,before:page.nextCursor})).items.length,6)
 const article=page.items[0],path=base+'/sources/'+source.id
 assert.ok(article.content)
 await api(path,{article,starred:true,opened:true},'PATCH')
 await api(path,{article:{...article,content:undefined},read:true},'PATCH')
 const saved=await api(base+'/saved?mode=starred')
 assert.ok(saved.items.some(i=>i.sourceId===source.id))
 const selection={group},preview=await api(base+'/delete/preview',{selection})
 assert.equal((await api(base+'/delete',{selection,token:preview.token,keep:true,requestId:randomUUID()})).kept,1)
 assert.ok((await api(path+'?article='+encodeURIComponent(article.id))).article.content)
})
test('OpenList preview import range progress',async()=>{
 const p=await api('series/preview',{origin:'https://dav.reader.test',username:'sample',password:'fixture',folder:'/demo'})
 const {id}=await api('series/import',{previewId:p.id,title:'测试课',author:'测试',choices:{}})
 const ch=(await api('series/'+id)).chapters[0]
 for(const kind of ['pdf','audio']){
  const path='series/chapters/'+ch.id
  const sample=await api(path+'/media/'+kind,null,'GET',206,{range:'bytes=0-9'})
  assert.equal(sample.byteLength,10)
  if(kind==='pdf'){
   const retry=await api(path+'/media/pdf',null,'GET',200,{range:'bytes=0-9',accept:'application/vnd.reader.chunk+json'})
   assert.deepEqual(Buffer.from(retry.data,'base64'),Buffer.from(sample))
  }
  const update={kind,position:kind==='pdf'?1:3,complete:false,revision:ch[kind].progress.revision}
  await api(path+'/progress',update,'PUT')
  await api(path+'/progress',update,'PUT',409)
  assert.equal((await api('series/'+id)).chapters[0][kind].progress.position,update.position)
 }
 await other('series/'+id,null,'GET',404)
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL==='headless-shell'?undefined:process.env.BROWSER_CHANNEL||'msedge',headless:true})
 try{
  const page=await browser.newPage()
  page.setDefaultTimeout(12000)
  const {email,password}=logins[0]
  const login=await page.request.post(origin+'/api/auth/sign-in/email',{headers:{origin},data:{email,password}})
  assert.ok(login.ok())
  if(process.env.READER_TEST_MEDIA_RELAY==='1'){
   console.log('Using Playwright HTTP transport for localhost media requests')
   await page.route(origin+'/api/series/chapters/*/media/*',async route=>{
    const response=await route.fetch({maxRedirects:0})
    assert.equal(response.status(),206)
    await route.fulfill({response})
   })
  }
  page.on('pageerror',e=>console.log(e.message.slice(0,120)))
  await page.goto(origin+'/series/?series='+id+'&chapter='+ch.id)
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('canvas')).some(canvas=>{
   if(canvas.width<100||canvas.height<100)return false
   const ctx=canvas.getContext('2d')
   const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data
   return pixels.some((v,i)=>i%4===0&&v<100&&pixels[i+3]>200)
  }))
  await page.locator('aside[aria-label="专栏播放器"] button').first().click()
  await page.waitForFunction(()=>{const a=document.querySelector('audio[data-series-audio]');return a&&!a.paused&&a.currentTime>3.2})
  await page.getByRole('button',{name:'暂停专栏'}).click()
  console.log('PASS browser rendered PDF and played MP3')
 }finally{await browser.close()}
})
const rpc=async(client,method,args={})=>(await client('rpc',{method,args})).data
test('shelf create, search, hide, restore, delete',async()=>{
 const title='手工书'+randomUUID()
 const row=await rpc(api,'add_shelf_entry',{p_metadata:{title,author:'测试作者'},p_status:'want'})
 const find=()=>rpc(api,'my_personal_shelf',{p_query:title})
 assert.equal((await find()).total,1)
 await rpc(api,'hide_shelf_entry',{p_entry_id:row.id})
 assert.equal((await find()).total,0)
 await rpc(api,'restore_shelf_entry',{p_entry_id:row.id})
 await rpc(api,'delete_shelf_entries',{p_entry_ids:[row.id]})
 assert.equal((await find()).total,0)
})
test('shelf bulk import, idempotency and delete',async()=>{
 const p_rows=[1,2].map(n=>{
  const rowId=randomUUID()
  return {candidate:{rowId,title:'导入'+n+rowId,author:'测试',provider:'goodreads',externalId:rowId,sourcePrivate:false},choice:{rowId,status:'want',action:'new'}}
 })
 const args={p_request_id:randomUUID(),p_rows}
 const result=await rpc(api,'import_shelf_batch',args)
 assert.equal(result.added,2)
 assert.deepEqual(await rpc(api,'import_shelf_batch',args),result)
 await rpc(api,'delete_shelf_entries',{p_entry_ids:result.items.map(i=>i.id)})
 assert.equal((await rpc(api,'import_shelf_batch',args)).items.length,0)
})
test('Feishu signed card local sink',async()=>{
 const path='library/rss/feishu'
 const previous=await api(path)
 const saved=await api(path,{time:'13:05',timezone:'Asia/Shanghai',enabled:false,revision:previous.revision,webhook:'https://open.feishu.cn/open-apis/bot/v2/hook/reader-local-fixture',secret:'lab'},'PATCH')
 assert.equal(saved.configured,true)
 if(!previous.configured)assert.ok((await api(path+'/test',{})).ok)
 else console.log('SKIP sending test card for an existing binding')
})
test('room two accounts and WebSocket',async()=>{
 const room='00000000-0000-4000-8000-000000000001'
 for(const user of [api,other])await rpc(user,'bootstrap_profile')
 const book=await rpc(api,'add_book',{p_title:'阅读演练',p_author:'作者'})
 const join=user=>rpc(user,'join_book_session',{p_room_id:room,p_book_id:book.id,p_client_id:randomUUID(),p_takeover:true})
 const first=await join(api),socket=api.connect(room)
 try{
  await once(socket,'open',{signal:AbortSignal.timeout(4000)})
  const event=once(socket,'message',{signal:AbortSignal.timeout(5000)})
  const [second]=await Promise.all([join(other),event])
  assert.equal((await rpc(api,'book_room_snapshot',{p_room_id:room})).room.occupied,2)
  for(const [client,{visit}] of [[other,second],[api,first]])await rpc(client,'finish_book_session',{p_visit_id:visit.id,p_epoch:visit.epoch,p_seq:visit.seq+1,p_body:'',p_activity:false})
 }finally{socket.close()}
})
for(const [label,fn] of cases){
 try{await fn();console.log('PASS',label)}catch(e){console.error('FAIL',label,e.message,e.stack.split('\n').find(line=>line.includes('business.mjs:')&&!line.includes('at api')));process.exitCode=1}
}
