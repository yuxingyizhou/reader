import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
import {executeReading,bootstrapProfile} from '../../src/server/cloudflare/reading';
import type {Actor,ApiRequest} from '../../src/server/cloudflare/protocol';
import type {Snapshot} from '../../src/lib/types';
let h:Awaited<ReturnType<typeof createHarness>>;
const actor=(id:string):Actor=>({userId:id,sessionId:`session-${id}`,role:'user',isAnonymous:false});
const room='00000000-0000-4000-8000-000000000001';
const run=(id:string,method:ApiRequest['method'],args:Record<string,unknown>,now:number)=>executeReading(h.db,actor(id),{method,args:method==='join_book_session'?{p_book_id:'test-book',...args}:args},now) as Promise<Snapshot>;
beforeAll(async()=>{h=await createHarness();await h.db.prepare('INSERT INTO books(id,title,author,identity_key,created_at) VALUES(?,?,?,?,?)').bind('test-book','测试纸质书','作者','test-book',0).run();});afterAll(async()=>{await h?.dispose();});
it('requires an explicitly chosen book for a new visit',async()=>{await expect(run('empty-reader','join_book_session',{p_room_id:room,p_client_id:'empty-tab',p_book_id:null},1000)).rejects.toThrow('BOOK_REQUIRED');});
it('admits ten readers, rejects the eleventh and never double-occupies a user',async()=>{
 for(let i=0;i<10;i++){await bootstrapProfile(h.db,actor(`reader-${i}`),1000);await run(`reader-${i}`,'join_book_session',{p_room_id:room,p_client_id:`tab-${i}`},1000);}
 await expect(run('reader-10','join_book_session',{p_room_id:room,p_client_id:'tab-10'},1000)).rejects.toThrow('ROOM_FULL');
 await expect(run('reader-0','join_book_session',{p_room_id:room,p_client_id:'other'},2000)).rejects.toThrow('ACTIVE_VISIT_EXISTS');
 const renewed=await run('reader-0','join_book_session',{p_room_id:room,p_client_id:'tab-0'},2000);expect(renewed.seats).toHaveLength(10);
});
it('requires explicit takeover and rejects the old epoch',async()=>{
 const before=await run('reader-0','book_room_snapshot',{p_room_id:room},3000);
 const taken=await run('reader-0','join_book_session',{p_room_id:room,p_client_id:'new-device',p_takeover:true},3000);
 expect(taken.visit?.epoch).not.toBe(before.visit?.epoch);
 await expect(run('reader-0','reading_command',{p_visit_id:before.visit!.id,p_epoch:before.visit!.epoch,p_seq:1,p_action:'heartbeat'},15000)).rejects.toThrow('STALE_EPOCH');
});
it('acknowledges an identical retry once, rejects changed payload, and ends without a note',async()=>{
 const snap=await run('reader-1','book_room_snapshot',{p_room_id:room},1000);const v=snap.visit!;
 const args={p_visit_id:v.id,p_epoch:v.epoch,p_seq:1,p_action:'heartbeat',p_activity:false};
 const ack=await run('reader-1','reading_command',args,31000);expect(ack.visit?.seconds).toBe(20);
 expect(await run('reader-1','reading_command',args,32000)).toEqual(ack);
 await expect(run('reader-1','reading_command',{...args,p_activity:true},32000)).rejects.toThrow('SEQ_CONFLICT');
 const end=await run('reader-1','finish_book_session',{p_visit_id:v.id,p_epoch:v.epoch,p_seq:2,p_body:'',p_activity:false},33000);expect(end.visit).toBeNull();
 expect(await h.db.prepare('SELECT seconds FROM reading_visits WHERE id=?').bind(v.id).first('seconds')).toBe(22);
});
it('blocks join during an account switch and does not destroy a visit on a failed move',async()=>{
 await h.db.prepare('INSERT INTO account_change_locks VALUES(?,?,?)').bind('locked','nonce',60000).run();
 await expect(run('locked','join_book_session',{p_room_id:room,p_client_id:'tab'},5000)).rejects.toThrow('AUTH_CHANGE_IN_PROGRESS');
 const v=(await run('reader-2','book_room_snapshot',{p_room_id:room},5000)).visit!;
 await expect(run('reader-2','reading_command',{p_visit_id:v.id,p_epoch:v.epoch,p_seq:1,p_action:'move',p_seat_no:1},6000)).rejects.toThrow('SEAT_TAKEN');
 expect((await run('reader-2','book_room_snapshot',{p_room_id:room},6000)).visit?.id).toBe(v.id);
});
it('never credits a disconnected visit past the lease, including the idle deadline',async()=>{
 const v=(await run('reader-3','book_room_snapshot',{p_room_id:room},5000)).visit!;
 await h.db.prepare('UPDATE reading_visits SET last_activity=?,lease_until=? WHERE id=?').bind(0,7200010,v.id).run();
 const end=await run('reader-3','reading_command',{p_visit_id:v.id,p_epoch:v.epoch,p_seq:1,p_action:'heartbeat'},7200050);
 expect(end.visit).toBeNull();expect(end.visitSeconds).toBe(0);
});
it('rest never counts time and is released after five minutes even with a live lease',async()=>{
 const start=await run('rest-reader','join_book_session',{p_room_id:room,p_client_id:'rest-tab'},100000);
 const v=start.visit!;
 await run('rest-reader','reading_command',{p_visit_id:v.id,p_epoch:v.epoch,p_seq:1,p_action:'rest'},110000);
 await h.db.prepare('UPDATE reading_visits SET lease_until=? WHERE id=?').bind(500000,v.id).run();
 const end=await run('rest-reader','reading_command',{p_visit_id:v.id,p_epoch:v.epoch,p_seq:2,p_action:'heartbeat'},410001);
 expect(end.visit).toBeNull();expect(end.visitSeconds).toBe(10);
});
it('prompts after two hours of inactivity and confirm is the only resume from prompt',async()=>{
 const start=await run('idle-reader','join_book_session',{p_room_id:room,p_client_id:'idle-tab'},1000000);const v=start.visit!;
 await h.db.prepare('UPDATE reading_visits SET last_tick=?,lease_until=? WHERE id=?').bind(8199990,8240000,v.id).run();
 const prompt=await run('idle-reader','reading_command',{p_visit_id:v.id,p_epoch:v.epoch,p_seq:1,p_action:'heartbeat'},8200000);expect(prompt.visit?.state).toBe('prompt');
 const resumed=await run('idle-reader','reading_command',{p_visit_id:v.id,p_epoch:v.epoch,p_seq:2,p_action:'resume'},8201000);expect(resumed.visit?.state).toBe('prompt');
 const confirmed=await run('idle-reader','reading_command',{p_visit_id:v.id,p_epoch:v.epoch,p_seq:3,p_action:'confirm'},8202000);expect(confirmed.visit?.state).toBe('reading');
});
