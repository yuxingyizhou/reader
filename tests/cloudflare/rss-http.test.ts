import {beforeAll,afterAll,it,expect} from 'vitest';
import {readFile} from 'node:fs/promises';
import {createHarness} from './harness';
import type {RssFeedPage} from '../../src/lib/library/rss';
let h:Awaited<ReturnType<typeof createHarness>>,cookie='',upstream=0;
const headers=()=>({cookie,origin:'http://localhost','content-type':'application/json'});
const call=(path:string,method='GET',data?:unknown,override={})=>h.fetch('http://localhost'+path,{method,headers:{...headers(),...override},body:data?JSON.stringify(data):undefined});
const day=24*60*60*1000;
const cacheTestUrl='https://example.org/cache-test';
const historyTestUrl='https://example.org/archive-test';
let historyTestVersion=0;
let cacheTestVersion=0;
const curatedOpml=process.env.READER_CURATED_OPML_TEST_FILE;
const aheadFixture=process.env.READER_AHEAD_RSS_TEST_FILE;
const aheadUrl='https://magazine.sebastianraschka.com/feed';

async function remove(selection:{ids:string[]}|{group:string}|{all:true},keep=false){
 const response=await call('/api/library/rss/delete/preview','POST',{selection});
 expect(response.status,await response.clone().text()).toBe(200);
 const {token}=await response.json() as {token:string};
 return call('/api/library/rss/delete','POST',{selection,token,keep,requestId:crypto.randomUUID()});
}
beforeAll(async()=>{
 h=await createHarness({outbound:async request=>{
  upstream++;expect(request.headers.has('cookie')).toBe(false);expect(request.headers.has('authorization')).toBe(false);
  if(aheadFixture&&request.url===aheadUrl){
   const bytes=await readFile(aheadFixture);
   return new Response(new Uint8Array(bytes),{headers:{'content-length':String(bytes.length)}});
  }
  if(request.url===historyTestUrl){
   const offsets=historyTestVersion===0?[...Array.from({length:62},(_,i)=>i+1),null]:[0];
   const items=offsets.map(age=>{
    const id=age===null?'undated':String(age);
    const date=age===null?'':`<pubDate>${new Date(Date.now()-age*day-60_000).toUTCString()}</pubDate>`;
    return `<item><guid>${id}</guid><title>Archive ${id}</title><link>${historyTestUrl}/${id}</link><description><![CDATA[<p>文章摘要</p><h2>文章正文</h2>]]></description>${date}</item>`;
   }).join('');
   return new Response(`<rss><channel><title>History</title>${items}</channel></rss>`);
  }
  if(request.url===cacheTestUrl){
   if(cacheTestVersion===2)return new Response(null,{status:503});
   const id=cacheTestVersion===0?'old':'new';
   const date=new Date(Date.now()-(cacheTestVersion===0?120_000:60_000)).toUTCString();
   return new Response(`<rss><channel><title>Cache fixture</title><item><guid>${id}</guid><title>${id}</title><link>https://example.org/${id}</link><pubDate>${date}</pubDate></item></channel></rss>`);
  }
  const items=[3,20,45,-2,null].map((age,index)=>{
   const date=age===null?'':`<pubDate>${new Date(Date.now()-age*day).toUTCString()}</pubDate>`;
   return `<item><guid>${index+1}</guid><title>Article ${index+1}</title><link>https://openai.com/index/${index+1}/</link><description><![CDATA[<p>Summary</p>]]></description>${date}</item>`;
  }).join('');
  return new Response(`<rss><channel><title>OpenAI News</title><description>News</description>${items}</channel></rss>`,{headers:{'content-type':'text/xml','set-cookie':'upstream-only=secret'}});
 }});
 const input={email:'rss-admin@example.test',name:'RSS Reader',password:'RSS-test-password-123'};
 expect((await call('/api/admin/bootstrap','POST',input,{'x-bootstrap-secret':'test-bootstrap-secret'})).status).toBe(201);
 const r=await call('/api/auth/sign-in/email','POST',input);cookie=r.headers.getSetCookie().map(c=>c.split(';')[0]).find(c=>c.startsWith('better-auth.session_token='))!;
});afterAll(async()=>h?.dispose());
it('requires a formal login, exact origin, and a public HTTPS source',async()=>{
 expect((await call('/api/library/rss','POST',{url:'https://openai.com/news/rss.xml'},{cookie:''})).status).toBe(401);
 expect((await call('/api/library/rss','POST',{url:'https://openai.com/news/rss.xml'},{origin:'https://evil.example'})).status).toBe(403);
 expect((await call('/api/library/rss','POST',{url:'https://127.0.0.1/'})).status).toBe(400);
 expect((await call('/api/library/rss/settings','GET',undefined,{cookie:''})).status).toBe(401);
 expect((await call('/api/library/rss/settings','PATCH',{days:20},{origin:'https://evil.example'})).status).toBe(403);
 expect(upstream).toBe(0);
});

