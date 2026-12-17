import {execFileSync} from 'node:child_process'
import {createHash,randomBytes} from 'node:crypto'
import {request} from 'node:http'
import assert from 'node:assert/strict'

const random=()=>randomBytes(24).toString('hex')
const project='reader-discovery-'+random().slice(0,12)
const port=Number(process.env.READER_TEST_PORT||17849)
const secret=random(),password=random(),email='admin@outlook.com'
const env={...process.env,DB_PASSWORD:random(),AUTH_SECRET:random(),ADMIN_BOOTSTRAP_SECRET:secret,
 READER_WEB_PORT:String(port),READER_WEB_BIND:'127.0.0.1',NOTIFICATIONS_ENABLED:'0',READER_LAB_FIXTURES:'0'}
function compose(...args){
 execFileSync('docker',['compose','-p',project,'-f','selfhost/compose.yaml',...args],{env,stdio:'inherit'})
}
let id
try{
 for(const [origin,transport] of [['http://192.168.1.20:17840','lan-http'],['http://8.8.8.8:17840','public-http'],['https://reader.example.org','https']]){
  // Traffic always goes to loopback. Model the Host and Origin forwarded by a proxy.
  env.APP_ORIGIN=origin
  env.READER_ALLOW_PUBLIC_HTTP=transport==='public-http'?'1':'0'
  compose('up','-d','--wait')
  let cookie=''
  const host=new URL(origin).host
  function call(path,data,expected=200,extra={}){
   return new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port,path:'/api/'+path,method:extra.method??(data?'POST':'GET'),
     headers:{host,origin,cookie,'content-type':'application/json',...(data?{'content-length':Buffer.byteLength(JSON.stringify(data))}:{}),...extra}},res=>{
     let raw=''
     res.setEncoding('utf8')
     res.on('data',chunk=>raw+=chunk)
     res.on('end',()=>{
      try{
       assert.equal(res.statusCode,expected,req.method+' '+path+' HTTP '+res.statusCode+(res.statusCode===expected?'':' '+raw.slice(0,120)))
       const cookies=res.headers['set-cookie']||[]
       if(path==='instance')assert.equal(cookies.length,0)
       if(path==='auth/sign-in/email'&&expected===200){
        assert(cookies.some(c=>/HttpOnly/i.test(c)))
        assert.equal(cookies.some(c=>/;\s*Secure/i.test(c)),transport==='https')
       }
       if(cookies.length)cookie=cookies.map(c=>c.split(';')[0]).join('; ')
       resolve(JSON.parse(raw))
      }catch(e){reject(e)}
     })
    })
    req.on('error',reject)
    req.end(data?JSON.stringify(data):undefined)
   })
  }
  const info=await call('instance')
  assert.equal(info.transport,transport)
  assert.equal(info.warning,transport==='https'?null:'CLEARTEXT_HTTP')
  assert.equal(info.origin,origin)
  assert.equal(info.product,'reader')
  assert.equal(info.apiVersion,1)
  assert.match(info.instanceId,/^[a-f0-9-]{36}$/)
  assert.equal(info.setupRequired,!id)
  if(!id){
   id=info.instanceId
   await call('auth/setup',{email,password:'123456',newPassword:password,secret})
  }
  assert.equal(info.instanceId,id)
  assert.equal((await call('instance')).setupRequired,false)
  await call('instance',{},405)
  await call('instance',null,421,{host:'wrong.example'})
  await call('auth/register',{},403,{origin:'https://wrong.example'})
  await call('auth/sign-in/email',{email,password})
  assert.equal((await call('session')).user.email,email)
  assert.deepEqual((await call('series')).items,[])
  const mark={key:'audio:'+'a'.repeat(32),rev:0,value:{position:25,complete:false}}
  const sync=updates=>call('local/progress',{cursor:0,updates})
  const existing=(await sync([])).changes[0]
  if(existing)mark.rev=existing.rev
  const first=await sync([mark])
  assert.equal(first.results[0].accepted,true)
  assert.equal(first.changes[0].value.position,25)
  assert.equal((await sync([mark])).results[0].accepted,false)
  await call('local/progress',{cursor:0,updates:[{...mark,value:{...mark.value,url:'private'}}]},400)
  const hash=value=>createHash('sha256').update(value).digest('hex').slice(0,32)
  const base='https://dav.example.org/dav/'+transport+'/',file=base+'lesson.pdf'
  const directory={key:'catalog:'+hash(base),rev:0,value:{id:hash(base),base,title:'同步课',files:[{title:'示例',number:1,pdf:{url:file,bytes:100}}]}}
  if(transport==='https')directory.credential={username:'demo',password:random()}
  const library=(updates,cursor=0)=>call('local/library',{updates,cursor,initial:true,accountFirst:true})
  const legacy=await call('local/library',{updates:[directory],cursor:0,initial:true})
  assert.deepEqual(legacy.blocked,[directory.key])
  const created=await library([directory,{key:'pdf:'+hash(file),rev:0,value:{position:3,complete:false,pageOffset:0.5}}])
  assert.equal(created.results.length,2)
  assert.deepEqual(created.credentials,[])
  assert(!JSON.stringify(created.changes).includes('password'))
  const snapshot=await call('local/library',{directory:{},cursor:0,updates:[]})
  assert.equal(snapshot.members.find(m=>m.key===directory.key).value.base,directory.value.base)
  const [item]=(await call('series')).items
  const detail=await call('series/'+item.id)
  assert.equal(detail.chapters[0].pdf.progress.position,3)
  const chapter=detail.chapters[0]
  await call('series/chapters/'+chapter.id+'/progress',{kind:'pdf',position:7,complete:false,revision:chapter.pdf.progress.revision},200,{method:'PUT'})
  const updated=await library([],created.cursor)
  assert.equal(updated.changes.find(r=>r.key==='pdf:'+hash(file)).value.position,7)
  const stale=await library([directory])
  assert.equal(stale.results[0].accepted,false)
  await call('series/'+item.id,{mode:'all',version:item.version},200,{method:'DELETE'})
  const removed=await library([directory],created.cursor)
  assert.equal(removed.results[0].value.deleted,true)
  assert.equal((await call('series')).items.length,0)
  const url='https://example.org/'+transport+'/rss'
  await call('library/content',{kind:'newsletter',title:'同步测试',sourceUrl:url,description:null,status:'following',requestId:random()})
  const pulled=await library([])
  const source=pulled.changes.find(change=>change.key==='source:'+hash(url))
  assert.equal(source.value.title,'同步测试')
  const guid='sample-'+transport
  const article={key:'entry:'+hash(url)+':'+hash(guid),rev:0,value:{id:hash(guid),guid,url:url+'/1',title:'设备补全',content:{format:'text',value:'from phone'}}}
  const pushed=await library([article],pulled.cursor)
  assert.equal(pushed.results[0].accepted,true)
  const sourceId=pushed.results[0].value.subscription
  const web=await call('library/rss/sources/'+sourceId+'?article='+guid)
  assert.equal(web.article.content.value,'from phone')
  if(transport==='https'){
   const entries=Array.from({length:55},(_,i)=>{
    const guid='history-'+i
    return {key:'entry:'+hash(url)+':'+hash(guid),rev:0,value:{guid,url:url+'/'+guid,title:guid,publishedAt:new Date().toISOString(),content:{format:'text',value:'正文'.repeat(25000)}}}
   })
   const sent=await library(entries.map(e=>({...e,value:{...e.value,content:undefined}})))
   assert.equal(sent.results.length,55)
   const [full]=(await library([{...entries[0],rev:sent.results[0].rev}])).results
   const [short]=(await library([{...entries[0],rev:full.rev,value:{...entries[0].value,content:{format:'text',value:'摘要'}}}])).results
   assert(short.value.content.value===entries[0].value.content.value)
   const detail=await call('library/rss/sources/'+sourceId+'?article=history-0')
   assert(detail.article.content.value===entries[0].value.content.value)
   const page=await call('library/rss',{url,cacheOnly:true,summaries:true})
   assert.equal(page.items.length,50)
   assert(page.supplemented&&page.nextCursor)
   const next=await call('library/rss',{url,before:page.nextCursor,summaries:true})
   assert.equal(new Set([...page.items,...next.items].map(a=>a.id)).size,55+(next.items.some(a=>a.id===guid)||page.items.some(a=>a.id===guid)?1:0))
   assert(!next.nextCursor)
   // A second subscriber to the same URL must see only their own private history.
   const peer='rss-peer@example.test'
   await call('admin/users',{email:peer,password,name:'Peer'},201)
   await call('auth/sign-out',{})
   cookie=''
   await call('auth/sign-in/email',{email:peer,password})
   await call('library/content',{kind:'newsletter',title:'Peer',sourceUrl:url,description:null,status:'following',requestId:random()})
   const peerSync=await library([])
   assert(!peerSync.changes.some(change=>change.key.startsWith('entry:')))
   const [mine]=(await library([{...article,value:{...article.value,publishedAt:new Date().toISOString(),content:{format:'text',value:'peer only'}}}])).results
   assert(mine.accepted)
   const own=await call('library/rss',{url,cacheOnly:true,summaries:true})
   assert.deepEqual(own.items.map(a=>a.id),[guid])
   await call('library/rss/sources/'+mine.value.subscription+'?article=history-0',null,404)
   await call('auth/sign-out',{})
   cookie=''
   await call('auth/sign-in/email',{email,password})
   assert.equal((await call('library/rss/sources/'+sourceId+'?article='+guid)).article.content.value,'from phone')
  }
  const selection={ids:[sourceId]}
  const preview=await call('library/rss/delete/preview',{selection})
  await call('library/rss/delete',{selection,token:preview.token,keep:false,requestId:random()})
  const replay=await library([{key:source.key,rev:source.rev,value:source.value}],pushed.cursor)
  assert.equal(replay.results[0].value.deleted,true)
  assert.equal(replay.results[0].accepted,false)
  const androidUrl=url+'-mobile',mobile={key:'source:'+hash(androidUrl),rev:0,value:{id:hash(androidUrl),title:'手机订阅',group:'技术',url:androidUrl,paused:true}}
  const saved=(await library([mobile])).results[0]
  assert.equal(saved.accepted,true)
  const webList=()=>call('library/content?kind=newsletter&page=1')
  assert(JSON.stringify(await webList()).includes(androidUrl))
  const other='second-'+transport+'@example.test'
  await call('admin/users',{email:other,password,name:'Second'},201)
  await call('auth/sign-out',{})
  cookie=''
  await call('auth/sign-in/email',{email:other,password})
  assert.deepEqual((await call('local/library',{directory:{},cursor:0,updates:[]})).members,[])
  assert.deepEqual((await library([{key:mobile.key,rev:saved.rev,value:{deleted:true}}])).blocked,[mobile.key])
  await call('auth/sign-out',{})
  cookie=''
  await call('auth/sign-in/email',{email,password})
  assert(JSON.stringify(await webList()).includes(androidUrl))
  const erased=(await library([{key:mobile.key,rev:saved.rev,value:{deleted:true}}])).results[0]
  assert.equal(erased.accepted,true)
  assert.equal(erased.value.deleted,true)
  assert(!JSON.stringify(await webList()).includes(androidUrl))
  for(const rev of [saved.rev,0]){
   const offline=(await library([{...mobile,rev}])).results[0]
   assert.equal(offline.accepted,false)
   assert.equal(offline.value.deleted,true)
  }
  assert(!JSON.stringify(await webList()).includes(androidUrl))
  await call('auth/sign-out',{})
  await call('local/library',{updates:[],cursor:0},401)
  await call('local/progress',{cursor:0,updates:[]},401)
  console.log(transport,'discovery, origin checks, email login, cookie, session, series and logout OK')
 }
}finally{
 compose('down','--volumes')
}
