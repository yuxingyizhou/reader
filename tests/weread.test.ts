import {it,expect,vi} from 'vitest';
import {loadWereadPreview,readLimitedJson} from '../src/lib/weread/client';
import {handleWereadPreview} from '../src/lib/weread/preview-handler';
const key='wrk-fixture-only';
it('rejects redirect responses without forwarding the personal key to another host',async()=>{
 const fetcher=vi.fn(async(_url:any,init:any)=>{expect(init.redirect).toBe('manual');return new Response(null,{status:302,headers:{location:'https://unexpected.example'}});}) as typeof fetch;
 await expect(loadWereadPreview(key,{fetcher,signal:new AbortController().signal})).rejects.toThrow('UPSTREAM_INVALID');expect(fetcher).toHaveBeenCalledTimes(1);
});
const request=(token='verified',body:unknown={apiKey:key})=>new Request('https://reader.test/api/bookshelf/weread/preview',{method:'POST',headers:{origin: "https://reader.test",cookie:token,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
const deps=()=>({enabled:true,origin: "https://reader.test",resolveActor:async(request:Request)=>{const t=request.headers.get("cookie");return t==='verified'?{userId:'u',sessionId:'session',role: "user" as const,isAnonymous:false}:t==='guest'?{userId:'g',sessionId:'guest',role: "user" as const,isAnonymous:true}:null;},allowPreview:async()=>{},load:vi.fn(async()=>({items:[],total:0,invalid:0,detected:{ebooks:0,albums:0,articleCollection:false},warnings:[]}))});
it('requires verified site identity, limits body, keeps errors fixed and no-store',async()=>{
 const d=deps();for(const [token,status] of [['forged',401],['guest',403]] as const){const r=await handleWereadPreview(request(token),d);expect(r.status).toBe(status);expect(r.headers.get('cache-control')).toBe('no-store');}
 expect((await handleWereadPreview(request(),{...d,enabled:false})).status).toBe(503);
 expect((await handleWereadPreview(request('verified',{apiKey:'x'.repeat(5000)}),d)).status).toBe(413);
 expect((await handleWereadPreview(request('verified',{apiKey:'bad'}),d)).status).toBe(400);
 const r=await handleWereadPreview(request(),{...d,allowPreview:async()=>{throw Error('RATE_LIMITED '+key);}});expect(r.status).toBe(429);expect(await r.text()).not.toContain(key);
 expect(d.load).not.toHaveBeenCalled();
});
it('uses flat fixed gateway, full 600-book preview, only five progress calls, concurrency two and percentage units',async()=>{
 const calls:{url:string;body:any}[]=[],books=Array.from({length:600},(_,i)=>({bookId:String(i),title:`书${i}`,author:'人',readUpdateTime:600-i,finishReading:i===8?1:0,secret:i===0?1:0}));
 let concurrent=0,max=0;
 const fetcher=vi.fn(async(url:any,init:any)=>{expect(init.redirect).toBe('manual');const b=JSON.parse(init.body);calls.push({url:String(url),body:b});if(b.api_name==='/shelf/sync')return Response.json({books,albums:[{}],mp:{name:'文章'}});concurrent++;max=Math.max(max,concurrent);await new Promise(r=>setTimeout(r,5));concurrent--;return Response.json({book:{progress:b.bookId==='0'?1:100,finishTime:b.bookId==='0'?0:1748563200,recordReadingTime:999999}});}) as typeof fetch;
 const p=await loadWereadPreview(key,{fetcher,signal:new AbortController().signal});expect(p.items).toHaveLength(600);expect(p.items[0]).toMatchObject({status:'reading',externalProgress:1,sourcePrivate:true});expect(p.items[1].status).toBe('read');expect(p.detected).toEqual({ebooks:600,albums:1,articleCollection:true});expect(max).toBeLessThanOrEqual(2);expect(calls).toHaveLength(6);expect(calls[0]).toEqual({url:'https://i.weread.qq.com/api/agent/gateway',body:{api_name:'/shelf/sync',skill_version:'1.0.6'}});
 expect(JSON.stringify(p)).not.toContain('999999');expect(JSON.stringify(p)).not.toContain(key);
});
it('accepts shelf and progress data alongside an upgrade notice without retrying',async()=>{
 const books=[{bookId:'1',title:'书',author:'人'}];
 const upgrade_info={message:'upgrade'};
 const fetcher=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>Response.json(
  JSON.parse(String(init?.body)).api_name==='/shelf/sync'
   ?{books,upgrade_info}
   :{book:{progress:32},upgrade_info}
 ));
 const preview=await loadWereadPreview(key,{fetcher,signal:new AbortController().signal});
 expect(preview.items[0]).toMatchObject({externalId:'1',status:'reading',externalProgress:32});
 expect(preview.warnings).toEqual([]);
 expect(fetcher).toHaveBeenCalledTimes(2);
});
it('rejects missing shelf data, provider errors and malformed or oversized JSON without exposing upstream details',async()=>{
 for(const data of [{upgrade_info:{message:'upgrade'}},{books:[],errcode:3,errmsg:key}])await expect(loadWereadPreview(key,{fetcher:async()=>Response.json(data),signal:new AbortController().signal})).rejects.toThrow('UPSTREAM_INVALID');
 await expect(readLimitedJson(new Response('not json'),100)).rejects.toThrow('UPSTREAM_INVALID');
 await expect(readLimitedJson(new Response('x'.repeat(101)),100)).rejects.toThrow('RESPONSE_TOO_LARGE');
 const d=deps(),r=await handleWereadPreview(request(),{...d,load:async()=>{throw Error(key);}});expect(r.status).toBe(502);expect(await r.text()).not.toContain(key);
});
it('100 percent without finishTime stays pending and missing progress only warns',async()=>{
 const books=[{bookId:'1',title:'书',author:'人',finishReading:0}];
 const preview=await loadWereadPreview(key,{fetcher:async(_url,init)=>Response.json(JSON.parse(String(init?.body)).api_name==='/shelf/sync'?{books}:{book:{progress:100}}),signal:new AbortController().signal});expect(preview.items[0].status).toBeNull();
 const failed=await loadWereadPreview(key,{fetcher:async(_url,init)=>Response.json(JSON.parse(String(init?.body)).api_name==='/shelf/sync'?{books}:{errcode:1}),signal:new AbortController().signal});expect(failed.warnings).toHaveLength(1);expect(failed.items[0].status).toBeNull();
 const missing=await loadWereadPreview(key,{fetcher:async(_url,init)=>Response.json(JSON.parse(String(init?.body)).api_name==='/shelf/sync'?{books}:{upgrade_info:{}}),signal:new AbortController().signal});
 expect(missing.warnings).toHaveLength(1);expect(missing.items[0].status).toBeNull();
});