it('fetches through the real Durable Object, strips upstream cookies, and caches public DTOs',async()=>{
 const r=await call('/api/library/rss','POST',{url:'https://openai.com/news/rss.xml'});expect(r.status,await r.clone().text()).toBe(200);expect(r.headers.get('set-cookie')).toBeNull();const feed=await r.json() as any;expect(feed.title).toBe('OpenAI News');expect(feed.items[0].summary).toBe('Summary');
 expect((await call('/api/library/rss','POST',{url:feed.url})).status).toBe(200);expect(upstream).toBe(1);
 expect(feed.items.map((article:{id:string})=>article.id)).toEqual(['1','2']);
});
it('applies the persisted account range on every query, including a cached feed',async()=>{
 const path='/api/library/rss/settings',url='https://openai.com/news/rss.xml';
 expect(await (await call(path)).json()).toEqual({days:30});
 for(const days of ['10',0,1.5,Number.MAX_SAFE_INTEGER+1])expect((await call(path,'PATCH',{days})).status).toBe(400);
 for(const [days,ids] of [[10,['1']],[60,['1','2','3']],[null,['4','1','2','3','5']],[1,[]]] as const){
  const r=await call(path,'PATCH',{days});
  expect(r.status,await r.clone().text()).toBe(200);
  expect(await (await call(path)).json()).toEqual({days});
  const feed=await (await call('/api/library/rss','POST',{url})).json() as {items:{id:string}[]};
  expect(feed.items.map(article=>article.id)).toEqual(ids);
 }
 expect(upstream).toBe(1);
});
it('persists independent subscription state and serves repeated cached requests',async()=>{
 const created=await call('/api/library/content','POST',{kind:'newsletter',title:'OpenAI News',sourceUrl:'https://openai.com/news/rss.xml',status:'following',requestId:crypto.randomUUID()});expect(created.status).toBe(200);const item=await created.json() as any;
 expect((await call('/api/library/content/'+item.id,'PATCH',{expectedRevision:item.revision,status:'paused'})).status).toBe(200);
 const list=await (await call('/api/library/content?kind=newsletter')).json() as any;expect(list.items[0].status).toBe('paused');
 const upstreamBefore=upstream;
 for(let n=0;n<16;n++){
  const response=await call('/api/library/rss','POST',{url:'https://openai.com/news/rss.xml'});
  expect(response.status,await response.clone().text()).toBe(200);
 }
 expect(upstream).toBe(upstreamBefore);
 expect((await remove({ids:[item.id]})).status).toBe(200);
});

