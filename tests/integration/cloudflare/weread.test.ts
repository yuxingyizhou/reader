import {expect,it,vi} from 'vitest';
import {handleWereadPreview} from '../../../src/lib/weread/preview-handler';
import {createHarness} from './harness';
import {rateStatement} from '../../../src/server/cloudflare/rate-limits';
import {write} from '../../../src/server/cloudflare/reading/reading';
import type {Actor} from '../../../src/server/cloudflare/protocol';
const actor:Actor={userId:'formal',sessionId:'session',isAnonymous:false,role:'user'};
const preview={items:[],total:0,invalid:0,detected:{ebooks:0,albums:0,articleCollection:false},warnings:[]};
const request=(cookie='valid',origin='https://reader.test')=>new Request('https://reader.test/api/bookshelf/weread/preview',{method:'POST',headers:{origin,cookie,'content-type':'application/json',authorization:'Bearer forged'},body:JSON.stringify({apiKey:'wrk-fixture-only'})});
const deps=()=>({enabled:true,origin:'https://reader.test',resolveActor:async(r:Request)=>r.headers.get('cookie')==='valid'?actor:null,allowPreview:async(_actor:Actor)=>{},load:vi.fn(async()=>preview)});
it('authenticates by cookie only, rejects cross-origin and guests, never echoes keys',async()=>{
 const d=deps();expect((await handleWereadPreview(request(''),d)).status).toBe(401);expect((await handleWereadPreview(request('valid','https://evil.test'),d)).status).toBe(403);
 expect((await handleWereadPreview(request(),{...d,resolveActor:async()=>({...actor,isAnonymous:true})})).status).toBe(403);
 const fail=await handleWereadPreview(request(),{...d,load:async()=>{throw Error('wrk-fixture-only private upstream message');}});expect(fail.status).toBe(502);expect(await fail.text()).not.toContain('wrk-fixture');expect(fail.headers.get('cache-control')).toBe('no-store');
});
it('allows three previews per minute with real D1 durable accounting',async()=>{
 const h=await createHarness();try{
  const d={...deps(),allowPreview:async(a:Actor)=>{await write(h.db,[await rateStatement(h.db,`weread:${a.userId}`,3,1000)]);}};
  for(let i=0;i<3;i++)expect((await handleWereadPreview(request(),d)).status).toBe(200);
  const fourth=await handleWereadPreview(request(),d);expect(fourth.status).toBe(429);expect(d.load).toHaveBeenCalledTimes(3);
  expect(await h.db.prepare("SELECT COUNT(*) n FROM rate_limits WHERE instr(id,'wrk-')>0").first('n')).toBe(0);
 }finally{await h.dispose();}
});
