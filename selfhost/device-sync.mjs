import {compactSnapshot,documents,archive as archiveSql,documentValue,unpack,pack} from './rss-storage.mjs'
import {betterContent} from './rss-body.mjs'
import {shelfIdentity} from '../src/server/cloudflare/shelf/shelf-store.ts'
import {validateReaderSync} from '../src/server/cloudflare/reader/reader-state-validation.ts'
import {randomUUID} from 'node:crypto'
import {pool,transaction} from './db.mjs'
import {digest} from './files.mjs'
import {assertOrigin,body} from '../src/server/cloudflare/security.ts'
import {fail,json,errorResponse} from '../src/server/cloudflare/errors.ts'
import {feedUrl} from '../src/server/cloudflare/library/rss/rss.ts'
import {seriesFolder} from '../src/server/cloudflare/series/openlist.ts'

const hash=s=>digest(s).slice(0,32)
const text=(s,n)=>typeof s==='string'&&s.trim()&&s.length<=n
const dav=(origin,path)=>origin+'/dav'+path.split('/').map(encodeURIComponent).join('/')
const deleted={deleted:true}
const rows=async(c,q,...args)=>(await c.execute(q,args))[0]
export const entryKey=(id,guid)=>'entry:'+id+':'+hash(guid)
export const markKey=key=>'rss:'+hash(key.slice(6))
const live='SELECT * FROM library_content_items WHERE owner_id=? AND kind=\'newsletter\' AND source_url IS NOT NULL'

// Mobile contributions stay in the owner's namespace and never enter the shared feed cache.
function webArticle(raw,limit=40000){
 const {guid,subscription,fromDevice,...article}=raw
 article.id=guid
 if(article.content?.value.length>limit)article.content={...article.content,value:article.content.value.slice(0,limit),truncated:true}
 return article
}

export async function personalArticle(owner,source,url,guid){
 const [r]=await rows(pool,documents+'WHERE owner_id=? AND doc_key=?',owner,entryKey(hash(url),guid))
 if(!r)return null
 const raw=documentValue(r)
 if(raw.deleted)fail("NOT_FOUND",404)
 return raw.subscription===source&&raw.guid===guid?webArticle(raw,180000):null
}

// The private tail has its own cursor below the shared archive's undated timestamp.
const privateCursor=-8640000000000002,offlineCursor=privateCursor-1
export async function personalFeed(owner,url,options,load){
 const [source]=await rows(pool,live+' AND source_url=?',owner,url)
 if(!source)return load()
 const offline=options.before?.[0]===offlineCursor
 const tail=offline||options.before?.[0]===privateCursor
 let feed={url,title:source.title,description:'',siteUrl:null,items:[],fetchedAt:new Date().toISOString()}
 let failure
 if(!tail)try{feed=await load()}catch(e){
  if(!['RSS_TIMEOUT','RSS_SOURCE_GONE','RSS_UPSTREAM_FAILED','RSS_UPSTREAM_BLOCKED','RSS_UNAVAILABLE','RSS_FETCH_FAILED','RSS_INVALID_FEED','RSS_SOURCE_UNAVAILABLE'].includes(e.code))throw e
  failure=e
  feed.stale=true
 }
 if(feed.items.length){
  const keys=feed.items.map(item=>entryKey(hash(url),item.id))
  const [removed]=await pool.query("SELECT doc_key FROM device_documents WHERE owner_id=? AND doc_key IN (?) AND payload=?", [owner,keys,JSON.stringify(deleted)])
  const hidden=new Set(removed.map(r=>r.doc_key))
  feed={...feed,items:feed.items.filter((_,i)=>!hidden.has(keys[i]))}
 }
 if(feed.nextCursor)return feed
 const prefix='entry:'+hash(url)+':'
 const args=[owner,prefix+'%',source.id]
 let filter="owner_id=? AND doc_key LIKE ? AND CAST(JSON_UNQUOTE(JSON_EXTRACT(payload,'$.subscription')) AS BINARY)=?"
 if(tail){filter+=' AND seq<?';args.push(options.before[1])}
 if(options.dates){
  filter+=" AND CAST(JSON_UNQUOTE(JSON_EXTRACT(payload,'$.publishedAt')) AS BINARY) BETWEEN ? AND ?"
  args.push(...options.dates.map(t=>new Date(t).toISOString()))
 }
 // Do not duplicate archive entries in the private tail. Private bodies are read on detail.
 if(!failure&&!offline){
  filter+=` AND NOT EXISTS (SELECT 1 FROM rss_articles a WHERE a.feed_id=? AND
    (a.article_hash=UNHEX(SHA2(JSON_UNQUOTE(JSON_EXTRACT(payload,'$.guid')),256))
     OR a.url_hash=SHA2(JSON_UNQUOTE(JSON_EXTRACT(payload,'$.url')),256)))`
  args.push(digest('rss-feed:'+url))
 }
 const cursorType=failure||offline?offlineCursor:privateCursor
 const limit=50-feed.items.length
 const [local]=await pool.query((options.summaries?'SELECT seq,payload FROM device_documents ':documents)+'WHERE '+filter+' ORDER BY seq DESC LIMIT ?', [...args,Math.max(1,limit+1)])
 if(failure&&!local.length)throw failure
 if(!local.length)return feed
 if(limit<=0)return {...feed,nextCursor:[cursorType,local[0].seq+1]}
 const items=[...feed.items]
 let supplemented=false
 for(const row of local.slice(0,limit)){
  const a=documentValue(row)
  const article=webArticle(a)
  if(options.summaries)delete article.content
  if(!items.some(i=>i.id===article.id||i.url===article.url)){
   items.push(article)
   if(a.fromDevice!==false)supplemented=true
  }
 }
 return {...feed,supplemented,items:items.sort((a,b)=>(b.publishedAt||'').localeCompare(a.publishedAt||'')),
  ...(local.length>limit?{nextCursor:[cursorType,local[limit-1].seq]}:{})}
}