it('refreshes 48 uncached sources within a minute and spends quota only on upstream requests',async()=>{
 const path='/api/library/rss', upstreamBefore=upstream;
 for(let start=0;start<48;start+=4){
  const results=await Promise.all(Array.from({length:4},(_,i)=>call(path,'POST',{url:'https://example.org/feeds/'+(start+i)})));
  expect(results.map(response=>response.status)).toEqual([200,200,200,200]);
 }
 expect(upstream-upstreamBefore).toBe(48);
 const owner=await h.db.prepare('SELECT id FROM user WHERE email=?').bind('rss-admin@example.test').first('id');
 const key='rss:'+owner;
 const previous=await h.db.prepare('SELECT count FROM rate_limits WHERE id=?').bind(key).first('count');
 await h.db.prepare('UPDATE rate_limits SET count=120,expires_at=? WHERE id=?').bind(Date.now()+60_000,key).run();
 try{
  const cached=await call(path,'POST',{url:'https://example.org/feeds/0'});
  expect(cached.status).toBe(200);
  const cold=await call(path,'POST',{url:'https://example.org/feeds/outside-budget'});
  expect(cold.status).toBe(429);
  expect(await cold.json()).toMatchObject({error:{code:'RATE_LIMITED'}});
  expect(upstream-upstreamBefore).toBe(48);
 }finally{
  await h.db.prepare('UPDATE rate_limits SET count=? WHERE id=?').bind(previous,key).run();
 }
},30000);

it('keeps recent articles across requests and a source failure, and merges updates from manual refresh',async()=>{
 const path='/api/library/rss';
 const read=async(refresh=false)=>{
  const response=await call(path,'POST',{url:cacheTestUrl,refresh});
  expect(response.status,await response.clone().text()).toBe(200);
  return await response.json() as {items:{id:string}[];stale?:boolean;fetchedAt:string};
 };
 const age=async (minutes:number)=>{
  const response=await call('/__test/rss-cache-age','POST',{url:cacheTestUrl,fetchedAt:new Date(Date.now()-minutes*60000).toISOString()});
  expect(response.status,await response.clone().text()).toBe(200);
 };
 const initial=await read();
 expect(initial.items.map(item=>item.id)).toEqual(['old']);
 const upstreamBefore=upstream;
 expect(await read()).toEqual(initial);
 expect(await read(true)).toEqual(initial);
 expect(upstream).toBe(upstreamBefore);

 cacheTestVersion=1;
 await age(2);
 expect((await read()).items.map(item=>item.id)).toEqual(['old']);
 expect(upstream).toBe(upstreamBefore);
 const updated=await read(true);
 expect(updated.items.map(item=>item.id)).toEqual(['new','old']);
 expect(updated.stale).toBeUndefined();
 expect(upstream).toBe(upstreamBefore+1);

 cacheTestVersion=2;
 await age(11);
 const fallback=await read();
 expect(fallback.stale).toBe(true);
 expect(fallback.items.map(item=>item.id)).toEqual(['new','old']);
 expect(upstream).toBe(upstreamBefore+2);

 const feedPath='/api/library/rss',clearPath=feedPath+'/cache/clear';
 const created=await call('/api/library/content','POST',{kind:'newsletter',title:'Cache fixture',sourceUrl:cacheTestUrl,status:'paused',requestId:crypto.randomUUID()});
 expect(created.status).toBe(200);
 const {id}=await created.json() as {id:string};
 try{
  const markPath=feedPath+'/sources/'+id;
  const article={id:'old',title:'保存的旧文章',url:'https://example.org/old',publishedAt:new Date().toISOString(),summary:''};
  expect((await call(markPath,'PATCH',{article,opened:true,starred:true})).status).toBe(200);
  const before=upstream;
  expect((await call(clearPath,'POST',{ids:[id]},{cookie:''})).status).toBe(401);
  expect((await call(clearPath,'POST',{ids:[id]},{origin:'https://untrusted.example'})).status).toBe(403);
  expect((await call(clearPath,'POST',{ids:[id,crypto.randomUUID()]})).status).toBe(403);
  const cached=await call(feedPath,'POST',{url:cacheTestUrl});
  expect(await cached.json()).toMatchObject({stale:true,items:[{id:'new'},{id:'old'}]});
  expect(upstream).toBe(before+1);

  const cleared=await call(clearPath,'POST',{ids:[id]});
  expect(cleared.status,await cleared.clone().text()).toBe(200);
  expect(await cleared.json()).toEqual({cleared:1,failed:0});
  expect(upstream).toBe(before+1);
  const cold=await call(feedPath,'POST',{url:cacheTestUrl});
  expect(cold.status).toBe(200);
  expect(await cold.json()).toMatchObject({stale:true,items:[{id:'new'},{id:'old'}]});
  cacheTestVersion=1;
  expect(await (await call(feedPath,'POST',{url:cacheTestUrl})).json()).toMatchObject({items:[{id:'new'},{id:'old'}]});
  expect(await (await call(markPath+'?article=old')).json()).toMatchObject({article,mark:{starred:true}});
  expect(await h.db.prepare('SELECT status FROM library_content_items WHERE id=?').bind(id).first('status')).toBe('paused');
 }finally{
  expect((await remove({ids:[id]})).status).toBe(200);
 }
});

