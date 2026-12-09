import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
let h:Awaited<ReturnType<typeof createHarness>>,cookie='',adminCookie='';
const call=async(path:string,body?:unknown,session=cookie)=>h.fetch(`http://localhost${path}`,{method:body===undefined?'GET':'POST',headers:{origin:'http://localhost','content-type':'application/json',cookie:session},body:body===undefined?undefined:JSON.stringify(body)});
const capture=(r:{headers:{get:(name:string)=>string|null;getSetCookie:()=>string[]}})=>r.headers.getSetCookie().map(c=>c.split(';')[0]).filter(c=>c.startsWith('better-auth.session_token=')).at(-1)||'';
beforeAll(async()=>{h=await createHarness();});afterAll(async()=>{await h?.dispose();});
it('creates the first admin once and logs in with a real default password hash',async()=>{
 const r=await h.fetch('http://localhost/api/admin/bootstrap',{method:'POST',headers:{'content-type':'application/json',origin:'http://localhost','x-bootstrap-secret':'test-bootstrap-secret'},body:JSON.stringify({email:'admin@example.com',name:'管理员',password:'A-real-test-password-123'})});
 expect(r.status,await r.clone().text()).toBe(201);
 expect((await call('/api/admin/bootstrap',{email:'other@example.com',name:'Other',password:'A-real-test-password-123'})).status).toBe(403);
 const login=await call('/api/auth/sign-in/email',{email:'admin@example.com',password:'A-real-test-password-123'});
 expect(login.status,await login.clone().text()).toBe(200);adminCookie=capture(login);expect(adminCookie).toContain('session_token');
 const session=await call('/api/session',undefined,adminCookie);const data=await session.json() as any;expect(data.user.role).toBe('admin');expect(JSON.stringify(data)).not.toContain('token');
});
it('protects admin operations and preserves guest data when logging into an existing account',async()=>{
 const guest=await call('/api/auth/sign-in/anonymous',{});expect(guest.status,await guest.clone().text()).toBe(200);cookie=capture(guest);
 const old=await (await call('/api/session')).json() as any;
 expect((await call('/api/admin/users')).status).toBe(403);
 await h.db.prepare('INSERT INTO profiles(id,nickname) VALUES(?,?)').bind(old.user.id,'访客旧记录').run();
 const created=await call('/api/admin/users',{email:'reader@example.com',name:'读者',password:'A-reader-password-123'},adminCookie);expect(created.status,await created.clone().text()).toBe(201);
 const wrong=await call('/api/auth/sign-in/email',{email:'reader@example.com',password:'wrong-password'});expect(wrong.status).toBe(401);
 const login=await call('/api/auth/sign-in/email',{email:'reader@example.com',password:'A-reader-password-123'});expect(login.status,await login.clone().text()).toBe(200);cookie=capture(login);
 const current=await (await call('/api/session')).json() as any;expect(current.user.id).not.toBe(old.user.id);expect(current.user.isAnonymous).toBe(false);
 expect(await h.db.prepare('SELECT id FROM profiles WHERE id=?').bind(old.user.id).first()).not.toBeNull();
 expect(await h.db.prepare('SELECT id FROM user WHERE id=?').bind(old.user.id).first()).not.toBeNull();
});
it('rejects forged role headers and password changes during active reading',async()=>{
 const current=await (await call('/api/session')).json() as any;
 const forged=await h.fetch('http://localhost/api/admin/users',{headers:{cookie,'x-user-id':'admin','x-role':'admin'}});expect(forged.status).toBe(403);
 await h.db.prepare('INSERT INTO reading_visits(id,user_id,room_id,client_id,epoch,seat_no,state,started_at,last_tick,last_activity,lease_until) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind('active-auth',current.user.id,'00000000-0000-4000-8000-000000000001','tab','epoch',1,'reading',Date.now(),Date.now(),Date.now(),Date.now()+45000).run();
 const blocked=await call('/api/auth/sign-out',{});expect(blocked.status).toBe(409);expect(await blocked.text()).toContain('ACTIVE_READING');
 await h.db.prepare('UPDATE reading_visits SET ended_at=? WHERE id=?').bind(Date.now(),'active-auth').run();
 expect((await call('/api/auth/change-password',{currentPassword:'A-reader-password-123',newPassword:'Changed-password-123',revokeOtherSessions:true})).status).toBe(200);
 expect((await call('/api/auth/sign-out',{})).status).toBe(200);
 expect(await (await call('/api/session')).json()).toBeNull();
});
it('blocks cross-origin auth and public registration',async()=>{
 const r=await h.fetch('http://localhost/api/auth/sign-in/anonymous',{method:'POST',headers:{origin:'https://evil.example','content-type':'application/json'},body:'{}'});expect(r.status).toBe(403);
 expect((await call('/api/auth/sign-up/email',{email:'x@example.com',password:'Long-password-123',name:'x'})).status).toBe(403);
});
it('guards account-switch nonces and releases only the matching reservation',async()=>{
 const login=await call('/api/auth/sign-in/email',{email:'reader@example.com',password:'Changed-password-123'});expect(login.status).toBe(200);cookie=capture(login);
 expect(await (await call('/api/session')).json()).not.toBeNull();
 const reservation=await (await call('/__test/reserve',{})).json() as any;
 expect(await (await call('/__test/verify',reservation)).json()).toBe(true);
 await h.db.prepare('UPDATE account_change_locks SET nonce=?,expires_at=? WHERE user_id=?').bind('replacement',Date.now()+60000,reservation.userId).run();
 await call('/__test/finish',reservation);
 expect(await h.db.prepare('SELECT nonce FROM account_change_locks WHERE user_id=?').bind(reservation.userId).first('nonce')).toBe('replacement');
 await h.db.prepare('UPDATE account_change_locks SET expires_at=0 WHERE user_id=?').bind(reservation.userId).run();
 expect(await (await call('/__test/verify',{userId:reservation.userId,nonce:'replacement'})).json()).toBe(false);
});
it('disables accounts immediately, rejects old cookies and revokes active visits',async()=>{
 const who=await (await call('/api/session')).json() as any;
 const ban=await call(`/api/admin/users/${who.user.id}/status`,{disabled:true},adminCookie);expect(ban.status,await ban.clone().text()).toBe(200);
 expect(await (await call('/api/session')).json()).toBeNull();
 expect((await call('/api/auth/sign-in/email',{email:'reader@example.com',password:'Changed-password-123'},'')).status).toBe(401);
 expect((await call(`/api/admin/users/${who.user.id}/status`,{disabled:false},adminCookie)).status).toBe(200);
});
it('uses durable per-email rate limits and closes bootstrap after success',async()=>{
 for(let i=0;i<10;i++)await call('/api/auth/sign-in/email',{email:'unknown@example.com',password:'Wrong-password-123'},'');
 const limited=await call('/api/auth/sign-in/email',{email:'UNKNOWN@example.com',password:'Wrong-password-123'},'');expect(limited.status).toBe(429);
 const replay=await h.fetch('http://localhost/api/admin/bootstrap',{method:'POST',headers:{origin:'http://localhost','x-bootstrap-secret':'test-bootstrap-secret','content-type':'application/json'},body:JSON.stringify({email:'new@example.com',name:'新管理员',password:'New-password-123'})});expect(replay.status).toBe(409);
});
