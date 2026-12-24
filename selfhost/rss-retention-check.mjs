// Run only on an isolated, empty MySQL fixture.
import assert from 'node:assert/strict'
import {DB,migrate,pool,transaction} from './db.mjs'
import {digest} from './files.mjs'
import {rssCleanup,dailyCleanup} from './rss-cleanup.mjs'
import {FeedArchive} from './feeds.mjs'
import {deviceSync,entryKey,personalArticle,personalFeed,markKey} from './device-sync.mjs'
import {compactSnapshots,rssUsage,compactBatch,collectBodies} from './rss-storage.mjs'

assert.equal(process.env.RSS_TEST_DB,'isolated')
const [[{n}]]=await pool.query("SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema=DATABASE()")
assert.equal(n,0)
await migrate()
await migrate()
const url='https://example.org/feed',origin='https://example.test',id=digest(url).slice(0,32)
const old=Date.now()-45*86400000
const request=data=>new Request(origin,{method:'POST',headers:{origin},body:JSON.stringify(data)})
const env=owner=>({APP_ORIGIN:origin,AUTH_RUNTIME:{get:()=>({resolveActor:()=>owner?{userId:owner}:null})}})
const sync=async(owner,input={})=>{
 const res=await deviceSync(request({accountFirst:true,rssCleanup:true,cursor:0,updates:[],...input}),env(owner))
 assert.equal(res.status,200)
 return res.json()
}
const options={action:'preview',days:30,articles:true,history:false}
const run=async(extra={},status=200)=>{
 const res=await rssCleanup(request({...options,...extra}),env('a'))
 assert.equal(res.status,status)
 return res.json()
}
const content={format:'text',value:'reading '.repeat(4000)}
const items=['old','new','star','unread','manual','history'].map(key=>({id:key,title:key,url:url+'/'+key,summary:'',publishedAt:new Date(old).toISOString(),content}))
const feed=new FeedArchive('rss-feed:'+url)
try{
 for(const owner of ['a','b']){
  await pool.execute('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,1,NOW(),NOW())',[owner,owner,owner+'@example.test'])
  await pool.execute("INSERT INTO library_content_items(id,owner_id,kind,title,source_url,status,saved_at) VALUES(?,?,'newsletter','News',?,'following',?)",[owner,owner,url,old])
 }
 await pool.execute("INSERT INTO library_content_items(id,owner_id,kind,title,source_url,status,saved_at) VALUES('manual','a','article','Saved',?,'saved',?)",[url+'/manual',old])
 assert.equal((await rssCleanup(request(options),env(null))).status,401)
 await feed.store({items,url})
 await feed.store({items:items.map(i=>({...i,content:null})),url})
 assert.deepEqual((await feed.article('old')).content,content)
 const load=()=>feed.page({url},{summaries:true})
 const key=entryKey(id,'old')
 const first=(await sync('a')).changes.find(x=>x.key===key)
 assert.deepEqual(first.value.content,content)
 assert.deepEqual((await sync('b')).changes.find(x=>x.key===key).value.content,content)
 assert.equal((await pool.query('SELECT COUNT(*) n FROM rss_bodies'))[0][0].n,1)
 for(const item of items){
  const time=item.id==='new'?Date.now():old
  await pool.execute("INSERT INTO library_rss_article_state(subscription_id,article_id,article_json,read_at,opened_at,starred,updated_at) VALUES('a',?,?,?,?,?,?)",
   [item.id,JSON.stringify(item),item.id==='unread'?null:time,time,+(item.id==='star'),time])
 }
 assert.equal((await run({days:90})).articles,0)
 await run({days:1},400)
 const before=await rssUsage(pool)
 await transaction(c=>compactSnapshots(c,'library_rss_article_state',null))
 const after=await rssUsage(pool)
 assert.ok(after.history<before.history/2)
 console.log('History snapshot bytes',before.history,after.history)
 const saved=await DB.prepare('SELECT article_json FROM library_rss_article_state WHERE article_id=?').bind('star').first()
 assert.deepEqual(JSON.parse(saved.article_json).content,content)
 const preview=await run()
 assert.equal(preview.articles,2)
 await pool.query("UPDATE library_rss_article_state SET starred=1 WHERE article_id='history'")
 await run({action:'clean',token:preview.token},409)
 const report=await run()
 assert.equal(report.articles,1)
 await run({action:'clean',token:report.token})
 assert.equal((await run()).articles,0)
 assert.equal((await personalFeed('a',url,{},load)).items.length,5)
 assert.equal((await personalFeed('b',url,{},load)).items.length,6)
 assert.deepEqual((await personalArticle('b','b',url,'old')).content,content)
 const retry=await sync('a',{updates:[first]})
 assert.equal(retry.results[0].value.deleted,true)
 assert.equal(retry.changes.find(r=>r.key===key).value.deleted,true)
 assert.equal(retry.changes.find(r=>r.key===markKey(key)).value.read,true)
 assert.ok(!(await sync('a',{rssCleanup:false})).changes.some(r=>r.key===key))
 await pool.query("UPDATE library_rss_article_state SET starred=0 WHERE article_id='history'")
 await pool.execute('INSERT INTO device_progress(owner_id,media_key,payload) VALUES(?,?,?)',['a',markKey(key),JSON.stringify({read:true,starred:false})])
 const history={articles:false,history:true}
 await run({...history,action:'settings',auto:true})
 await pool.query('UPDATE rss_retention SET next_run=0')
 await dailyCleanup()
 assert.equal((await run(history)).history,0)
 assert.equal(JSON.parse((await pool.query('SELECT payload FROM device_progress'))[0][0].payload).read,false)
 assert.equal((await sync('a')).changes.find(r=>r.key===markKey(entryKey(id,'history'))).value.read,false)
 assert.equal((await personalFeed('a',url,{},load)).items.length,5)
 await run({...history,action:'settings',auto:false})
 await pool.execute("UPDATE rss_articles SET rss_body_id=NULL,body_json=? WHERE article_id='new'",[JSON.stringify(content)])
 await transaction(c=>compactBatch(c,'rss_articles',0))
 const guid='private-article',privateKey=entryKey(id,guid)
 const privateValue={guid,title:'Local',url:url+'/local',content:{format:'text',value:'Private text'.repeat(5000)}}
 const mobile=await sync('a',{updates:[{key:privateKey,rev:0,value:privateValue},{key:markKey(privateKey),rev:0,value:{entry:privateKey,read:true,starred:false}}]})
 assert.equal(mobile.results.length,2)
 assert.deepEqual((await personalArticle('a','a',url,guid)).content,privateValue.content)
 assert.equal(await personalArticle('b','b',url,guid),null)
 await pool.execute('UPDATE library_rss_article_state SET read_at=?,opened_at=?,updated_at=? WHERE article_id=?',[old,old,old,guid])
 const both=await run({history:true})
 assert.equal(both.articles,1)
 assert.equal(both.history,1)
 await run({action:'clean',history:true,token:both.token})
 const conflict=await sync('a',{updates:mobile.results})
 assert.ok(conflict.results.every(r=>r.value.deleted))
 await collectBodies(pool)
 assert.equal((await pool.query('SELECT COUNT(*) n FROM rss_bodies'))[0][0].n,1)
 assert.deepEqual((await feed.article('new')).content,content)
 console.log('PASS shared, migration, isolation, preview, stale confirmation, tombstones, history, daily job',await rssUsage(pool))
}finally{await pool.end()}