it('keeps article history separate from unread state and restricts access to the subscriber',async()=>{
 const created=await call('/api/library/content','POST',{kind:'newsletter',title:'OpenAI News',sourceUrl:'https://openai.com/news/rss.xml',status:'following',category:'AI 与工程',requestId:crypto.randomUUID()});
 const source=await created.json() as any,path='/api/library/rss/sources/'+source.id;
 const article={id:'openai-article-1',title:'RSS 阅读记录',url:'https://openai.com/index/test/',publishedAt:new Date(Date.now()-90*day).toISOString(),summary:'摘要'};
 const content={format:'html',value:'<h2>正文</h2><p>段落</p>'};
 const next=(await (await call(path,'PATCH',{article:{...article,content},opened:true})).json()) as any;
 expect(next).toMatchObject({id:article.id,readAt:expect.any(Number),starred:false});
 expect((await (await call(path,'PATCH',{article,starred:true})).json())).toMatchObject({readAt:next.readAt,starred:true});
 expect((await (await call(path,'PATCH',{article,read:false})).json())).toMatchObject({readAt:null,starred:true});
 expect((await (await call(path,'POST',{ids:[article.id,'missing']})).json())).toEqual({items:[{id:article.id,readAt:null,starred:true}]});
 expect((await (await call('/api/library/rss/saved?mode=recent')).json())).toMatchObject({items:[{sourceId:source.id,article,openedAt:next.readAt}]});
 const starred=(await (await call('/api/library/rss/saved?mode=starred')).json()) as any;
 expect(starred).toMatchObject({items:[{article,savedAt:expect.any(Number)}]});
 expect(starred.items[0].article.content).toBeUndefined();
 expect((await (await call(path+'?article='+article.id)).json())).toMatchObject({article:{...article,content}});
 await call(path,'PATCH',{article,opened:true});
 expect((await (await call('/api/library/rss/saved?mode=starred')).json()) as any).toMatchObject({items:[{savedAt:starred.items[0].savedAt}]});

 const other={email:'rss-second@example.test',name:'Other Reader',password:'RSS-other-password-123'};
 expect((await call('/api/admin/users','POST',other)).status).toBe(201);
 const signedIn=await call('/api/auth/sign-in/email','POST',other,{cookie:''});
 const otherCookie=signedIn.headers.getSetCookie().map(c=>c.split(';')[0]).find(c=>c.startsWith('better-auth.session_token='))!;
 expect(await (await call('/api/library/rss/settings','GET',undefined,{cookie:otherCookie})).json()).toEqual({days:30});
 expect(await (await call('/api/library/rss/settings')).json()).toEqual({days:1});
 expect((await call(path+'?article='+article.id,'GET',undefined,{cookie:otherCookie})).status).toBe(403);
 expect((await call(path,'PATCH',{article,read:true},{cookie:otherCookie})).status).toBe(403);
 expect((await (await call('/api/library/rss/saved?mode=recent','GET',undefined,{cookie:otherCookie})).json())).toEqual({items:[],more:false});

 const savedPath='/api/library/rss/saved?mode=starred';
 await h.db.batch(Array.from({length:30},(_,index)=>{
  const filler={...article,id:'filler-'+index,title:'Filler '+index};
  return h.db.prepare(`INSERT INTO library_rss_article_state(subscription_id,article_id,article_json,starred,updated_at)
   VALUES(?,?,?,1,?)`).bind(source.id,filler.id,JSON.stringify(filler),starred.items[0].savedAt+1);
 }));
 expect(await (await call(savedPath)).json()).toMatchObject({more:true});
 expect(await (await call(savedPath+'&q='+encodeURIComponent('rss 阅读'))).json()).toMatchObject({items:[{article}],more:false});
 expect(await (await call(savedPath+'&q=OPENAI')).json()).toMatchObject({more:true,items:Array.from({length:30},()=>expect.objectContaining({sourceTitle:'OpenAI News'}))});
 expect(await (await call(savedPath+'&q=RSS','GET',undefined,{cookie:otherCookie})).json()).toEqual({items:[],more:false});

 expect((await remove({ids:[source.id]})).status).toBe(200);
 expect(await h.db.prepare('SELECT COUNT(*) count FROM library_rss_article_state WHERE subscription_id=?').bind(source.id).first('count')).toBe(0);
 expect(await (await call('/api/library/rss/groups')).json()).toEqual([{name:'AI 与工程',count:0}]);
 expect((await remove({group:'AI 与工程'})).status).toBe(200);
});

