import {describe,expect,it} from 'vitest';
import {createHmac} from 'node:crypto';
import {articlesInWindow,digestPayload,feishuSign,localDay,scheduleNext,validateWebhook} from '../../src/server/cloudflare/library/rss-feishu';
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
  expect(JSON.stringify(digestPayload('2026-12-02',[{title:'Test',articles:articlesInWindow(items,end),failed:false,undated:1}],0,'https://reader.example.org'))).toContain('新增 2 篇');
 });
});

it('tests stored credentials through the authenticated Worker and only exposes safe delivery diagnostics',async()=>{
 const webhook='https://open.feishu.cn/open-apis/bot/v2/hook/12345678-1234-1234-1234-123456789012';
 const secret='fixture-signing-secret';
 let providerReply={code:19021,msg:`private details ${webhook} ${secret}`};
 let replyWithRedirect=false;
 let unexpectedRequests=0;
 const deliveries:{url:string;timestamp:string;sign:string;content:{text:string}}[]=[];
 const h=await createHarness({outbound:async request=>{
  if(request.url!==webhook){unexpectedRequests++;return new Response(null,{status:404});}
  const payload=await request.json() as {timestamp:string;sign:string;content:{text:string}};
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
  expect(deliveries[0].content.text).toContain('Reader');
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
  await h.db.prepare('DROP TABLE library_rss_feishu').run();
  const missing=await call(settings);
  expect(missing.status).toBe(503);
  expect(await missing.json()).toMatchObject({error:{code:'FEISHU_MIGRATIONS_REQUIRED'}});
 }finally{await h.dispose();}
});
