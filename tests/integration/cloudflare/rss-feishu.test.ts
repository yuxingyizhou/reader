import {describe,expect,it} from 'vitest';
import {createHmac} from 'node:crypto';
import {feishuSign,localDay,scheduleNext,validateWebhook} from '../../../src/server/cloudflare/library/rss/rss-feishu';
import {articlesInWindow,digestPayload,summarizeDigestFeed} from '../../../src/server/cloudflare/library/rss/rss-feishu-card';
import {createHarness} from './harness';
describe('RSS Feishu digest',()=>{
 it('schedules in the selected timezone and handles midnight',()=>{
  const now=Date.parse('2026-12-01T23:59:00Z');
  expect(scheduleNext(now,'08:00','Asia/Shanghai')).toBe(Date.parse('2026-12-02T00:00:00Z'));
  expect(scheduleNext(now,'00:00','UTC')).toBe(Date.parse('2026-12-02T00:00:00Z'));
  expect(localDay(now,'Asia/Tokyo')).toBe('2026-12-02');
  expect(()=>scheduleNext(now,'24:00','UTC')).toThrow();
 });
 it('rejects arbitrary webhook hosts, redirects and credentials in URL',()=>{
  expect(validateWebhook('https://open.feishu.cn/open-apis/bot/v2/hook/12345678-1234-1234-1234-123456789012')).toContain('open.feishu.cn');
  for(const url of ['https://example.org/hook','https://open.feishu.cn.evil.test/open-apis/bot/v2/hook/12345678-1234-1234','https://open.feishu.cn/open-apis/bot/v2/hook/12345678-1234-1234?x=1'])expect(()=>validateWebhook(url)).toThrow();
 });
 it('matches the official empty-message HMAC signature',async()=>{
  expect(await feishuSign('1700000000','secret')).toBe(createHmac('sha256','1700000000\nsecret').update('').digest('base64'));
 });
 it('uses a non-overlapping 24 hour publication window',()=>{
  const end=Date.parse('2026-12-02T00:00:00Z');
  const item=(id:string,publishedAt:string|null)=>({id,title:id,url:'https://example.org/'+id,publishedAt,summary:''});
  const items=[item('old','2026-12-01T00:00:00Z'),item('new','2026-12-01T00:00:01Z'),item('end','2026-12-02T00:00:00Z'),item('future','2026-12-02T00:00:01Z'),item('unknown',null)];
  expect(articlesInWindow(items,end).map(a=>a.id)).toEqual(['new','end']);
  const card=digestPayload('2026-12-02',[{title:'Test',feed:summarizeDigestFeed(items,end)}],'https://reader.example.org');
  expect(JSON.stringify(card)).toContain('2 篇新增');
  expect(card.msg_type).toBe('interactive');
  const body=JSON.stringify(card.card.body);
  expect(body).toContain('[end]');
  expect(body).not.toContain('[new]');
  expect(body).toContain('其余 1 篇新增文章');
  expect(body).toContain('Test · 1 篇');
 });
 it('keeps full source counts and meaningful links within the Feishu byte limit',()=>{
  const url='https://example.org/('+('a'.repeat(1900))+')';
  const sources=Array.from({length:52},(_,index)=>({title:'长订阅名称'.repeat(20)+index,feed:{
   count:12,undated:0,articles:[{title:'<at id=all>[标题]',url,publishedAt:'2026-12-01T00:00:00Z'}]
  }}));
  const payload=digestPayload('2026-12-02',sources,'https://reader.example.org');
  const json=JSON.stringify(payload);
  expect(Buffer.byteLength(json)).toBeLessThan(18_000);
  expect(json).toContain('**624**');
  expect(json).toContain('其余 46 个有更新的来源');
  expect(json).toContain('另有 6 个来源有新增');
  expect(json).toContain('&lt;at id=all&gt;');
  expect(json).not.toContain('<at id=all>');
  expect(json).toContain('%28aaaa');
 });
});