it('previews a batch, deduplicates repeat imports, and deletes a whole category across pages while keeping chosen favorites',async()=>{
 const folder='工程与数学';
 const outlines=Array.from({length:30},(_,index)=>`<outline title="Source ${index}" xmlUrl="https://example.org/rss/${index}"/>`).join('');
 const opml=`<opml version="2.0"><body><outline text="${folder}">${outlines}</outline>
  <outline text="重复" xmlUrl="http://example.org/rss/0#old"/>
  <outline text="不可用" xmlUrl="file:///local.xml"/>
  <outline xmlUrl="http://example.org/extra"/>
 </body></opml>`;
 const input={opml,keepGroups:true};
 const path='/api/library/rss/opml';
 expect((await call(path,'POST',input,{origin:'https://untrusted.example'})).status).toBe(403);
 expect((await call(path+'/preview','POST',input,{cookie:''})).status).toBe(401);
 const malformed=await call(path+'/preview','POST',{opml:'<!DOCTYPE opml SYSTEM "https://example.org/external"><opml><body/></opml>',keepGroups:true});
 expect(malformed.status).toBe(400);
 const upstreamBefore=upstream;
 const preview=await (await call(path+'/preview','POST',input)).json() as {sample:unknown[]};
 expect(preview).toMatchObject({total:33,valid:31,groups:1,invalid:1,skipped:1,upgraded:1});
 expect(preview.sample).toHaveLength(6);
 expect((await (await call('/api/library/rss/groups')).json())).toEqual([]);
 const replies=await Promise.all([call(path,'POST',input),call(path,'POST',input)]);

 expect(replies.map(response=>response.status)).toEqual([200,200]);
 const totals=await Promise.all(replies.map(async response=>(await response.json() as {added:number}).added));
 expect(totals.sort((a,b)=>a-b)).toEqual([0,31]);
 expect(upstream).toBe(upstreamBefore);
 expect(await (await call('/api/library/rss/groups')).json()).toEqual([{name:folder,count:30}]);
 const query=new URLSearchParams({kind:'newsletter',category:folder,limit:'8',page:'4'});
 const last=await (await call('/api/library/content?'+query)).json() as {items:{id:string}[];total:number;page:number;pages:number};
 expect(last).toMatchObject({total:30,page:4,pages:4});
 expect(last.items).toHaveLength(6);
 const item=last.items[0],mark={id:'test-digest-article',title:'订阅测试',url:'https://example.org/article',summary:'',publishedAt:null};
 expect((await call('/api/library/rss/sources/'+item.id,'PATCH',{article:mark,opened:true,starred:true})).status).toBe(200);
 expect((await remove({group:folder},true)).status).toBe(200);
 expect(await (await call('/api/library/rss/groups')).json()).toEqual([]);
 expect(await h.db.prepare('SELECT COUNT(*) n FROM library_content_items WHERE category IS NULL').first('n')).toBe(1);
 expect(await (await call('/api/library/rss/saved?mode=starred')).json()).toMatchObject({items:[{sourceId:item.id,archived:true,mark:{starred:true}}]});
 const favorite='/api/library/rss/sources/'+item.id;
 expect(await (await call(favorite+'?article='+mark.id)).json()).toMatchObject({archived:true,article:mark});
 expect((await call(favorite,'PATCH',{article:mark,starred:false})).status).toBe(200);
 expect((await call(favorite+'?article='+mark.id)).status).toBe(403);
 expect(await (await call(path,'POST',{opml:'<opml><body><outline text="可选分组"><outline xmlUrl="https://example.org/no-group"/></outline></body></opml>',keepGroups:false})).json()).toMatchObject({added:1});
 expect(await (await call('/api/library/rss/groups')).json()).toEqual([]);
});

