import {afterEach,expect,it,vi} from 'vitest';
import {routeMusic} from '../../src/server/cloudflare/music/router';
import {errorResponse} from '../../src/server/cloudflare/errors';

const {rate}=vi.hoisted(()=>({rate:vi.fn(async()=>({allowed:true,retryAfterSeconds:0}))}));
vi.mock('../../src/server/cloudflare/auth',()=>({authRuntime:()=>({resolveActor:async()=>({userId:'configuration-user',sessionId:'configuration-session',isAnonymous:false}),consumeMusicRate:rate})}));
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks();});
const valid={APP_ORIGIN:'http://localhost',MUSIC_ENABLED:'true',MUSIC_CREDENTIAL_KEY:btoa('a'.repeat(32)),NETEASE_API_BASE:'https://music-api.example.com'};
const database=()=>({prepare:vi.fn(()=>({bind:()=>({first:async()=>null})})),batch:vi.fn(async()=>[{meta:{changes:1}},{meta:{changes:1}}])});
async function call(env:any,action:string){try{return await routeMusic(new Request('http://localhost/api/music/netease/'+action,action==='connection'?{}:{method:'POST',headers:{origin:'http://localhost','content-type':'application/json'},body:'{}'}),env);}catch(e){return errorResponse(e);}}

it.each([
 ['MUSIC_CREDENTIAL_KEY','','MUSIC_CREDENTIAL_KEY_MISSING'],
 ['NETEASE_API_BASE','','MUSIC_API_BASE_MISSING'],
 ['MUSIC_CREDENTIAL_KEY','not-a-base64-key','MUSIC_CREDENTIAL_KEY_INVALID'],
 ['MUSIC_CREDENTIAL_KEY',btoa('too-short'),'MUSIC_CREDENTIAL_KEY_INVALID'],
 ['NETEASE_API_BASE','http://music-api.example.com','MUSIC_API_BASE_INVALID'],
 ['NETEASE_API_BASE','https://music-api.example.com/?token=private','MUSIC_API_BASE_INVALID'],
])('reports invalid %s before attempting QR generation or consuming quota',async(field,value,code)=>{
 const db=database(),env={...valid,[field]:value,DB:db},upstream=vi.fn(async(input:string)=>Response.json({code:200,data:new URL(input).pathname==='/login/qr/key'?{unikey:'PRIVATE_UPSTREAM_KEY'}:{qrimg:'data:image/png;base64,aGVsbG8='}}));vi.stubGlobal('fetch',upstream);
 const state=await (await call(env,'connection')).json();expect(state).toEqual({enabled:false,connected:false,requiresLogin:false,configurationError:code});
 for(let i=0;i<6;i++){const response=await call(env,'qr');expect(response.status).toBe(503);expect(await response.json()).toMatchObject({error:{code,retryable:false}});}
 expect(rate).not.toHaveBeenCalled();expect(upstream).not.toHaveBeenCalled();expect(db.batch).not.toHaveBeenCalled();if(value)expect(JSON.stringify(state)).not.toContain(value);
});
it('keeps disconnect available while configuration is invalid',async()=>{
 const db={prepare:vi.fn(()=>({bind:()=>({})})),batch:vi.fn(async()=>[])},env={...valid,MUSIC_CREDENTIAL_KEY:'invalid',DB:db};
 expect((await call(env,'disconnect')).status).toBe(200);expect(db.batch).toHaveBeenCalledTimes(1);expect(rate).not.toHaveBeenCalled();
});
it('accepts a valid 32-byte key and terminal boundary whitespace without exposing configuration',async()=>{
 const env={...valid,MUSIC_CREDENTIAL_KEY:'\uFEFF  '+valid.MUSIC_CREDENTIAL_KEY+'\r\n',DB:database()};
 expect(await (await call(env,'connection')).json()).toEqual({enabled:true,connected:false,requiresLogin:false});
 const upstream=vi.fn(async(input:string)=>Response.json({code:200,data:new URL(input).pathname==='/login/qr/key'?{unikey:'PRIVATE_UPSTREAM_KEY'}:{qrimg:'data:image/png;base64,aGVsbG8='}}));vi.stubGlobal('fetch',upstream);
 const response=await call(env,'qr');expect(response.status).toBe(200);expect(await response.text()).not.toContain('PRIVATE_UPSTREAM_KEY');expect(upstream).toHaveBeenCalledTimes(2);
});
