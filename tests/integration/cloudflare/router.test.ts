import {beforeAll,afterAll,expect,it} from 'vitest';
import {createHarness} from './harness';
let h:Awaited<ReturnType<typeof createHarness>>;
const fetch:typeof h.fetch=(...args)=>h.fetch(...args);
beforeAll(async()=>{h=await createHarness();});afterAll(()=>h?.dispose());
it('routes readiness, safe configuration and unknown APIs without secrets',async()=>{
 expect((await fetch('http://localhost/api/healthz')).status).toBe(200);
 expect(await (await fetch('http://localhost/api/readyz')).json()).toEqual({status:'ready',version:6});
 const config=await (await fetch('http://localhost/api/bookshelf/config')).json();expect(config).toEqual({registrationEnabled:false,mailEnabled:false,wereadImportEnabled:false});
 expect((await fetch('http://localhost/api/unknown')).status).toBe(404);
 expect((await fetch('http://localhost/api/rpc')).status).toBe(405);
 await h.db.prepare('DELETE FROM schema_version WHERE version=6').run();expect((await fetch('http://localhost/api/readyz')).status).toBe(503);await h.db.prepare('INSERT INTO schema_version VALUES(6,?)').bind(Date.now()).run();
});
it('routes both sync stages through the same-origin authenticated coordinator',async()=>{
 for(const stage of ['preview','commit']){
  const url=`http://localhost/api/bookshelf/weread/sync/${stage}`;
  const get=await fetch(url);await get.text();expect(get.status).toBe(405);
  const cross=await fetch(url,{method:'POST',headers:{origin:'https://evil.example'}});await cross.text();expect(cross.status).toBe(403);
  const r=await fetch(url,{method:'POST',headers:{origin:'http://localhost','content-type':'application/json'}});expect(r.status).toBe(503);expect(await r.text()).toContain('DISABLED');
 }
});
it('rejects cross-origin RPC, large bodies, unknown methods and forged actor args',async()=>{
 const call=(body:string,origin='http://localhost')=>h.fetch('http://localhost/api/rpc',{method:'POST',headers:{origin,'content-type':'application/json'},body});
 expect((await call('{}','https://evil.example')).status).toBe(403);
 expect((await call(JSON.stringify({method:'whatever',args:{}}))).status).toBe(404);
 expect((await call(JSON.stringify({method:'reading_summary',args:{userId:'forged'}}))).status).toBe(400);
 expect((await call(JSON.stringify({method:'reading_summary',args:{p_padding:'x'.repeat(70000)}}))).status).toBe(413);
 expect((await call(JSON.stringify({method:'reading_summary',args:{}}))).status).toBe(401);
});