const realOpml=process.env.READER_OPML_TEST_FILE;
it.skipIf(!realOpml)('imports the supplied Agr Reader export in a temporary D1 database',async()=>{
 const opml=await readFile(realOpml!,'utf8');
 const input={opml,keepGroups:true},path='/api/library/rss/opml';
 const response=await call(path+'/preview','POST',input);
 expect(response.status).toBe(200);
 const {total,valid,groups,upgraded}=await response.json() as {total:number;valid:number;groups:number;upgraded:number};
 expect({total,valid,groups,upgraded}).toEqual({total:35,valid:35,groups:9,upgraded:1});
 expect(await (await call(path,'POST',input)).json()).toEqual({added:35,skipped:0,invalid:0});
 expect(await (await call(path,'POST',input)).json()).toEqual({added:0,skipped:35,invalid:0});
 const grouped=await (await call('/api/library/rss/groups')).json() as {name:string;count:number}[];
 expect(grouped).toHaveLength(9);
 const [group]=grouped;
 expect((await remove({group:group.name})).status).toBe(200);
 expect(await (await call('/api/library/rss/groups')).json() as unknown[]).toHaveLength(8);
 expect(await h.db.prepare("SELECT COUNT(*) n FROM library_content_items WHERE kind='newsletter'").first('n')).toBe(37-group.count);
});


it('previews and deletes all RSS subscriptions including paused sources while preserving manually saved articles',async()=>{
 const create=(kind:string,title:string,status:string)=>call('/api/library/content','POST',{
  kind,title,status,sourceUrl:'https://example.org/'+crypto.randomUUID(),requestId:crypto.randomUUID()
 });
 const manual=await create('article','手动收藏','want');
 expect(manual.status).toBe(200);
 const {id:manualId}=await manual.json() as {id:string};
 expect((await create('newsletter','将删除的暂停订阅','paused')).status).toBe(200);
 const selection={all:true} as const, path='/api/library/rss/delete';
 const preview=await call(path+'/preview','POST',{selection});
 expect(preview.status).toBe(200);
 const before=await preview.json() as {token:string;sources:number};
 expect(before.sources).toBeGreaterThan(0);
 expect((await create('newsletter','预览之后加的订阅','following')).status).toBe(200);
 const stale=await call(path,'POST',{selection,token:before.token,keep:false,requestId:crypto.randomUUID()});
 expect(stale.ok).toBe(false);
 expect(await stale.json()).toMatchObject({error:{code:'RSS_DELETE_CHANGED'}});
 const removed=await remove(selection);
 expect(removed.status,await removed.clone().text()).toBe(200);
 expect(await removed.json()).toMatchObject({sources:before.sources+1});
 expect(await h.db.prepare("SELECT COUNT(*) n FROM library_content_items WHERE kind='newsletter'").first('n')).toBe(0);
 expect(await h.db.prepare('SELECT title FROM library_content_items WHERE id=?').bind(manualId).first('title')).toBe('手动收藏');
});

