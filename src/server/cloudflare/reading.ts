import {ownedReaderBook} from './private-books';
import type {Actor,ApiRequest,Statement,RoomEvent} from './protocol';
import type {Bootstrap,Profile,Summary,Snapshot} from '../../lib/types';
import {one,read,commit,version,statement} from './db';
import {fail} from './errors';
import {LEASE_MS,IDLE_MS,iso,confirmedWindow,splitShanghai} from './clock';
import {roomRow,requireRoom,canReadRoom,visits,maintained,maintainStatements,snapshot,hiddenSnapshot,publicRoom,hashInvite,type VisitRow,type RoomRow} from './rooms';
import {canonical,checkedReceipt} from './receipts';
import {creditStatements} from './ledger';
import {rateStatement} from './rate-limits';
import {MIN_READING_SECONDS} from '../../lib/reading-policy';
import {avatars} from '../../lib/avatars';
export async function write(db:D1Database,statements:Statement[],base?:number){if(statements.length)await commit(db,{scope:'business',version:base??await version(db,'business'),statements,result:null,events:[]});}
async function profile(db:D1Database,id:string):Promise<Profile>{const p=await one<Profile>(db,"SELECT id,nickname,avatar,(SELECT COALESCE(SUM(seconds),0) FROM daily_totals WHERE user_id=profiles.id) AS totalSeconds FROM profiles WHERE id=?",[id]);if(!p)fail('PROFILE_REQUIRED');return p;}
export async function bootstrapProfile(db:D1Database,actor:Actor,now:number):Promise<Bootstrap>{
 const base=await version(db,'business');
 const exists=await one(db,'SELECT id FROM profiles WHERE id=?',[actor.userId]);
 let solo=await one<{id:string}>(db,"SELECT id FROM rooms WHERE owner_id=? AND visibility='private' AND capacity=1",[actor.userId]);
 const commands:Statement[]=[];
 if(!exists){const user=await one<{name:string}>(db,'SELECT name FROM user WHERE id=?',[actor.userId]);commands.push(statement('INSERT INTO profiles(id,nickname) VALUES(?,?)',actor.userId,user?.name?.slice(0,24)||'窗边读者'));}
 if(!solo){solo={id:crypto.randomUUID()};commands.push(statement("INSERT INTO rooms(id,name,capacity,visibility,owner_id,created_at) VALUES(?, ?,1,'private',?,?)",solo.id,'我的安静书房',actor.userId,now));}
 await write(db,commands,base);return {profile:await profile(db,actor.userId),soloRoomId:solo.id};
}
export async function executeReading(db:D1Database,actor:Actor,input:ApiRequest,now:number,onEvents?:(events:RoomEvent[])=>void):Promise<unknown>{
 const base=await version(db,'business');
 const persist=(statements:Statement[])=>write(db,statements,base);
 const a=input.args,method=input.method;
 const event=(r:string,e:RoomEvent['event']='snapshot_changed')=>onEvents?.([{roomId:r,event:e,serverNow:iso(now)}]);
 if(method==='bootstrap_profile')return bootstrapProfile(db,actor,now);
 if(method==='list_open_rooms'||method==='list_my_rooms'){
  // Retire the old ten-seat option only when no live occupant would lose a seat.
  // Existing visits can finish normally, then the same room becomes six-seat.
  const legacy=await read<RoomRow>(db,{sql:"SELECT * FROM rooms WHERE capacity=10 AND (visibility='public' OR owner_id=?)",params:[actor.userId]});
  // One lookup regardless of room count: D1's free request query budget is small.
  const highSeats=legacy.length?await read<VisitRow>(db,{sql:'SELECT * FROM reading_visits WHERE ended_at IS NULL AND seat_no>6 AND room_id IN (SELECT value FROM json_each(?))',params:[JSON.stringify(legacy.map(r=>r.id))]}):[];
  const held=new Set(highSeats.filter(v=>maintained(v,now).ended_at===null).map(v=>v.room_id));
  const retired=legacy.filter(r=>!held.has(r.id)).map(r=>r.id);
  if(retired.length){await persist([statement('UPDATE rooms SET capacity=6 WHERE id IN (SELECT value FROM json_each(?))',JSON.stringify(retired))]);retired.forEach(id=>event(id));}
  const rows=await read<RoomRow&{occupied:number}>(db,{sql:`SELECT r.*,(SELECT COUNT(*) FROM reading_visits v WHERE v.room_id=r.id AND v.ended_at IS NULL AND v.lease_until>? AND NOT(v.state='resting' AND v.rest_started_at+300000<=?) AND NOT(v.state='prompt' AND v.idle_prompt_at+900000<=?)) AS occupied FROM rooms r WHERE ${method==='list_open_rooms'?"r.visibility='public' AND r.capacity IN (2,6)":"r.owner_id=? AND r.capacity>1"} ORDER BY r.created_at,r.id`,params:method==='list_open_rooms'?[now,now,now]:[now,now,now,actor.userId]});return rows.map(r=>publicRoom(r,r.occupied));
 }
 if(method==='reading_summary'){const days=await read<{day:string;seconds:number}>(db,{sql:'SELECT day,seconds FROM daily_totals WHERE user_id=? ORDER BY day DESC LIMIT 366',params:[actor.userId]});return {totalSeconds:(await profile(db,actor.userId)).totalSeconds,todaySeconds:days.find(d=>d.day===splitShanghai(now,now+1)[0].day)?.seconds||0,days} satisfies Summary;}
 if(method==='update_profile'){
  if(typeof a.p_nickname!=='string'||!a.p_nickname.trim()||Array.from(a.p_nickname.trim()).length>24)fail('INVALID_NICKNAME');if(!avatars.some(v=>v.id===a.p_avatar))fail('INVALID_INPUT');
  await persist([statement('UPDATE profiles SET nickname=?,avatar=? WHERE id=?',a.p_nickname.trim(),a.p_avatar,actor.userId)]);
  const active=await one<{room_id:string}>(db,'SELECT room_id FROM reading_visits WHERE user_id=? AND ended_at IS NULL',[actor.userId]);if(active)event(active.room_id);
  return profile(db,actor.userId);
 }
 if(method==='create_room'){
  if(await one(db,'SELECT id FROM rooms WHERE owner_id=? AND capacity>1',[actor.userId]))fail('ROOM_LIMIT');
  const capacity=a.p_capacity===undefined?6:a.p_capacity;
  if(![2,6].includes(capacity as number))fail('INVALID_INPUT');
  if(typeof a.p_name!=='string'||!a.p_name.trim()||Array.from(a.p_name).length>40||!['public','invite','private'].includes(String(a.p_visibility)))fail('INVALID_INPUT');
  const r:RoomRow={id:crypto.randomUUID(),name:a.p_name.trim(),capacity:capacity as number,visibility:a.p_visibility as RoomRow['visibility'],owner_id:actor.userId,invite_hash:null,permission_version:0,created_at:now};
  await persist([statement('INSERT INTO rooms(id,name,capacity,visibility,owner_id,created_at) VALUES(?,?,?,?,?,?)',r.id,r.name,r.capacity,r.visibility,r.owner_id,now)]);return publicRoom(r,0);
 }
 if(['rotate_invite','revoke_invite','set_room_visibility'].includes(method)){
  const r=await roomRow(db,a.p_room_id);if(r.owner_id!==actor.userId)fail('FORBIDDEN',403);
  let token:string|null=null,sql:Statement;
  if(method==='set_room_visibility'){
   if(!['public','invite','private'].includes(String(a.p_visibility))||typeof a.p_name!=='string'||!a.p_name.trim()||Array.from(a.p_name).length>40)fail('INVALID_INPUT');
   const capacity=a.p_capacity===undefined?r.capacity:a.p_capacity;
   if(a.p_capacity!==undefined&&(r.capacity===1||![2,6].includes(capacity as number)))fail('INVALID_INPUT');
   if((await visits(db,r.id)).some(v=>maintained(v,now).ended_at===null&&v.seat_no>Number(capacity)))fail('ROOM_SIZE_OCCUPIED',409);
   sql=a.p_visibility===r.visibility
    ?statement('UPDATE rooms SET name=?,capacity=? WHERE id=?',a.p_name.trim(),capacity,r.id)
    :statement('UPDATE rooms SET visibility=?,name=?,capacity=?,invite_hash=NULL,permission_version=permission_version+1 WHERE id=?',a.p_visibility,a.p_name.trim(),capacity,r.id);
  }else{token=method==='rotate_invite'?`${crypto.randomUUID()}${crypto.randomUUID()}`:null;sql=statement('UPDATE rooms SET invite_hash=?,permission_version=permission_version+1 WHERE id=?',token?await hashInvite(token):null,r.id);}
  await persist([sql]);event(r.id);return method==='set_room_visibility'?publicRoom(await roomRow(db,r.id),(await visits(db,r.id)).filter(v=>!maintained(v,now).ended_at).length):token;
 }
 if(method==='book_room_snapshot'){const r=await requireRoom(db,actor,a.p_room_id,a.p_invite);const rows=await visits(db,r.id);const cleanup=maintainStatements(rows,now);await persist(cleanup);if(cleanup.length)event(r.id);return snapshot(db,actor,r,now);}
 if(method==='join_book_session'){
  const lock=await one<{expires_at:number}>(db,'SELECT expires_at FROM account_change_locks WHERE user_id=?',[actor.userId]);if(lock&&lock.expires_at>now)fail('AUTH_CHANGE_IN_PROGRESS',409,true);
  const r=await requireRoom(db,actor,a.p_room_id,a.p_invite);
  if(typeof a.p_client_id!=='string'||!a.p_client_id||a.p_client_id.length>100)fail('INVALID_INPUT');
  if(a.p_book_id!==undefined&&a.p_book_id!==null){const selected=await ownedReaderBook(db,actor.userId,a.p_book_id);if(selected.private&&(r.owner_id!==actor.userId||r.capacity!==1||r.visibility!=='private'))fail('PRIVATE_BOOK',403);}
  const current=await one<VisitRow>(db,'SELECT * FROM reading_visits WHERE user_id=? AND ended_at IS NULL',[actor.userId]);
  const liveCurrent=current?maintained(current,now):null;
  const selectedBook=a.p_book_id??(liveCurrent?.ended_at===null?liveCurrent.book_id:null);
  if(!selectedBook)fail('BOOK_REQUIRED');const selected=await ownedReaderBook(db,actor.userId,selectedBook);if(selected.private&&(r.owner_id!==actor.userId||r.capacity!==1||r.visibility!=='private'))fail('PRIVATE_BOOK',403);
  if(liveCurrent?.ended_at===null&&a.p_book_id!==null&&a.p_book_id!==undefined&&a.p_book_id!==liveCurrent.book_id)fail('BOOK_MISMATCH',409);
  if(a.p_takeover!==undefined&&typeof a.p_takeover!=='boolean')fail('INVALID_INPUT');
  const rows=await visits(db,r.id),live=rows.map(v=>maintained(v,now)).filter(v=>v.ended_at===null);
  if(liveCurrent?.ended_at===null&&liveCurrent.client_id!==a.p_client_id&&!a.p_takeover)fail('ACTIVE_VISIT_EXISTS',409);
  if(liveCurrent?.ended_at===null&&liveCurrent.room_id===r.id&&(a.p_book_id===undefined||a.p_book_id===null||a.p_book_id===liveCurrent.book_id)){
   const takeover=liveCurrent.client_id!==a.p_client_id;
   await persist([...maintainStatements(rows,now),statement('UPDATE reading_visits SET client_id=?,epoch=?,seq=?,last_tick=?,lease_until=? WHERE id=?',a.p_client_id,takeover?crypto.randomUUID():liveCurrent.epoch,takeover?0:liveCurrent.seq,now,now+LEASE_MS,liveCurrent.id)]);
   if(takeover)event(r.id);return snapshot(db,actor,r,now);
  }
  const occupied=new Set(live.filter(v=>v.user_id!==actor.userId).map(v=>v.seat_no));let seat=1;while(occupied.has(seat))seat++;if(seat>r.capacity)fail('ROOM_FULL',409);
  const commands=maintainStatements(rows,now);if(current&&current.ended_at===null)commands.push(statement('UPDATE reading_visits SET ended_at=?,lease_until=? WHERE id=?',now,now,current.id));
  const id=crypto.randomUUID();commands.push(statement('INSERT INTO reading_visits(id,user_id,room_id,book_id,client_id,epoch,seat_no,state,started_at,last_tick,last_activity,lease_until) VALUES(?,?,?,?,?,?,?, ?,?,?,?,?)',id,actor.userId,r.id,selectedBook,a.p_client_id,crypto.randomUUID(),seat,'reading',now,now,now,now+LEASE_MS));
  if(r.visibility==='invite')commands.push(statement('INSERT INTO room_permissions(room_id,user_id,permission_version) VALUES(?,?,?) ON CONFLICT(room_id,user_id) DO UPDATE SET permission_version=excluded.permission_version',r.id,actor.userId,r.permission_version));
  await persist(commands);if(current&&current.room_id!==r.id)event(current.room_id);event(r.id);return snapshot(db,actor,r,now);
 }
 if(method==='page_turn'){
  const v=await one<VisitRow>(db,'SELECT * FROM reading_visits WHERE id=? AND user_id=?',[a.p_visit_id,actor.userId]);if(!v||maintained(v,now).ended_at!==null)fail('VISIT_ENDED',409);if(v.epoch!==a.p_epoch)fail('STALE_EPOCH',409);await requireRoom(db,actor,v.room_id);
  await persist([await rateStatement(db,`page:${actor.userId}`,1,now,10000)]);event(v.room_id,'page_turn');return null;
 }
 if(method==='reading_command'||method==='finish_book_session'){
  const v=await one<VisitRow>(db,'SELECT * FROM reading_visits WHERE id=?',[a.p_visit_id]);if(!v)fail('VISIT_ENDED',409);if(v.user_id!==actor.userId)fail('FORBIDDEN',403);if(v.epoch!==a.p_epoch)fail('STALE_EPOCH',409);
  const action=method==='finish_book_session'?'leave':a.p_action;
  if(a.p_activity!==undefined&&typeof a.p_activity!=='boolean')fail('INVALID_INPUT');
  if(method==='finish_book_session'&&a.p_body!==undefined&&a.p_body!==null&&typeof a.p_body!=='string')fail('INVALID_INPUT');
  if(!['heartbeat','rest','resume','confirm','move','leave'].includes(String(action))||!Number.isInteger(a.p_seq)||Number(a.p_seq)<1)fail('INVALID_INPUT');
  const note=method==='finish_book_session'?String(a.p_body??'').trim():null;if(note!==null&&Array.from(note).length>50)fail('NOTE_TOO_LONG');
  const payload=canonical({action,seat:a.p_seat_no??null,activity:a.p_activity??false,note});
  const r=await roomRow(db,v.room_id),permitted=await canReadRoom(db,actor,r);if(!permitted&&action!=='leave')fail('INVITE_INVALID',403);
  const receipt=await one<{payload:string;ack:string}>(db,'SELECT payload,ack FROM reading_command_receipts WHERE visit_id=? AND epoch=? AND seq=?',[v.id,v.epoch,a.p_seq]);
  if(receipt){const ack=checkedReceipt<Snapshot>(receipt,payload);return permitted?ack:hiddenSnapshot(v.room_id,now,v.seconds);}
  if(v.ended_at!==null)fail('VISIT_ENDED',409);if(Number(a.p_seq)<=v.seq)fail('STALE_SEQ',409);if(a.p_seq!==v.seq+1)fail('SEQ_GAP',409);
  const rows=await visits(db,r.id);
  if(action==='move'){
   if(!Number.isInteger(a.p_seat_no)||Number(a.p_seat_no)<1||Number(a.p_seat_no)>r.capacity)fail('INVALID_SEAT');
   if(rows.some(x=>x.id!==v.id&&x.seat_no===a.p_seat_no&&maintained(x,now).ended_at===null))fail('SEAT_TAKEN',409);
  }else if(a.p_seat_no!==undefined&&a.p_seat_no!==null)fail('INVALID_INPUT');
  const window=permitted&&now<v.lease_until?confirmedWindow(v.last_tick,v.lease_until,Math.min(now,v.last_activity+IDLE_MS),v.state):null;
  const seconds=window?.seconds||0;let next=maintained({...v,seconds:v.seconds+seconds},now);
  if(next.ended_at===null){
   if(action==='leave')next={...next,ended_at:now,lease_until:now};
   if(action==='move')next={...next,seat_no:Number(a.p_seat_no)};
   if(action==='rest'&&next.state!=='prompt')next={...next,state:'resting',rest_started_at:next.rest_started_at??now};
   if(action==='confirm'||(action==='resume'&&next.state!=='prompt'))next={...next,state:'reading',idle_prompt_at:null,rest_started_at:null};
   if(next.state==='reading'&&(a.p_activity||['resume','confirm','move'].includes(String(action))))next={...next,last_activity:now};
  }
  next={...next,seq:Number(a.p_seq),last_tick:now,lease_until:next.ended_at===null?now+LEASE_MS:next.lease_until};
  const ack=permitted?await snapshot(db,actor,r,now,next):hiddenSnapshot(r.id,now,next.seconds);
  const commands:Statement[]=[...maintainStatements(rows.filter(x=>x.id!==v.id),now),...(window?creditStatements(v,next.seq,window.start,window.end,now):[]),statement('UPDATE reading_visits SET seq=?,seat_no=?,state=?,ended_at=?,last_tick=?,last_activity=?,lease_until=?,idle_prompt_at=?,rest_started_at=?,seconds=? WHERE id=?',next.seq,next.seat_no,next.state,next.ended_at,next.last_tick,next.last_activity,next.lease_until,next.idle_prompt_at,next.rest_started_at,next.seconds,next.id)];
  if(note&&next.seconds>=MIN_READING_SECONDS)commands.push(statement('INSERT INTO reading_notes(visit_id,user_id,body,updated_at) VALUES(?,?,?,?) ON CONFLICT(visit_id) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at',v.id,actor.userId,note,now));
  commands.push(statement('INSERT INTO reading_command_receipts(visit_id,epoch,seq,payload,ack,created_at) VALUES(?,?,?,?,?,?)',v.id,v.epoch,next.seq,payload,JSON.stringify(ack),now));
  await persist(commands);if(next.state!==v.state||next.ended_at!==v.ended_at||next.seat_no!==v.seat_no)event(r.id);return ack;
 }
 fail('UNKNOWN_METHOD',404);
}
