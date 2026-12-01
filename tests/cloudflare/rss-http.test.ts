import {beforeAll,afterAll,it,expect} from 'vitest';
import {createHarness} from './harness';
let h:Awaited<ReturnType<typeof createHarness>>,cookie='',upstream=0;
const headers=()=>({cookie,origin:'http://localhost','content-type':'application/json'});
const call=(path:string,method='GET',data?:unknown,override={})=>h.fetch('http://localhost'+path,{method,headers:{...headers(),...override},body:data?JSON.stringify(data):undefined});
const day=24*60*60*1000;
beforeAll(async()=>{
 h=await createHarness({outbound:async request=>{
  upstream++;expect(request.headers.has('cookie')).toBe(false);expect(request.headers.has('authorization')).toBe(false);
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
 for(const days of [null,'10',0,1.5,Number.MAX_SAFE_INTEGER+1])expect((await call(path,'PATCH',{days})).status).toBe(400);
 for(const [days,ids] of [[10,['1']],[60,['1','2','3']],[1,[]]] as const){
  const r=await call(path,'PATCH',{days});
  expect(r.status,await r.clone().text()).toBe(200);
  expect(await (await call(path)).json()).toEqual({days});
  const feed=await (await call('/api/library/rss','POST',{url})).json() as {items:{id:string}[]};
  expect(feed.items.map(article=>article.id)).toEqual(ids);
 }
 expect(upstream).toBe(1);
});
it('persists independent subscription state and limits repeated feed requests',async()=>{
 const created=await call('/api/library/content','POST',{kind:'newsletter',title:'OpenAI News',sourceUrl:'https://openai.com/news/rss.xml',status:'following',requestId:crypto.randomUUID()});expect(created.status).toBe(200);const item=await created.json() as any;
 expect((await call('/api/library/content/'+item.id,'PATCH',{expectedRevision:item.revision,status:'paused'})).status).toBe(200);
 const list=await (await call('/api/library/content?kind=newsletter')).json() as any;expect(list.items[0].status).toBe('paused');
 let status=200;for(let i=0;i<13;i++){status=(await call('/api/library/rss','POST',{url:'https://openai.com/news/rss.xml'})).status;if(status===429)break;}expect(status).toBe(429);
 expect((await call('/api/library/content/'+item.id,'DELETE',{expectedRevision:2})).status).toBe(200);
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

 expect((await call('/api/library/content/'+source.id,'DELETE',{expectedRevision:source.revision})).status).toBe(200);
 expect(await h.db.prepare('SELECT COUNT(*) count FROM library_rss_article_state WHERE subscription_id=?').bind(source.id).first('count')).toBe(0);
});
