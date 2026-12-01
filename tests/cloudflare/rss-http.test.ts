import {beforeAll,afterAll,it,expect} from 'vitest';
import {createHarness} from './harness';
let h:Awaited<ReturnType<typeof createHarness>>,cookie='',upstream=0;
const headers=()=>({cookie,origin:'http://localhost','content-type':'application/json'});
const call=(path:string,method='GET',data?:unknown,override={})=>h.fetch('http://localhost'+path,{method,headers:{...headers(),...override},body:data?JSON.stringify(data):undefined});
beforeAll(async()=>{
 h=await createHarness({outbound:async request=>{upstream++;expect(request.headers.has('cookie')).toBe(false);expect(request.headers.has('authorization')).toBe(false);return new Response(`<rss><channel><title>OpenAI News</title><description>News</description><item><guid>1</guid><title>Article</title><link>https://openai.com/index/test/</link><description><![CDATA[<p>Summary</p>]]></description></item></channel></rss>`,{headers:{'content-type':'text/xml','set-cookie':'upstream-only=secret'}});}});
 const input={email:'rss-admin@example.test',name:'RSS Reader',password:'RSS-test-password-123'};
 expect((await call('/api/admin/bootstrap','POST',input,{'x-bootstrap-secret':'test-bootstrap-secret'})).status).toBe(201);
 const r=await call('/api/auth/sign-in/email','POST',input);cookie=r.headers.getSetCookie().map(c=>c.split(';')[0]).find(c=>c.startsWith('better-auth.session_token='))!;
});afterAll(async()=>h?.dispose());
it('requires a formal login, exact origin, and a public HTTPS source',async()=>{
 expect((await call('/api/library/rss','POST',{url:'https://openai.com/news/rss.xml'},{cookie:''})).status).toBe(401);
 expect((await call('/api/library/rss','POST',{url:'https://openai.com/news/rss.xml'},{origin:'https://evil.example'})).status).toBe(403);
 expect((await call('/api/library/rss','POST',{url:'https://127.0.0.1/'})).status).toBe(400);
 expect(upstream).toBe(0);
});
it('fetches through the real Durable Object, strips upstream cookies, and caches public DTOs',async()=>{
 const r=await call('/api/library/rss','POST',{url:'https://openai.com/news/rss.xml'});expect(r.status,await r.clone().text()).toBe(200);expect(r.headers.get('set-cookie')).toBeNull();const feed=await r.json() as any;expect(feed.title).toBe('OpenAI News');expect(feed.items[0].summary).toBe('Summary');
 expect((await call('/api/library/rss','POST',{url:feed.url})).status).toBe(200);expect(upstream).toBe(1);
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
 const article={id:'openai-article-1',title:'RSS 阅读记录',url:'https://openai.com/index/test/',publishedAt:null,summary:'摘要'};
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
 expect((await call(path+'?article='+article.id,'GET',undefined,{cookie:otherCookie})).status).toBe(403);
 expect((await call(path,'PATCH',{article,read:true},{cookie:otherCookie})).status).toBe(403);
 expect((await (await call('/api/library/rss/saved?mode=recent','GET',undefined,{cookie:otherCookie})).json())).toEqual({items:[],more:false});

 expect((await call('/api/library/content/'+source.id,'DELETE',{expectedRevision:source.revision})).status).toBe(200);
 expect(await h.db.prepare('SELECT COUNT(*) count FROM library_rss_article_state WHERE subscription_id=?').bind(source.id).first('count')).toBe(0);
});
