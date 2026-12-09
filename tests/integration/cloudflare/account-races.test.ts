import {it,expect} from 'vitest';
import {createHarness} from './harness';
import {executeReading,bootstrapProfile} from '../../../src/server/cloudflare/reading/reading';
import {reserveChange,revokeVisits,bootstrapAdministrator} from '../../../src/server/cloudflare/auth/account-control';
const actor={userId:'race-reader',sessionId:'race-session',isAnonymous:false,role:'user' as const},room='00000000-0000-4000-8000-000000000001';
function heldBatch(db:D1Database){let release!:()=>void,reached!:()=>void;const gate=new Promise<void>(r=>release=r),captured=new Promise<void>(r=>reached=r);const wrapped={prepare:db.prepare.bind(db),batch:async(statements:D1PreparedStatement[])=>{reached();await gate;return db.batch(statements);}} as D1Database;return {db:wrapped,release:()=>release(),captured};}
async function setup(){const h=await createHarness();await bootstrapProfile(h.db,actor,0);await h.db.prepare("INSERT INTO books(id,title,author,identity_key,created_at) VALUES('race-book','书','作者','race',0)").run();return h;}
it('rejects a late join after an account-change reservation',async()=>{const h=await setup();try{
 const hold=heldBatch(h.db);const join=executeReading(hold.db,actor,{method:'join_book_session',args:{p_book_id:'race-book',p_room_id:room,p_client_id:'race-tab'}},Date.now());const result=join.then(()=>null,e=>e);await hold.captured;await reserveChange(h.db,actor,Date.now());hold.release();expect((await result)?.message).toBe('VERSION_CONFLICT');expect(await h.db.prepare('SELECT COUNT(*) FROM reading_visits').first('COUNT(*)')).toBe(0);
}finally{await h.dispose();}});
it('never resurrects or credits a revoked visit through a late heartbeat',async()=>{const h=await setup();try{
 const snapshot=await executeReading(h.db,actor,{method:'join_book_session',args:{p_book_id:'race-book',p_room_id:room,p_client_id:'race-tab'}},1000) as any;
 const hold=heldBatch(h.db),beat=executeReading(hold.db,actor,{method:'reading_command',args:{p_visit_id:snapshot.visit.id,p_epoch:snapshot.visit.epoch,p_seq:1,p_action:'heartbeat'}},16000);const result=beat.then(()=>null,e=>e);await hold.captured;await revokeVisits(h.db,actor.userId,17000);hold.release();expect((await result)?.message).toBe('VERSION_CONFLICT');expect(await h.db.prepare('SELECT ended_at FROM reading_visits').first('ended_at')).toBe(17000);expect(await h.db.prepare('SELECT COUNT(*) n FROM reading_segments').first('n')).toBe(0);
}finally{await h.dispose();}});
it('rechecks active reading after a reservation commit loses the durable version race',async()=>{const h=await setup();try{
 const hold=heldBatch(h.db),pending=reserveChange(hold.db,actor,Date.now());const result=pending.then(()=>null,e=>e);await hold.captured;await executeReading(h.db,actor,{method:'join_book_session',args:{p_book_id:'race-book',p_room_id:room,p_client_id:'race-tab'}},Date.now());hold.release();expect((await result)?.message).toBe('ACTIVE_READING');expect(await h.db.prepare('SELECT COUNT(*) n FROM account_change_locks').first('n')).toBe(0);
}finally{await h.dispose();}});
it('only authorizes one initial administrator when an older create arrives late',async()=>{const h=await createHarness();try{
 const create=async(id:string)=>{await h.db.prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt,role) VALUES(?,?,?,0,0,0,?)').bind(id,id,`${id}@example.com`,'user').run();return {id,email:`${id}@example.com`};};let release!:()=>void,reached!:()=>void;const gate=new Promise<void>(r=>release=r),captured=new Promise<void>(r=>reached=r);
 const old=bootstrapAdministrator(h.db,async()=>{reached();await gate;return create('old-admin');});const result=old.then(()=>null,e=>e);await captured;await bootstrapAdministrator(h.db,()=>create('new-admin'));release();expect((await result)?.message).toBe('VERSION_CONFLICT');expect(await h.db.prepare("SELECT COUNT(*) n FROM user WHERE role='admin'").first('n')).toBe(1);expect(await h.db.prepare("SELECT role FROM user WHERE id='old-admin'").first('role')).toBe('user');
}finally{await h.dispose();}});
