import {beforeAll,afterAll,it,expect} from 'vitest';
import {createHarness} from './harness';
let h:Awaited<ReturnType<typeof createHarness>>,cookie='',owner='',total=1200;
let gate:Promise<void>|null=null,reached:()=>void=()=>{};
const call=(path:string,method='GET',body?:unknown,origin='http://localhost',auth=cookie)=>h.fetch('http://localhost'+path,{method,headers:{cookie:auth,origin,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
const endpoint='/api/library/weread/annual';
beforeAll(async()=>{
 h=await createHarness({wereadEnabled:true,outbound:async()=>{const value=total;reached();await gate;return Response.json({totalReadTime:value,secret:'provider-private'});}});
 const email=`${crypto.randomUUID()}@example.test`,password=crypto.randomUUID();
 await h.fetch('http://localhost/api/admin/bootstrap',{method:'POST',headers:{origin:'http://localhost','content-type':'application/json','x-bootstrap-secret':'test-bootstrap-secret'},body:JSON.stringify({email,name:'Annual',password})});
 const r=await call('/api/auth/sign-in/email','POST',{email,password});cookie=r.headers.getSetCookie().map(c=>c.split(';')[0]).find(c=>c.startsWith('better-auth.session_token='))||'';
 owner=((await (await call('/api/session')).json()) as any).user.id;
});
afterAll(async()=>h?.dispose());
it('requires formal authentication and same-origin writes',async()=>{
 expect((await call(endpoint+'?year=2025','GET',undefined,'http://localhost','')).status).toBe(401);
 expect((await call(endpoint,'POST',{year:2025,apiKey:'wrk-synthetic'},'https://evil.test')).status).toBe(403);
 expect((await call(endpoint+'?year=1999')).status).toBe(400);
 const guest=await call('/api/auth/sign-in/anonymous','POST',{},'http://localhost','');const guestCookie=guest.headers.getSetCookie().map(c=>c.split(';')[0]).find(c=>c.startsWith('better-auth.session_token='))||'';
 expect((await call(endpoint+'?year=2025','GET',undefined,'http://localhost',guestCookie)).status).toBe(403);
});
it('persists normalized private reports, is idempotent, and accepts smaller absolute corrections',async()=>{
 expect(await (await call(endpoint+'?year=2025')).json()).toEqual({report:null,snapshotRevision:0});
 const save=await call(endpoint,'POST',{year:2025,apiKey:'wrk-synthetic'});expect(save.status,await save.clone().text()).toBe(200);
 const first=await save.json() as any;expect(first.snapshotRevision).toBe(1);expect(first.report.totalReadSeconds).toBe(1200);
 expect(await (await call(endpoint+'?year=2025')).json()).toEqual(first);
 const email=`${crypto.randomUUID()}@example.test`,password=crypto.randomUUID();
 expect((await call('/api/admin/users','POST',{email,name:'Other',password})).status).toBe(201);
 const login=await call('/api/auth/sign-in/email','POST',{email,password},'http://localhost','');const other=login.headers.getSetCookie().map(c=>c.split(';')[0]).find(c=>c.startsWith('better-auth.session_token='))||'';
 expect(await (await call(endpoint+'?year=2025','GET',undefined,'http://localhost',other)).json()).toEqual({report:null,snapshotRevision:0});
 expect((await call(endpoint,'DELETE',{year:2025,expectedRevision:1},'http://localhost',other)).status).toBe(409);
 expect((await call('/api/library/reading/annual?year=2025','GET',undefined,'http://localhost',other)).status).toBe(200);
 expect(await (await call(endpoint,'POST',{year:2025,apiKey:'wrk-synthetic',expectedRevision:1})).json()).toEqual(first);
 total=180;const updated=await (await call(endpoint,'POST',{year:2025,apiKey:'wrk-synthetic',expectedRevision:1})).json() as any;expect(updated.snapshotRevision).toBe(2);expect(updated.report.totalReadSeconds).toBe(180);
 const row=await h.db.prepare('SELECT * FROM library_weread_annual_snapshots WHERE owner_id=?').bind(owner).first();expect(JSON.stringify(row)).not.toMatch(/wrk-synthetic|provider-private/);
 expect((await call(endpoint,'DELETE',{year:2025,expectedRevision:1})).status).toBe(409);
 expect(await (await call(endpoint,'DELETE',{year:2025,expectedRevision:2})).json()).toEqual({report:null,snapshotRevision:3});
});
it('keeps a tombstone even when deleting an empty year and rejects late upstream results',async()=>{
 await h.db.prepare('DELETE FROM rate_limits WHERE id=?').bind(`library-annual:${owner}`).run();
 let release!:()=>void;gate=new Promise(r=>release=r);const started=new Promise<void>(r=>reached=r);
 const pending=call(endpoint,'POST',{year:2024,apiKey:'wrk-synthetic'});await started;
 expect(await (await call(endpoint,'DELETE',{year:2024,expectedRevision:0})).json()).toEqual({report:null,snapshotRevision:1});
 release();gate=null;expect((await pending).status).toBe(409);
 expect(await (await call(endpoint+'?year=2024')).json()).toEqual({report:null,snapshotRevision:1});
});
it('rejects a concurrent older fetch after another report has saved',async()=>{
 await h.db.prepare('DELETE FROM rate_limits WHERE id=?').bind(`library-annual:${owner}`).run();
 let release!:()=>void;gate=new Promise(r=>release=r);const started=new Promise<void>(r=>reached=r);
 total=800;const pending=call(endpoint,'POST',{year:2022,apiKey:'wrk-synthetic'});await started;
 gate=null;total=900;
 const current=await (await call(endpoint,'POST',{year:2022,apiKey:'wrk-synthetic'})).json() as any;expect(current.snapshotRevision).toBe(1);
 release();expect((await pending).status).toBe(409);
 expect((await (await call(endpoint+'?year=2022')).json() as any).report.totalReadSeconds).toBe(900);
});
it.each([false,true])('supersedes an older fetch even when the newer attempt leaves facts unchanged (newer fails: %s)',async newerFails=>{
 await h.db.prepare('DELETE FROM rate_limits WHERE id=?').bind(`library-annual:${owner}`).run();
 const year=newerFails?2019:2020;
 total=900;const original=await (await call(endpoint,'POST',{year,apiKey:'wrk-synthetic'})).json() as any;expect(original.snapshotRevision).toBe(1);
 let release!:()=>void;gate=new Promise(r=>release=r);const started=new Promise<void>(r=>reached=r);
 total=700;const pending=call(endpoint,'POST',{year,apiKey:'wrk-synthetic',expectedRevision:1});await started;
 gate=null;total=newerFails?-1:900;
 const newer=await call(endpoint,'POST',{year,apiKey:'wrk-synthetic',expectedRevision:1});
 release();
 expect(newer.status).toBe(newerFails?502:200);if(!newerFails)expect(await newer.json()).toEqual(original);
 expect((await pending).status).toBe(409);
 expect(await (await call(endpoint+`?year=${year}`)).json()).toEqual(original);
});
it('keeps reports private between owners and available while provider access is disabled',async()=>{
 const {routeWereadAnnual}=await import('../../../src/server/cloudflare/library/weread-annual');
 const actor={userId:owner,sessionId:'synthetic-session',isAnonymous:false,role:'admin'};
 const env={DB:h.db,WEREAD_IMPORT_ENABLED:'false',APP_ORIGIN:'http://localhost',AUTH_RUNTIME:{idFromName:()=>'',get:()=>({resolveActor:async()=>actor})}} as any;
 const get=()=>new Request('http://localhost'+endpoint+'?year=2025');
 expect(await (await routeWereadAnnual(get(),env)).json()).toEqual({report:null,snapshotRevision:3});
 actor.userId='another-owner';expect(await (await routeWereadAnnual(get(),env)).json()).toEqual({report:null,snapshotRevision:0});
 actor.userId=owner;expect((await routeWereadAnnual(new Request('http://localhost'+endpoint,{method:'POST',headers:{origin:'http://localhost','content-type':'application/json'},body:JSON.stringify({apiKey:'wrk-synthetic',year:2025})}),env)).status).toBe(503);
});
it('aggregates only qualified visit segments across Shanghai midnight, independent of visible shelf rows',async()=>{
 const start=Date.parse('2024-12-31T15:59:50Z'),room=await h.db.prepare('SELECT id FROM rooms LIMIT 1').first('id');
 for(const [id,seconds] of [['qualified',600],['short',599]] as const){
  await h.db.prepare("INSERT INTO reading_visits(id,user_id,room_id,client_id,epoch,seat_no,state,started_at,ended_at,last_tick,last_activity,lease_until,seconds) VALUES(?,?,?,'client','epoch',1,'reading',?,?,?, ?,?,?)").bind(id,owner,room,start,start+20000,start,start,start,seconds).run();
  await h.db.prepare('INSERT INTO reading_segments(id,visit_id,user_id,started_at,ended_at,seconds) VALUES(?,?,?,?,?,20)').bind(id,id,owner,start,start+20000).run();
 }
 const result=await (await call('/api/library/reading/annual?year=2025')).json() as any;
 expect(result.year).toBe(2025);expect(result.timeSeconds).toBe(10);expect(result.readDays).toBe(1);expect(result.months).toEqual([10,...Array(11).fill(0)]);expect(result.daily).toEqual([{date:'2025-01-01',seconds:10}]);expect(Number.isFinite(Date.parse(result.asOf))).toBe(true);
 await h.db.prepare("DELETE FROM reading_visits WHERE id='qualified'").run();expect((await (await call('/api/library/reading/annual?year=2025')).json() as any).timeSeconds).toBe(0);
});
it('requires the snapshot migration for readiness',async()=>{
 expect((await call('/api/readyz')).status).toBe(200);
 await h.db.prepare('ALTER TABLE library_weread_annual_snapshots RENAME TO held_snapshots').run();
 try{expect((await call('/api/readyz')).status).toBe(503);}finally{await h.db.prepare('ALTER TABLE held_snapshots RENAME TO library_weread_annual_snapshots').run();}
});
it('rejects an upstream result after its session has been revoked',async()=>{
 await h.db.prepare('DELETE FROM rate_limits WHERE id=?').bind(`library-annual:${owner}`).run();
 total=180;
 let release!:()=>void;gate=new Promise(r=>release=r);const started=new Promise<void>(r=>reached=r);
 const pending=call(endpoint,'POST',{year:2023,apiKey:'wrk-synthetic'});await started;
 await h.db.prepare('DELETE FROM session WHERE userId=?').bind(owner).run();release();gate=null;
 expect((await pending).status).toBe(401);expect(await h.db.prepare('SELECT report_json,revision FROM library_weread_annual_snapshots WHERE owner_id=? AND year=2023').bind(owner).first()).toEqual({report_json:null,revision:0});
});
it('rolls back an annual transaction if its authenticated session is revoked before commit',async()=>{
 const {libraryMutate}=await import('../../../src/server/cloudflare/library/service');const {normalizeWereadAnnual}=await import('../../../src/lib/weread/annual');
 await h.db.prepare('INSERT INTO session(id,userId,token,expiresAt,createdAt,updatedAt) VALUES(?,?,?,?,?,?)').bind('held-annual-session',owner,'synthetic-held-token',Date.now()+60000,Date.now(),Date.now()).run();
 const actor={userId:owner,sessionId:'held-annual-session',isAnonymous:false,role:'admin' as const};
 const reserved=await libraryMutate(h.db,actor,'annual-reserve','',{year:2021},Date.now(),true) as {fetchGeneration:number};
 let release!:()=>void,entered!:()=>void;const wait=new Promise<void>(r=>release=r),started=new Promise<void>(r=>entered=r);
 const db={prepare:h.db.prepare.bind(h.db),batch:async(statements:D1PreparedStatement[])=>{entered();await wait;return h.db.batch(statements);}} as D1Database;
 const pending=libraryMutate(db,actor,'annual.save','',{year:2021,expectedRevision:0,fetchGeneration:reserved.fetchGeneration,expectedUserId:owner,expectedSessionId:'held-annual-session',report:normalizeWereadAnnual({totalReadTime:60},2021)},Date.now(),true).then(()=>null,e=>e);
 await started;await h.db.prepare("DELETE FROM session WHERE id='held-annual-session'").run();release();expect((await pending)?.message).toContain('UNAUTHENTICATED');
 expect(await h.db.prepare('SELECT report_json,revision FROM library_weread_annual_snapshots WHERE owner_id=? AND year=2021').bind(owner).first()).toEqual({report_json:null,revision:0});
});
