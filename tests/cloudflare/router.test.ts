import {beforeAll,afterAll,expect,it} from 'vitest';
import {createHarness} from './harness';
let h:Awaited<ReturnType<typeof createHarness>>;
beforeAll(async()=>{h=await createHarness();});afterAll(()=>h?.dispose());
it('routes readiness, safe configuration and unknown APIs without secrets',async()=>{
 expect((await h.fetch('http://localhost/api/healthz')).status).toBe(200);
 expect(await (await h.fetch('http://localhost/api/readyz')).json()).toEqual({status:'ready',version:4});
 const config=await (await h.fetch('http://localhost/api/bookshelf/config')).json();expect(config).toEqual({registrationEnabled:false,mailEnabled:false,wereadImportEnabled:false});
 expect((await h.fetch('http://localhost/api/unknown')).status).toBe(404);
 expect((await h.fetch('http://localhost/api/rpc')).status).toBe(405);
 await h.db.prepare('DELETE FROM schema_version WHERE version=4').run();expect((await h.fetch('http://localhost/api/readyz')).status).toBe(503);await h.migrate();
});
it('rejects cross-origin RPC, large bodies, unknown methods and forged actor args',async()=>{
 const call=(body:string,origin='http://localhost')=>h.fetch('http://localhost/api/rpc',{method:'POST',headers:{origin,'content-type':'application/json'},body});
 expect((await call('{}','https://evil.example')).status).toBe(403);
 expect((await call(JSON.stringify({method:'whatever',args:{}}))).status).toBe(404);
 expect((await call(JSON.stringify({method:'reading_summary',args:{userId:'forged'}}))).status).toBe(400);
 expect((await call(JSON.stringify({method:'reading_summary',args:{p_padding:'x'.repeat(70000)}}))).status).toBe(413);
 expect((await call(JSON.stringify({method:'reading_summary',args:{}}))).status).toBe(401);
});