it('retains all fetched and migrated articles while the optional display range changes',async()=>{
 const url=historyTestUrl,path='/api/library/rss',settings=path+'/settings';
 const expired=new Date(Date.now()-70*day).toISOString();
 expect((await call('/__test/rss-legacy','POST',{url,fetchedAt:expired})).status).toBe(200);
 const created=await call('/api/library/content','POST',{kind:'newsletter',title:'History',sourceUrl:url,status:'following',requestId:crypto.randomUUID()});
 expect(created.status).toBe(200);
 const {id}=await created.json() as {id:string};
 const before=upstream;
 const page=async (options:Record<string,unknown>={})=>{
  const result=await call(path,'POST',{url,summaries:true,...options});
  expect(result.status,await result.clone().text()).toBe(200);
  return await result.json() as RssFeedPage;
 };
 expect(await (await call(settings,'PATCH',{days:10})).json()).toEqual({days:10});
 expect((await page()).items.map(article=>article.id)).toEqual(['1','2','3','4','5','6','7','8','9']);
 expect(upstream).toBe(before+1);
 expect(await (await call(settings,'PATCH',{days:null})).json()).toEqual({days:null});
 expect(await (await call(settings)).json()).toEqual({days:null});

 const first=await page({cacheOnly:true});
 expect(first.items).toHaveLength(50);
 expect(first.items[0]).toMatchObject({id:'1'});
 expect(first.items[0].content).toBeUndefined();
 expect(first.nextCursor).toBeDefined();
 const second=await page({before:first.nextCursor});
 expect(second.items.map(article=>article.id)).toEqual(['51','52','53','54','55','56','57','58','59','60','61','62','legacy','undated']);
 expect(second.nextCursor).toBeUndefined();
 expect(upstream).toBe(before+1);
 const detail=await call(path+'/sources/'+id+'?article=62');
 expect(detail.status,await detail.clone().text()).toBe(200);
 expect(await detail.json()).toMatchObject({article:{id:'62',content:{value:expect.stringContaining('文章正文')}},mark:{readAt:null,starred:false}});

 historyTestVersion=1;
 expect((await call('/__test/rss-cache-age','POST',{url,fetchedAt:expired})).status).toBe(200);
 expect((await page({cacheOnly:true})).items[0].id).toBe('1');
 expect(upstream).toBe(before+1);
 const refreshed=await page({refresh:true});
 expect(refreshed.items[0].id).toBe('0');
 expect(upstream).toBe(before+2);
 expect((await page({before:refreshed.nextCursor})).items.map(article=>article.id)).toContain('62');
 expect((await remove({ids:[id]})).status).toBe(200);
});

it.skipIf(!curatedOpml||!aheadFixture)('imports the curated OPML and caches the real oversized Ahead of AI feed',async()=>{
 const opml=await readFile(curatedOpml!,'utf8'),before=upstream;
 const imported=await call('/api/library/rss/opml','POST',{opml,keepGroups:true});
 expect(imported.status,await imported.clone().text()).toBe(200);
 expect(await imported.json()).toEqual({added:38,skipped:0,invalid:0});
 expect(await h.db.prepare("SELECT source_url FROM library_content_items WHERE kind='newsletter' AND source_url=?").bind(aheadUrl).first('source_url')).toBe(aheadUrl);
 expect(upstream).toBe(before);

 expect((await call('/api/library/rss/settings','PATCH',{days:10_000})).status).toBe(200);
 const response=await call('/api/library/rss','POST',{url:aheadUrl});
 expect(response.status,await response.clone().text()).toBe(200);
 const feed=await response.json() as {items:{id:string;publishedAt:string;content?:{truncated?:boolean}}[]};
 expect(feed.items).toHaveLength(20);
 expect(feed.items.some(article=>article.content?.truncated)).toBe(true);
 expect(upstream).toBe(before+1);

 expect((await call('/api/library/rss/settings','PATCH',{days:30})).status).toBe(200);
 const recent=await call('/api/library/rss','POST',{url:aheadUrl});
 expect(recent.status).toBe(200);
 const filtered=await recent.json() as typeof feed;
 const cutoff=Date.now()-30*day;
 expect(filtered.items.map(article=>article.id)).toEqual(feed.items.filter(article=>Date.parse(article.publishedAt)>=cutoff).map(article=>article.id));
 expect(upstream).toBe(before+1);
});