// A shelf entry can outlive its files. Only advertise an available private copy.
async function bookFiles(c,owner,storage){
 const uploads=await rows(c,`SELECT book_id,filename,object_key,bytes FROM reader_uploads
  WHERE owner_id=? AND status='ready' ORDER BY created_at DESC,id`,owner)
 const names=new Map()
 for(let i=0;i<uploads.length;i+=16){
  const batch=uploads.slice(i,i+16).filter(u=>!names.has(u.book_id)&&/\.(epub|pdf|mobi)$/i.test(u.filename))
  const objects=await Promise.all(batch.map(u=>storage.get(u.object_key)))
  batch.forEach((u,j)=>{
   if(!names.has(u.book_id)&&objects[j]?.size===Number(u.bytes)&&u.bytes>0)names.set(u.book_id,u.filename)
  })
 }
 return names
}

async function catalog(c,owner,storage){
 const catalogs=new Map(),docs=new Map(), sources=new Map(), media=new Map(), books=new Map(), marks=new Map()
 for(const r of await rows(c,live+' FOR UPDATE',owner)){
  const id=hash(r.source_url)
  sources.set(id,r)
  docs.set('source:'+id,{id,title:r.title,url:r.source_url,group:r.category,paused:r.status!=='following',tags:JSON.parse(r.tags_json)})
 }
 for(const r of await rows(c,"SELECT s.subscription_id,s.article_id,s.read_at,s.starred,c.source_url FROM library_rss_article_state s JOIN library_content_items c ON c.id=s.subscription_id WHERE c.owner_id=? AND c.kind='newsletter' FOR UPDATE",owner)){
  const key=entryKey(hash(r.source_url),r.article_id)
  marks.set(markKey(key),{id:r.subscription_id,guid:r.article_id,article:null})
  docs.set(markKey(key),{read:r.read_at!=null,starred:!!r.starred})
 }
 for(const s of await rows(c,'SELECT * FROM private_series WHERE owner_id=? FOR UPDATE',owner)){
  const base=dav(s.origin,s.folder).replace(/\/?$/,'/'),id=hash(base), chapters=new Map()
  for(const r of await rows(c,`SELECT c.id,c.title,c.number,m.*,p.position,p.complete FROM series_chapters c JOIN series_media m ON m.chapter_id=c.id LEFT JOIN series_progress p USING(chapter_id,kind) WHERE c.series_id=? AND m.available=1 ORDER BY c.number IS NULL,c.number,c.title,c.id FOR UPDATE`,s.id)){
   const url=dav(s.origin,r.path),k=r.kind+':'+hash(url)
   if(!url.startsWith(base))continue
   const chapter=chapters.get(r.id)??{title:r.title,number:r.number}
   chapter[r.kind]={url,bytes:r.bytes,stamp:r.stamp}
   chapters.set(r.id,chapter)
   media.set(k,r)
   if(r.position!=null)docs.set(k,{position:r.position,complete:!!r.complete})
  }
  catalogs.set(id,s.id)
  docs.set('catalog:'+id,chapters.size?{id,base,title:s.title,files:[...chapters.values()]}:deleted)
 }
 const names=await bookFiles(c,owner,storage)
 for(const b of await rows(c,`SELECT e.*,d.category,d.tags_json FROM shelf_entries e LEFT JOIN library_entry_details d ON d.entry_id=e.id WHERE e.user_id=? AND e.hidden=0 AND e.book_id IS NOT NULL FOR UPDATE`,owner)){
  const m=JSON.parse(b.metadata)
  books.set(b.id,b)
  docs.set('book:'+b.id,{filename:names.get(b.book_id),title:m.title,author:m.author,intro:m.intro??b.epub_intro,bookId:b.book_id,status:b.status,category:b.category,tags:JSON.parse(b.tags_json||'[]')})
 }
 for(const p of await rows(c,'SELECT * FROM reader_progress WHERE user_id=? AND value_json IS NOT NULL FOR UPDATE',owner)){
  if([...books.values()].some(b=>b.book_id===p.book_id))docs.set('epub:'+hash(p.book_id+':'+p.hash),{...JSON.parse(p.value_json),bookId:p.book_id,hash:p.hash,updatedAt:p.updated_at})
 }
 for(const [kind,table] of [['annotation','reader_annotations'],['bookmark','reader_bookmarks']]){
  for(const a of await rows(c,'SELECT * FROM '+table+' WHERE user_id=?',owner)){
   if([...books.values()].some(b=>b.book_id===a.book_id))docs.set(kind+':'+hash(a.book_id+':'+a.hash+':'+a.id),a.deleted?deleted:{...JSON.parse(a.value_json),bookId:a.book_id,hash:a.hash,id:a.id})
  }
 }
 return {docs,sources,media,books,marks,catalogs}
}
async function apply(c,owner,state,key,v){
 const {sources,books,media,marks,docs}=state
 const [kind,id,aid]=key.split(':')
 if(v.deleted===true){
  if(kind==='source'&&sources.has(id)){
   const source=sources.get(id)
   await c.execute("DELETE FROM library_content_items WHERE owner_id=? AND id=? AND kind='newsletter'",[owner,source.id])
   sources.delete(id)
   for(const [k,mark] of marks)if(mark.id===source.id)marks.delete(k)
  }else if(kind==='catalog'&&state.catalogs.has(id)){
   await c.execute('DELETE FROM private_series WHERE owner_id=? AND id=?',[owner,state.catalogs.get(id)])
   for(const chapter of docs.get(key).files)for(const type of ['audio','pdf']){
    if(chapter[type])media.delete(type+':'+hash(chapter[type].url))
   }
  }else if(kind==='book'&&books.has(id)){
   await c.execute('UPDATE shelf_entries SET hidden=1 WHERE id=? AND user_id=?',[id,owner])
   books.delete(id)
  }else return
  return deleted
 }
 if(kind==='source'){
  let url
  try{url=feedUrl(v.url)}catch{return}
  if(!text(v.title,300)||hash(url)!==id||v.group!=null&&v.group!==''&&!text(v.group,80))return
  const status=v.paused===true?'paused':'following'
  const r=sources.get(id)
  if(r)await c.execute('UPDATE library_content_items SET title=?,category=?,status=?,revision=revision+1 WHERE id=? AND owner_id=?',[v.title,v.group||null,status,r.id,owner])
  else{
   const uuid=randomUUID()
   await c.execute("INSERT INTO library_content_items(id,owner_id,kind,title,source_url,status,category,saved_at) VALUES(?,?,'newsletter',?,?,?,?,?)",[uuid,owner,v.title,url,status,v.group||null,Date.now()])
   sources.set(id,{id:uuid,source_url:url})
  }
  return {...docs.get(key),id,title:v.title,url,group:v.group||null,paused:status==='paused',tags:docs.get(key)?.tags||[]}
 }
 if(kind==='entry'){
  const source=sources.get(id)
  if(!source||!aid||!text(v.title,1000)||!text(v.url,2000)||!/^https?:\/\//i.test(v.url)||v.content&&(!text(v.content.value,180000)||!['html','text'].includes(v.content.format)))return
  const guid=text(v.guid,1000)&&hash(v.guid)===aid?v.guid:aid
  const value={id:aid,guid,fromDevice:true,subscription:source.id,title:v.title.slice(0,300),url:v.url,
   publishedAt:Number.isFinite(Date.parse(v.publishedAt))?new Date(v.publishedAt).toISOString():null,
   summary:String(v.summary??'').slice(0,1200),content:v.content,imageUrl:v.imageUrl}
  marks.set(markKey(key),{id:source.id,guid,article:JSON.stringify(webArticle(value))})
  return value
 }
 if(kind==='rss'){
  const r=marks.get(key)
  if(!r||typeof v.read!=='boolean'||typeof v.starred!=='boolean')return
  const now=Date.now()
  await c.execute(`INSERT INTO library_rss_article_state(subscription_id,article_id,article_json,read_at,opened_at,starred,updated_at)
   VALUES(?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE read_at=VALUES(read_at),starred=VALUES(starred),updated_at=VALUES(updated_at)`,
   [r.id,r.guid,r.article?compactSnapshot(r.article):JSON.stringify({id:r.guid}),v.read?now:null,v.read?now:null,+v.starred,now])
  return {read:v.read,starred:v.starred}
 }
 if(kind==='book'){
  const b=books.get(id)
  if(!b||!text(v.title,120)||!text(v.author,100)||typeof v.intro!=='string'||v.intro.length>4000)return
  if(v.category!==undefined&&v.tags!==undefined){
   if(typeof v.category!=='string'||v.category.length>60||!Array.isArray(v.tags)||v.tags.length>30||v.tags.some(t=>!text(t,60)))return
   await c.execute('INSERT INTO library_entry_details(entry_id,owner_id,category,tags_json,updated_at) VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE category=VALUES(category),tags_json=VALUES(tags_json),revision=revision+1,updated_at=VALUES(updated_at)',[id,owner,v.category||null,JSON.stringify(v.tags),Date.now()])
  }
  const metadata={...JSON.parse(b.metadata),title:v.title,author:v.author,intro:v.intro||null}
  await c.execute("UPDATE shelf_entries SET metadata=?,identity_key=?,epub_intro=? WHERE id=? AND user_id=?",[JSON.stringify(metadata),shelfIdentity(metadata),v.intro,id,owner])
  return {...docs.get(key),title:v.title,author:v.author,intro:v.intro,category:v.category||null,tags:v.tags||[]}
 }
 if(kind==='bookmark'||kind==='annotation'){
  const {bookId,hash:sha,id:uuid,...value}=v
  if(![...books.values()].some(b=>b.book_id===bookId)||hash(bookId+':'+sha+':'+uuid)!==id||
   !(await rows(c,"SELECT id FROM reader_uploads WHERE book_id=? AND sha256=? AND owner_id=? AND status='ready'",bookId,sha,owner)).length)return
  const validated=validateReaderSync({scope:{bookId,hash:sha},operations:[{opId:randomUUID(),deviceId:randomUUID(),baseRevision:0,id:uuid,kind,value}]})
  const table=kind==='bookmark'?'reader_bookmarks':'reader_annotations'
  const params=[owner,bookId,sha],now=Date.now()
  const [existing]=await rows(c,'SELECT deleted FROM '+table+' WHERE user_id=? AND book_id=? AND hash=? AND id=? FOR UPDATE',...params,uuid)
  if(existing?.deleted)return
  if(!existing&&(await rows(c,'SELECT COUNT(*) n FROM '+table+' WHERE user_id=? AND book_id=? AND hash=? AND deleted=0',...params))[0].n>=(kind==='bookmark'?100:1000))return
  await c.execute('INSERT INTO '+table+'(user_id,book_id,hash,id,value_json,revision,created_at,updated_at,deleted) VALUES(?,?,?,?,?,1,?,?,0) ON DUPLICATE KEY UPDATE revision=revision+1,value_json=VALUES(value_json),updated_at=VALUES(updated_at)',[...params,uuid,JSON.stringify(validated.operations[0].value),now,now])
  await c.execute('INSERT INTO reader_progress(user_id,book_id,hash,state_version) VALUES(?,?,?,1) ON DUPLICATE KEY UPDATE state_version=state_version+1',params)
  return v
 }
 if(kind==='epub'){
  if(![...books.values()].some(b=>b.book_id===v.bookId)||hash(v.bookId+':'+v.hash)!==id||
    !Number.isFinite(v.progress)||v.progress<0||v.progress>1||!text(v.sectionHref,2048)||!Number.isSafeInteger(v.index)||v.index<0||v.index>100000)return
  if(!(await rows(c,"SELECT id FROM reader_uploads WHERE book_id=? AND sha256=? AND owner_id=? AND status='ready'",v.bookId,v.hash,owner)).length)return
  const fraction=Number.isFinite(v.fraction)?Math.min(1,Math.max(0,v.fraction)):0
  const point={...(/^(pdf|mobi)\/\d+$/.test(v.sectionHref) ? {offset:Number.isSafeInteger(v.offset)?Math.max(0,Math.min(100000,v.offset)):0}:{}),progress:v.progress,sectionHref:v.sectionHref,sectionLabel:String(v.sectionLabel||'').slice(0,512),cfi:'epubcfi(/6/'+(2*v.index+2)+'[reader-offset-'+Math.round(fraction*1000000)+']!/4/2:0)'}
  const now=Date.now()
  await c.execute(`INSERT INTO reader_progress(user_id,book_id,hash,value_json,revision,state_version,updated_at,device_id)
   VALUES(?,?,?,?,1,1,?,?) ON DUPLICATE KEY UPDATE value_json=VALUES(value_json),revision=revision+1,state_version=state_version+1,updated_at=VALUES(updated_at),device_id=VALUES(device_id)`,
   [owner,v.bookId,v.hash,JSON.stringify(point),now,randomUUID()])
  return {...point,bookId:v.bookId,hash:v.hash,updatedAt:now}
 }
 if(kind==='catalog'){
  if(!text(v.base,2000)||hash(v.base)!==id||!text(v.title,300)||!Array.isArray(v.files)||!v.files.length||v.files.length>2000)return
  const u=new URL(v.base),origin=u.origin
  if(u.protocol!=='https:'||origin.length>160||u.username||u.password||u.search||u.hash||!u.pathname.startsWith('/dav/')||!u.pathname.endsWith('/'))return
  const folder=seriesFolder(decodeURIComponent(u.pathname.slice(4,-1))||'/')
  if(folder.length>160)return
  const sid=hash(JSON.stringify([owner,origin,folder]))
  const paths=new Set(),assets=[]
  for(const row of v.files){
   if(!row||!text(row.title,160)||!row.pdf&&!row.audio)return
   const chapter=hash(sid+'\n'+(row.pdf||row.audio).url)
   for(const type of ['pdf','audio']){
    const file=row[type]
    if(!file)continue
    const path=new URL(file.url)
    if(!text(file.url,3000)||!file.url.startsWith(v.base)||path.origin!==origin||path.search||path.hash||!path.pathname.startsWith(u.pathname)||paths.has(file.url)||!Number.isSafeInteger(file.bytes)||file.bytes<0)return
    paths.add(file.url)
    assets.push({chapter,type,path:seriesFolder(decodeURIComponent(path.pathname.slice(4))),row,file})
   }
  }
  // Android keeps its own WebDAV login. Never return or replace an existing Web credential.
  await c.execute("INSERT INTO series_connections(owner_id,origin,credential) VALUES(?,?,'') ON DUPLICATE KEY UPDATE credential=credential",[owner,origin])
  await c.execute("INSERT INTO private_series(id,owner_id,origin,folder,title,author,revision,scan_id,commit_id,updated_at) VALUES(?,?,?,?,?,'',1,?,?,?) ON DUPLICATE KEY UPDATE title=VALUES(title),revision=revision+1,updated_at=VALUES(updated_at)",[sid,owner,origin,folder,v.title,randomUUID(),randomUUID(),Date.now()])
  const stored=await rows(c,'SELECT m.path,m.chapter_id FROM series_media m JOIN series_chapters c ON c.id=m.chapter_id WHERE c.series_id=?',sid)
  const existing=new Map(stored.map(m=>[m.path,m.chapter_id]))
  for(const {chapter:proposed,type,path,row,file} of assets){
   const chapter=existing.get(path)??proposed
   await c.execute('INSERT INTO series_chapters(id,series_id,title,number,is_split) VALUES(?,?,?,?,0) ON DUPLICATE KEY UPDATE title=VALUES(title),number=VALUES(number)',[chapter,sid,row.title,row.number??null])
   await c.execute('INSERT INTO series_media(chapter_id,kind,path,bytes,stamp,available) VALUES(?,?,?,?,?,1) ON DUPLICATE KEY UPDATE bytes=VALUES(bytes),stamp=VALUES(stamp),available=1',[chapter,type,path,file.bytes,file.stamp??null])
   media.set(type+':'+hash(file.url),{chapter_id:chapter,kind:type})
  }
  return {id,base:v.base,title:v.title,files:v.files.map(row=>{
   const chapter={title:row.title,number:row.number??null}
   for(const type of ['audio','pdf'])if(row[type]){
    const {url,bytes,stamp}=row[type]
    chapter[type]={url,bytes,stamp:stamp??null}
   }
   return chapter
  })}
 }
 const m=media.get(key)
 if(m&&(kind!=='pdf'||Number.isSafeInteger(v.position))&&typeof v.complete==='boolean'&&Number.isFinite(v.position)&&v.position>=0&&v.position<=(kind==='pdf'?1000000:31536000)){
  await c.execute('INSERT INTO series_progress(chapter_id,kind,position,complete,revision) VALUES(?,?,?,?,1) ON DUPLICATE KEY UPDATE position=VALUES(position),complete=VALUES(complete),revision=revision+1',[m.chapter_id,kind,v.position,+v.complete])
  return {position:v.position,complete:v.complete,pageOffset:v.pageOffset}
 }
}
export async function deviceSync(request,env){
 try{
  if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405)
  assertOrigin(request,env)
  const actor=await env.AUTH_RUNTIME.get().resolveActor(request)
  if(!actor||actor.isAnonymous)fail('UNAUTHORIZED',401)
  const owner=actor.userId
  const {rssCleanup,cursor,updates,archive=0,initial=false,subscriptions,directory,accountFirst}=await body(request,2000000)??{}
  if(directory!==undefined&&(!directory||typeof directory!=='object'||Array.isArray(directory)||updates?.length)||
     accountFirst!==undefined&&typeof accountFirst!=='boolean'||
     ![cursor,archive].every(n=>Number.isSafeInteger(n)&&n>=0)||!Array.isArray(updates)||updates.length>64||
     updates.some(u=>!u||typeof u.key!=='string'||!/^([a-z]+:[a-f0-9-]{32,36}|entry:[a-f0-9]{32}:[a-f0-9]{32})$/.test(u.key)||
      !Number.isSafeInteger(u.rev)||u.rev<0||!u.value||typeof u.value!=='object'||Array.isArray(u.value)||
      ('deleted' in u.value&&(u.value.deleted!==true||u.rev===0||Object.keys(u.value).length!==1))))fail('INVALID_INPUT')
  const response=await transaction(async c=>{
   await c.execute('SELECT id FROM user WHERE id=? FOR UPDATE',[owner])
   const state=await catalog(c,owner,env.READER_FILES),{docs,sources,marks}=state
   const previous=new Map((await rows(c,"SELECT * FROM device_documents WHERE owner_id=? AND doc_key NOT LIKE 'entry:%' AND doc_key NOT LIKE 'private:notes:%'",owner)).map(r=>[r.doc_key,r]))
   const write=async(key,value)=>{
    const payload=JSON.stringify(value),stamp=digest(payload)
    const {content,...metadata}=value
    const id=key.startsWith('entry:')?await pack(c,content):null
    const [r]=await c.execute('REPLACE INTO device_documents(owner_id,doc_key,payload,stamp,rss_body_id) VALUES(?,?,?,?,?)',[owner,key,id?JSON.stringify(metadata):payload,stamp,id])
    previous.set(key,{seq:r.insertId,payload,stamp})
   }
   for(const [key,r] of previous){
    if(!docs.has(key))docs.set(key,deleted)
    const v=docs.get(key),old=JSON.parse(r.payload)
    if(key.startsWith('pdf:')&&v.position===old.position&&!v.deleted&&old.pageOffset!=null)v.pageOffset=old.pageOffset
   }
   for(const [key,v] of docs)if(previous.get(key)?.stamp!==digest(JSON.stringify(v)))await write(key,v)
   // Resolve membership before accepting any device writes. Return unchanged rows by revision only.
   if(directory && typeof directory==='object' && !updates.length){
    const members=[]
    for(const [key,value] of docs){
     if(!/^(source|catalog):/.test(key))continue
     const rev=previous.get(key).seq
     members.push({key,rev,value:directory[key]===rev?undefined:value})
    }
    return {members}
   }
   const results=[],blocked=[]
   for(const {key,rev,value} of updates){
    if(initial && !accountFirst && !cursor && /^(catalog|source):/.test(key) && !previous.has(key)){blocked.push(key);continue}
    if(key.startsWith('entry:')){
     const [r]=await rows(c,documents+'WHERE owner_id=? AND doc_key=?',owner,key)
     if(r)previous.set(key,r.packed?{...r,payload:JSON.stringify(documentValue(r))}:r)
     if(r&&rssCleanup!==true&&JSON.parse(r.payload).deleted){blocked.push(key);continue}
    }
    const old=previous.get(key)
    if(old&&old.seq!==rev){
     results.push({key,rev:old.seq,value:JSON.parse(old.payload),accepted:false})
     continue
    }
    if((old&&JSON.parse(old.payload).deleted)||(!old&&rev)||value.deleted&&!accountFirst){blocked.push(key);continue}
    if(key.startsWith('rss:')&&!marks.has(key)&&value.entry&&markKey(value.entry)===key&&value.entry.startsWith('entry:')){
     const [r]=await rows(c,documents+'WHERE owner_id=? AND doc_key=?',owner,value.entry)
     const article=r&&documentValue(r)
     if(article&&!article.deleted&&article.subscription&&sources.get(value.entry.split(':')[1])?.id===article.subscription)marks.set(key,{id:article.subscription,guid:article.guid,article:JSON.stringify(webArticle(article))})
    }
    let next
    try{next=await apply(c,owner,state,key,value)}
    catch(error){
     if(!['INVALID_INPUT','ERR_INVALID_URL'].includes(error.code))throw error
    }
    if(!next){blocked.push(key);continue}
    if(key.startsWith('entry:')&&old){
     const prior=JSON.parse(old.payload)
     if(prior.subscription===next.subscription&&betterContent(prior.content,next.content))next.content=prior.content
    }
    await write(key,next)
    results.push({key,rev:previous.get(key).seq,value:next,accepted:true})
   }
   // Import shared archive rows only for this account's live subscriptions.
   const feeds=new Map([...sources].map(([id,s])=>[digest('rss-feed:'+s.source_url),[id,s.id]]))
   const signature=digest([...sources.values()].map(r=>r.id).sort().join(','))
   let nextArchive=signature===subscriptions?archive:0,more=false
   if(feeds.size){
    const [page]=await c.query(archiveSql+'WHERE feed_id IN (?) AND seq>? ORDER BY seq LIMIT 17',[[...feeds.keys()],nextArchive])
    for(const a of page.slice(0,16)){
     const [id,subscription]=feeds.get(a.feed_id),key=entryKey(id,a.article_id)
     const [r]=await rows(c,documents+'WHERE owner_id=? AND doc_key=?',owner,key)
     const prior=r&&documentValue(r),content=unpack(a)
     nextArchive=a.seq
     if(prior?.deleted)continue
     if(!prior||prior.subscription!==subscription||betterContent(content,prior.content))
      await write(key,{...JSON.parse(a.summary_json),id:hash(a.article_id),guid:a.article_id,subscription,content,fromDevice:false})
    }
    more=page.length>16
   }
   const page=await rows(c,documents+"WHERE owner_id=? AND doc_key NOT LIKE 'private:notes:%' AND seq>? ORDER BY seq LIMIT 33",owner,cursor)
   const changes=[],credentials=[]
   let bytes=0
   for(const r of page.slice(0,32)){
    const value=documentValue(r)
    changes.push({key:r.doc_key,rev:r.seq,value})
    bytes+=JSON.stringify(value).length
    if(bytes>500000)break
   }
   return {results,changes:rssCleanup===true?changes:changes.filter(x=>!x.key.startsWith("entry:")||!x.value.deleted),credentials,blocked,subscriptions:signature,cursor:changes.at(-1)?.rev??cursor,archive:nextArchive,more:more||page.length>changes.length}
  })
  const out=json(response)
  out.headers.set('Cache-Control','private, no-store')
  return out
 }catch(error){return errorResponse(error)}
}
