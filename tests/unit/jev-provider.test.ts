import {it,expect,vi} from 'vitest';
import {recommendWithJev,chooseJevCandidates} from '../../src/server/cloudflare/library/jev/jev-provider';
const books=[{id:'a',title:'深夜的孤独',author:'作者',intro:'城市生活'},{id:'b',title:'计算机原理',author:'工程师'}];
it('keeps Chinese text and sends official typed Noul request without private fields',async()=>{
 const key=crypto.randomUUID(),fetcher=vi.fn(async()=>new Response(JSON.stringify({answers:{b0:{type:'noul',noul:.8},b1:{type:'noul',noul:.2},foreign:{type:'noul',noul:.99}}})));
 expect(await recommendWithJev(key,'jev-latest','孤独',books,{fetcher:fetcher as typeof fetch,signal:new AbortController().signal})).toEqual([{id:'a',score:.8}]);
 const [url,options]=fetcher.mock.calls[0] as unknown as [string,RequestInit],body=JSON.parse(String(options.body));expect(url).toBe('https://api.typesafe.ai/v1/systemone');expect(body.model).toBe('jev-latest');expect(body.questions.b0.type).toBe('noul');expect(body.questions.b0.instructions.title).toBe('深夜的孤独');expect(options.redirect).toBe('manual');expect(JSON.stringify(body)).not.toContain(key);
});
it('keeps all candidates while preserving Chinese keyword recall',()=>{const source=Array.from({length:200},(_,i)=>({id:String(i),title:i===199?'孤独的哲学':'其他书',author:'作者'}));expect(chooseJevCandidates('孤独',source).length).toBe(200);expect(chooseJevCandidates('孤独',source).some(b=>b.id==='199')).toBe(true);});
it('rejects malformed scores and hides provider error bodies',async()=>{
 const f=async()=>new Response(JSON.stringify({answers:{recommendation:{type:'choice',probabilities:{foreign:1,a:'0.8'}}}}));await expect(recommendWithJev(crypto.randomUUID(),'jev-latest','query',books,{fetcher:f as typeof fetch,signal:new AbortController().signal})).rejects.toThrow('JEV_UPSTREAM_INVALID');
 await expect(recommendWithJev(crypto.randomUUID(),'jev-latest','query',books,{fetcher:(async()=>new Response('credential and account',{status:401})) as typeof fetch,signal:new AbortController().signal})).rejects.toThrow('JEV_KEY_REJECTED');
});
it('never calls provider for empty candidates',async()=>{const f=vi.fn();expect(await recommendWithJev(crypto.randomUUID(),'jev-latest','query',[],{fetcher:f as typeof fetch,signal:new AbortController().signal})).toEqual([]);expect(f).not.toHaveBeenCalled();});

it('scores beyond book 500 and declines unrelated requests',async()=>{
 const catalog=Array.from({length:521},(_,i)=>({id:String(i),title:i===520?'独居随笔':'数理基础',author:'甲'}));
 const fetcher=async(_url:unknown,init?:RequestInit)=>{
  const {state,questions}=JSON.parse(String(init?.body));
  expect(Object.keys(questions).length).toBeLessThanOrEqual(24);
  return Response.json({answers:Object.fromEntries(Object.keys(questions).map(id=>[id,{type:'noul',noul:state.reader_request==='孤独'&&questions[id].instructions.title==='独居随笔'?.76:.12}]))});
 };
 const ask=(query:string)=>recommendWithJev('test','jev-latest',query,catalog,{fetcher:fetcher as typeof fetch,signal:new AbortController().signal});
 expect(await ask('孤独')).toEqual([{id:'520',score:.76}]);
 expect(await ask('潜水')).toEqual([]);
});
