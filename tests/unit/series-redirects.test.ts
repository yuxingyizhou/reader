import {afterEach,expect,it,vi} from 'vitest';
import type {Env} from '../../src/server/cloudflare/env';
import {openList} from '../../src/server/cloudflare/series/openlist';

const site='https://books.example.org';
const cdn='https://edge.example.org';
const env={SERIES_PUBLIC_HTTPS:true,SERIES_OPENLIST_ORIGINS:site} as Env;
const client=(config:Env)=>openList(config,site,{username:'reader',password:'test'});
afterEach(()=>vi.unstubAllGlobals());

function upstream(...locations:string[]){
 const requests:Request[]=[];
 vi.stubGlobal('fetch',async(input:string,init:RequestInit)=>{
  requests.push(new Request(input,init));
  const location=locations.shift();
  return location?new Response(null,{status:302,headers:{location}}):
   new Response('abc',{status:206,headers:{'Content-Range':'bytes 2-4/10','Content-Type':'application/octet-stream'}});
 });
 return requests;
}
function read(config=env,kind:'pdf'|'audio'='pdf'){
 return client(config).media('/file',kind,10,new Request(site,{headers:{Range:'bytes=2-4'}}));
}

it.each(['audio','pdf'] as const)('streams %s across dynamic CDNs without sharing credentials',async kind=>{
 const requests=upstream(cdn+'/start','https://other.example.org/path/key','file?sign=ab%2Bc');
 const response=await read(env,kind);
 expect(response.status).toBe(206);
 expect(await response.text()).toBe('abc');
 expect(requests[3].url).toBe('https://other.example.org/path/file?sign=ab%2Bc');
 requests.forEach((r,i)=>{
  expect(r.redirect).toBe('manual');
  expect(r.headers.get('range')).toBe('bytes=2-4');
  expect(r.headers.has('authorization')).toBe(i===0);
 });
});
it.each(['http://example.org','https://127.1','https://[::1]','https://x.local','https://user@edge.example.org','https://edge.example.org/#fragment'])('blocks unsafe second hop %s',async url=>{
 const requests=upstream(cdn,url);
 await expect(read()).rejects.toMatchObject({code:'SERIES_REDIRECT'});
 expect(requests).toHaveLength(2);
});
it('enforces optional restrictions at every hop and keeps Worker defaults closed',async()=>{
 const requests=upstream(cdn,site);
 await expect(read({...env,SERIES_MEDIA_REDIRECT_ORIGINS:cdn})).rejects.toMatchObject({code:'SERIES_REDIRECT'});
 expect(requests).toHaveLength(2);
 for(const config of [{...env,SERIES_PUBLIC_HTTPS:false},{...env,SERIES_MEDIA_REDIRECT_ORIGINS:'invalid'}]){
  const denied=upstream(cdn);
  await expect(read(config)).rejects.toMatchObject({code:'SERIES_REDIRECT'});
  expect(denied).toHaveLength(1);
 }
});
it('limits media redirects to five and never follows directory redirects',async()=>{
 const requests=upstream(...Array(6).fill(cdn));
 await expect(read()).rejects.toMatchObject({code:'SERIES_REDIRECT'});
 expect(requests).toHaveLength(6);
 const directory=upstream(cdn);
 await expect(client(env).list('/',new AbortController().signal)).rejects.toMatchObject({code:'SERIES_REDIRECT'});
 expect(directory).toHaveLength(1);
});
