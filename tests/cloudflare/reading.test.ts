import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
import {executeReading,bootstrapProfile} from '../../src/server/cloudflare/reading';
import type {Actor,ApiRequest} from '../../src/server/cloudflare/protocol';
import type {Snapshot,Room} from '../../src/lib/types';
import {validateRpc} from '../../src/server/cloudflare/rpc-contracts';
let h:Awaited<ReturnType<typeof createHarness>>;
const actor=(id:string):Actor=>({userId:id,sessionId:`session-${id}`,role:'user',isAnonymous:false});
const room='00000000-0000-4000-8000-000000000001';
const run=(id:string,method:ApiRequest['method'],args:Record<string,unknown>,now:number)=>executeReading(h.db,actor(id),{method,args:method==='join_book_session'?{p_book_id:'test-book',...args}:args},now) as Promise<Snapshot>;
beforeAll(async()=>{h=await createHarness();await h.db.prepare('INSERT INTO books(id,title,author,identity_key,created_at) VALUES(?,?,?,?,?)').bind('test-book','测试纸质书','作者','test-book',0).run();});afterAll(async()=>{await h?.dispose();});
it.each([2,6])('creates a real %i-seat room and rejects overflow and a second shared room',async capacity=>{
 const owner=`owner-${capacity}`;await bootstrapProfile(h.db,actor(owner),1000);
 const created=await executeReading(h.db,actor(owner),{method:'create_room',args:{p_name:'共读客厅',p_visibility:'public',p_capacity:capacity}},1000) as Room;
 expect(created.capacity).toBe(capacity);
 for(let i=0;i<capacity;i++){
  const id=`shared-${capacity}-${i}`;await bootstrapProfile(h.db,actor(id),1000);
  const joined=await run(id,'join_book_session',{p_room_id:created.id,p_client_id:`tab-${id}`},1000);
  expect(joined.visit?.seatNo).toBe(i+1);
 }
 await expect(run(`overflow-${capacity}`,'join_book_session',{p_room_id:created.id,p_client_id:'overflow'},1000)).rejects.toThrow('ROOM_FULL');
 await expect(executeReading(h.db,actor(owner),{method:'create_room',args:{p_name:'第二间',p_visibility:'public',p_capacity:6}},1000)).rejects.toThrow('ROOM_LIMIT');
});
it('rejects unsupported or nonnumeric shared-room capacities',async()=>{
 for(const capacity of [1,4,0,10,11,'6',2.5])await expect(executeReading(h.db,actor('invalid-capacity'),{method:'create_room',args:{p_name:'共读',p_visibility:'public',p_capacity:capacity}},1000)).rejects.toThrow('INVALID_INPUT');
});
it('accepts room capacity through the HTTP RPC contract',()=>{
 expect(validateRpc({method:'create_room',args:{p_name:'双人',p_visibility:'invite',p_capacity:2}}).args.p_capacity).toBe(2);
 expect(validateRpc({method:'set_room_visibility',args:{p_room_id:'room',p_name:'六人',p_visibility:'invite',p_capacity:6}}).args.p_capacity).toBe(6);
});
it.each(['rabbit','panda','sheep','dog'])('saves the reference-inspired %s avatar in the profile and live snapshot',async avatar=>{
 const id=`avatar-${avatar}`;const b=await bootstrapProfile(h.db,actor(id),1000);
 const p=await executeReading(h.db,actor(id),{method:'update_profile',args:{p_nickname:'新造型',p_avatar:avatar}},1000) as {avatar:string};expect(p.avatar).toBe(avatar);
 const s=await run(id,'join_book_session',{p_room_id:b.soloRoomId,p_client_id:id},1000);expect(s.seats[0].avatar).toBe(avatar);
});
it('allows an owner to change room size only when every live reader keeps their seat',async()=>{
 const owner='resize-owner';await bootstrapProfile(h.db,actor(owner),1000);
 const created=await executeReading(h.db,actor(owner),{method:'create_room',args:{p_name:'调整房型',p_visibility:'public',p_capacity:6}},1000) as Room;
 for(let i=0;i<3;i++){const id=`resize-reader-${i}`;await bootstrapProfile(h.db,actor(id),1000);await run(id,'join_book_session',{p_room_id:created.id,p_client_id:id},1000);}
 const args={p_room_id:created.id,p_visibility:'public',p_name:created.name,p_capacity:2};
 await expect(executeReading(h.db,actor(owner),{method:'set_room_visibility',args},1000)).rejects.toThrow('ROOM_SIZE_OCCUPIED');
 await expect(executeReading(h.db,actor('stranger'),{method:'set_room_visibility',args},1000)).rejects.toThrow('FORBIDDEN');
 const resized=await executeReading(h.db,actor(owner),{method:'set_room_visibility',args},1000000) as Room;
 expect(resized.capacity).toBe(2);
});
it('retires a legacy ten-seat room safely without ejecting a live reader',async()=>{
 await h.db.prepare("INSERT INTO rooms(id,name,capacity,visibility,created_at) VALUES('legacy-ten','旧十人',10,'public',0)").run();
 await h.db.prepare("INSERT INTO reading_visits(id,user_id,room_id,client_id,epoch,seat_no,state,started_at,last_tick,last_activity,lease_until) VALUES('legacy-visit','legacy-reader','legacy-ten','tab','epoch',7,'reading',0,0,0,45000)").run();
 const before=await executeReading(h.db,actor('observer'),{method:'list_open_rooms',args:{}},1000) as Room[];
 expect(before.find(r=>r.id==='legacy-ten')).toBeUndefined();
 expect(await h.db.prepare("SELECT capacity FROM rooms WHERE id='legacy-ten'").first('capacity')).toBe(10);
 const after=await executeReading(h.db,actor('observer'),{method:'list_open_rooms',args:{}},1000000) as Room[];
 expect(after.find(r=>r.id==='legacy-ten')?.capacity).toBe(6);
});
it('keeps room directory requests within the free D1 query budget with many held legacy rooms',async()=>{
 const ids=JSON.stringify(Array.from({length:55},(_,i)=>`held-${i}`));
 await h.db.prepare("INSERT INTO rooms(id,name,capacity,visibility,created_at) SELECT value,value,10,'public',0 FROM json_each(?)").bind(ids).run();
 await h.db.prepare("INSERT INTO reading_visits(id,user_id,room_id,client_id,epoch,seat_no,state,started_at,last_tick,last_activity,lease_until) SELECT value,value,value,'tab','epoch',7,'reading',0,0,0,45000 FROM json_each(?)").bind(ids).run();
 let queries=0;
 const limited=new Proxy(h.db,{get(target,key){if(key==='prepare')return (sql:string)=>{if(++queries>50)throw Error('FREE_D1_QUERY_LIMIT');return target.prepare(sql);};const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});
 const list=await executeReading(limited,actor('directory-reader'),{method:'list_open_rooms',args:{}},1000) as Room[];
 expect(queries).toBeLessThanOrEqual(50);expect(list.some(r=>r.id.startsWith('held-'))).toBe(false);
 expect(await h.db.prepare("SELECT COUNT(*) FROM rooms WHERE id LIKE 'held-%' AND capacity=10").first('COUNT(*)')).toBe(55);
});
it('requires an explicitly chosen book for a new visit',async()=>{await expect(run('empty-reader','join_book_session',{p_room_id:room,p_client_id:'empty-tab',p_book_id:null},1000)).rejects.toThrow('BOOK_REQUIRED');});
it('admits six readers, rejects the seventh and never double-occupies a user',async()=>{
 for(let i=0;i<6;i++){await bootstrapProfile(h.db,actor(`reader-${i}`),1000);await run(`reader-${i}`,'join_book_session',{p_room_id:room,p_client_id:`tab-${i}`},1000);}
 await expect(run('reader-6','join_book_session',{p_room_id:room,p_client_id:'tab-6'},1000)).rejects.toThrow('ROOM_FULL');
 await expect(run('reader-0','join_book_session',{p_room_id:room,p_client_id:'other'},2000)).rejects.toThrow('ACTIVE_VISIT_EXISTS');
 const renewed=await run('reader-0','join_book_session',{p_room_id:room,p_client_id:'tab-0'},2000);expect(renewed.seats).toHaveLength(6);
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
