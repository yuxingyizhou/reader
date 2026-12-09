import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
import {normalizeCandidate} from '../../../src/lib/bookshelf/normalize';
let h:Awaited<ReturnType<typeof createHarness>>,cookie='',id='',token='';
const post=(path:string,data:unknown,session=cookie)=>h.fetch(`http://localhost${path}`,{method:'POST',headers:{origin:'http://localhost','content-type':'application/json',cookie:session},body:JSON.stringify(data)});
beforeAll(async()=>{
 h=await createHarness({wereadEnabled:true,outbound:async request=>{
  expect(request.url).toBe('https://i.weread.qq.com/api/agent/gateway');const body=await request.json() as any;expect(body).toMatchObject({api_name:'/book/getprogress',bookId:'http-wx-book'});expect(request.headers.get('authorization')).toBe('Bearer wrk-http-fixture');
  return Response.json({bookId:'http-wx-book',book:{progress:1,updateTime:1791676800,readingTime:18000,recordReadingTime:0,isStartReading:1},timestamp:1791676900});
 }});
 const created=await h.fetch('http://localhost/api/admin/bootstrap',{method:'POST',headers:{origin:'http://localhost','content-type':'application/json','x-bootstrap-secret':'test-bootstrap-secret'},body:JSON.stringify({email:'sync@example.com',name:'同步读者',password:'Sync-password-123'})});expect(created.status,await created.text()).toBe(201);
 const login=await post('/api/auth/sign-in/email',{email:'sync@example.com',password:'Sync-password-123'},'');expect(login.status).toBe(200);cookie=login.headers.getSetCookie().map(c=>c.split(';')[0]).filter(c=>c.startsWith('better-auth.session_token=')).at(-1)||'';await login.text();
 const c=normalizeCandidate({title:'HTTP 真实书籍',author:'作者',externalId:'http-wx-book'},'weread',0);
 const imported=await post('/api/rpc',{method:'import_shelf_batch',args:{p_request_id:'http-import',p_rows:[{candidate:c,choice:{rowId:c.rowId,action:'new',status:'want',targetId:null}}]}});expect(imported.status,await imported.clone().text()).toBe(200);id=(await imported.json() as any).data.items[0].id;
});
afterAll(()=>h?.dispose());
it('uses a real account, Worker, coordinator, provider boundary and D1 through both sync stages',async()=>{
 const preview=await post('/api/bookshelf/weread/sync/preview',{apiKey:'wrk-http-fixture',externalIds:['http-wx-book']});expect(preview.status,await preview.clone().text()).toBe(200);const p=(await preview.json() as any).preview;token=p.token;expect(p.rows[0]).toMatchObject({status:'reading',seconds:18000,progress:1});expect(JSON.stringify(p)).not.toContain('wrk-http-fixture');
 const forged=await post('/api/bookshelf/weread/sync/commit',{token:token+'x'});expect(forged.status,await forged.text()).toBe(403);
 const committed=await post('/api/bookshelf/weread/sync/commit',{token});expect(committed.status,await committed.clone().text()).toBe(200);expect((await committed.json() as any).updated).toBe(1);
 const replay=await post('/api/bookshelf/weread/sync/commit',{token});expect((await replay.json() as any).updated).toBe(0);
 const item=await post('/api/rpc',{method:'get_personal_shelf_entry',args:{p_entry_id:id}});expect((await item.json() as any).data).toMatchObject({status:'reading',seconds:0,externalSeconds:18000,amberSeconds:18000});
 expect(await h.db.prepare('SELECT COUNT(*) n FROM daily_totals').first('n')).toBe(0);expect(await h.db.prepare('SELECT COUNT(*) n FROM books').first('n')).toBe(0);
});
it('rejects missing authentication, foreign source ids, and a revoked session before confirmation',async()=>{
 const missing=await post('/api/bookshelf/weread/sync/preview',undefined,'');expect(missing.status,await missing.text()).toBe(401);
 const foreign=await post('/api/bookshelf/weread/sync/preview',{apiKey:'wrk-http-fixture',externalIds:['someone-elses-book']});expect(foreign.status,await foreign.text()).toBe(403);
 const logout=await post('/api/auth/sign-out',{});expect(logout.status,await logout.text()).toBe(200);
 const stale=await post('/api/bookshelf/weread/sync/commit',{token});expect(stale.status,await stale.text()).toBe(401);
});