it('tests stored credentials through the authenticated Worker and only exposes safe delivery diagnostics',async()=>{
 const webhook='https://open.feishu.cn/open-apis/bot/v2/hook/12345678-1234-1234-1234-123456789012';
 const secret='fixture-signing-secret';
 let providerReply={code:19021,msg:`private details ${webhook} ${secret}`};
 let replyWithRedirect=false;
 let unexpectedRequests=0;
 const feedRequests=new Map<string,number>();
 const digests:unknown[]=[];
 let refreshStage=false;
 const publishedAt=new Date(Date.now()-120_000).toUTCString();
 const deliveries:{url:string;timestamp:string;sign:string;card:{header:{title:{content:string};subtitle:{content:string}}}}[]=[];
 const h=await createHarness({outbound:async request=>{
  const url=new URL(request.url);
  if(url.hostname==='feeds.example.org'){
   const id=url.pathname.split('/').at(-1)!;
   feedRequests.set(id,(feedRequests.get(id)??0)+1);
   if(!url.search)return new Response(null,{status:302,headers:{location:url.pathname+'?feed=1'}});
   if(id==='47')return new Response(null,{status:503});
   const item=id==='0'&&!refreshStage?'<item><title>上次缓存的文章</title><link>https://example.org/old</link><pubDate>'+publishedAt+'</pubDate></item>':Number(id)<9?`<item><title>新文章 ${id}</title><link>https://example.org/article/${id}</link><pubDate>${publishedAt}</pubDate></item>`:'';
   return new Response(`<rss><channel><title>来源 ${id}</title>${item}</channel></rss>`);
  }
  if(request.url!==webhook){unexpectedRequests++;return new Response(null,{status:404});}
  const payload=await request.json() as Omit<typeof deliveries[number],'url'>&{msg_type:string};
  expect(payload.msg_type).toBe('interactive');
  if(payload.card.header.title.content==='Reader｜每日 RSS 简报'){digests.push(payload);return Response.json({code:0});}
  deliveries.push({url:request.url,...payload});
  if(replyWithRedirect)return new Response(null,{status:307,headers:{location:'https://example.test/redirect'}});
  return Response.json(providerReply);
 }});
 try{
  let cookie='';
  const call=(path:string,method='GET',data?:unknown,extra:Record<string,string>={})=>h.fetch('http://localhost'+path,{
   method,headers:{origin:'http://localhost',cookie,'content-type':'application/json',...extra},
   body:data===undefined?undefined:JSON.stringify(data)
  });
  const credentials={email:'feishu@example.test',password:crypto.randomUUID()};
  const bindings=await h.mf.getBindings();
  const bootstrap=await call('/api/admin/bootstrap','POST',{...credentials,name:'Feishu Test'},{'x-bootstrap-secret':String(bindings.ADMIN_BOOTSTRAP_SECRET)});
  expect(bootstrap.ok,await bootstrap.clone().text()).toBe(true);
  const login=await call('/api/auth/sign-in/email','POST',credentials);
  cookie=login.headers.getSetCookie().map(value=>value.split(';')[0]).find(value=>value.startsWith('better-auth.session_token='))??'';
  expect(cookie).not.toBe('');
  const settings='/api/library/rss/feishu';
  const preview=()=>call(settings+'/test','POST',{});
  expect(await (await preview()).json()).toMatchObject({error:{code:'FEISHU_NOT_CONFIGURED'}});
  const saved=await call(settings,'PATCH',{enabled:false,time:'08:00',timezone:'Asia/Shanghai',revision:0,webhook,secret:` ${secret}\n`});
  expect(saved.status,await saved.clone().text()).toBe(200);
  const rejected=await preview();
  expect(rejected.status).toBe(502);
  expect(deliveries).toHaveLength(1);
  expect(deliveries[0].url).toBe(webhook);
  expect(deliveries[0].sign).toBe(await feishuSign(deliveries[0].timestamp,secret));
  expect(deliveries[0].card.header.title.content).toContain('简报测试');
  expect(deliveries[0].card.header.subtitle.content).toContain('示例数据');
  expect(JSON.stringify(deliveries[0])).toContain('其余 2 篇新增文章');
  const reply=await rejected.text();
  expect(JSON.parse(reply)).toMatchObject({error:{code:'FEISHU_REJECTED',providerCode:19021,providerStatus:200}});
  expect(reply).not.toContain(webhook);
  expect(reply).not.toContain(secret);
  expect((await preview()).status).toBe(429);
  expect(deliveries).toHaveLength(1);
  await h.db.prepare('UPDATE library_rss_feishu SET last_test_at=0').run();
  providerReply={code:0,msg:'success'};
  expect(await (await preview()).json()).toEqual({ok:true});
  expect(deliveries).toHaveLength(2);
  await h.db.prepare('UPDATE library_rss_feishu SET last_test_at=0').run();
  replyWithRedirect=true;
  expect(await (await preview()).json()).toMatchObject({error:{code:'FEISHU_REJECTED',providerCode:null,providerStatus:307}});
  expect(deliveries).toHaveLength(3);
  expect(unexpectedRequests).toBe(0);
  const owner=await h.db.prepare('SELECT id FROM user LIMIT 1').first<string>('id');
  await h.db.batch(Array.from({length:49},(_,index)=>h.db.prepare(
   "INSERT INTO library_content_items(id,owner_id,kind,title,source_url,status,saved_at) VALUES(?,?,'newsletter',?,?,?,?)"
  ).bind(`rss-${index}`,owner,`来源 ${index}`,`https://feeds.example.org/rss/${index}`,index===48?'paused':'following',index)));
  const feedUrl='https://feeds.example.org/rss/0';
  const previewFeed=()=>call('/api/library/rss','POST',{url:feedUrl});
  expect(await (await previewFeed()).json()).toMatchObject({items:[{title:'上次缓存的文章'}]});
  refreshStage=true;
  const firstDue=Date.now()-60_000;
  await h.db.prepare('UPDATE library_rss_feishu SET enabled=1,next_run_at=?').bind(firstDue).run();
  const run=()=>call('/__test/feishu-cron');
  const firstRun=await run();
  expect(firstRun.ok,await firstRun.clone().text()).toBe(true);
  expect(feedRequests.size).toBe(48);
  expect(feedRequests.has('48')).toBe(false);
  expect([...feedRequests.values()].reduce((total,count)=>total+count,0)).toBe(98);
  expect(digests).toHaveLength(1);
  expect(await (await previewFeed()).json()).toMatchObject({items:[{title:'新文章 0'},{title:'上次缓存的文章'}]});
  expect(feedRequests.get('0')).toBe(4);

  const digest=JSON.stringify(digests[0]);
  expect(digest).toContain('**48**');
  expect(digest).toContain('**47**');
  expect(digest).toContain('38 个来源无新增');
  expect(digest).toContain('其余 3 个有更新的来源');
  expect(digest).toContain('1 个订阅源更新失败');
  expect(await h.db.prepare('SELECT status,source_count,failed_count,article_count FROM library_rss_feishu_runs').first()).toEqual({
   status:'sent',source_count:48,failed_count:1,article_count:9
  });
  expect((await run()).ok).toBe(true);
  expect(digests).toHaveLength(1);
  const timezone='Asia/Shanghai',time='23:59';
  const later=scheduleNext(Date.now(),time,timezone);
  const expected=localDay(later,timezone)===localDay(firstDue,timezone)?later+86400000:later;
  await h.db.prepare('UPDATE library_rss_feishu SET next_run_at=?').bind(later).run();
  expect(await (await call(settings)).json()).toMatchObject({nextRunAt:expected});
  const updated=await call(settings,'PATCH',{enabled:true,time,timezone,revision:1});
  expect(updated.status).toBe(200);
  expect(await updated.json()).toMatchObject({time,nextRunAt:expected});
  await h.db.prepare('DROP TABLE library_rss_feishu').run();
  const missing=await call(settings);
  expect(missing.status).toBe(503);
  expect(await missing.json()).toMatchObject({error:{code:'FEISHU_MIGRATIONS_REQUIRED'}});
 }finally{await h.dispose();}
});
