import type {Actor,Statement} from './protocol';
import type {Room,Snapshot,Avatar} from '../../lib/types';
import {read,one,statement} from './db';
import {fail} from './errors';
import {iso,REST_MS,IDLE_MS,PROMPT_MS} from './clock';
export type RoomRow={id:string;name:string;capacity:number;visibility:Room['visibility'];owner_id:string|null;invite_hash:string|null;permission_version:number;created_at:number};
export type VisitRow={id:string;user_id:string;room_id:string;book_id:string|null;client_id:string;epoch:string;seq:number;seat_no:number;state:'reading'|'resting'|'prompt';started_at:number;ended_at:number|null;last_tick:number;last_activity:number;lease_until:number;idle_prompt_at:number|null;rest_started_at:number|null;seconds:number};
export function expired(v:VisitRow,now:number){return v.ended_at!==null||v.lease_until<=now||(v.state==='resting'&&v.rest_started_at!==null&&v.rest_started_at+REST_MS<=now)||(v.state==='prompt'&&v.idle_prompt_at!==null&&v.idle_prompt_at+PROMPT_MS<=now)||(v.state==='reading'&&v.last_activity+IDLE_MS+PROMPT_MS<=now);}
export function maintained(v:VisitRow,now:number):VisitRow{
 if(expired(v,now))return {...v,ended_at:v.ended_at??now,lease_until:Math.min(v.lease_until,now)};
 if(v.state==='reading'&&v.last_activity+IDLE_MS<=now)return {...v,state:'prompt',idle_prompt_at:v.last_activity+IDLE_MS,last_tick:now};
 return v;
}
export function maintainStatements(rows:VisitRow[],now:number):Statement[]{
 const changed=rows.filter(v=>expired(v,now));
 const statements:Statement[]=[];
 if(changed.length)statements.push(statement('UPDATE reading_visits SET ended_at=?,lease_until=? WHERE id IN (SELECT value FROM json_each(?)) AND ended_at IS NULL',now,now,JSON.stringify(changed.map(v=>v.id))));
 const prompts=rows.filter(v=>!expired(v,now)&&v.state==='reading'&&v.last_activity+IDLE_MS<=now);
 if(prompts.length)statements.push(statement("UPDATE reading_visits SET state='prompt',idle_prompt_at=last_activity+?,last_tick=? WHERE id IN (SELECT value FROM json_each(?)) AND ended_at IS NULL",IDLE_MS,now,JSON.stringify(prompts.map(v=>v.id))));
 return statements;
}
export async function roomRow(db:D1Database,id:unknown):Promise<RoomRow>{if(typeof id!=='string')fail('INVALID_INPUT');const r=await one<RoomRow>(db,'SELECT * FROM rooms WHERE id=?',[id]);if(!r)fail('ROOM_NOT_FOUND',404);return r;}
export async function hashInvite(token:string){const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');}
export async function canReadRoom(db:D1Database,actor:Actor,r:RoomRow,invite?:unknown){
 if(r.visibility==='public'||r.owner_id===actor.userId)return true;
 if(r.visibility==='private')return false;
 if(typeof invite==='string'&&r.invite_hash&&await hashInvite(invite)===r.invite_hash)return true;
 return !!await one(db,'SELECT user_id FROM room_permissions WHERE room_id=? AND user_id=? AND permission_version=?',[r.id,actor.userId,r.permission_version]);
}
export async function requireRoom(db:D1Database,actor:Actor,id:unknown,invite?:unknown){const r=await roomRow(db,id);if(!await canReadRoom(db,actor,r,invite))fail(r.visibility==='invite'?'INVITE_INVALID':'FORBIDDEN',403);return r;}
export async function visits(db:D1Database,roomId:string){return read<VisitRow>(db,{sql:'SELECT * FROM reading_visits WHERE room_id=? AND ended_at IS NULL',params:[roomId]});}
export function publicRoom(r:RoomRow,occupied:number):Room{return {id:r.id,name:r.name,capacity:r.capacity,visibility:r.visibility,ownerId:r.owner_id,occupied};}
export async function snapshot(db:D1Database,actor:Actor,r:RoomRow,now:number,override?:VisitRow):Promise<Snapshot>{
 let raw=await visits(db,r.id);if(override){raw=raw.filter(v=>v.id!==override.id);raw.push(override);}
 const live=raw.map(v=>maintained(v,now)).filter(v=>v.ended_at===null);
 const users=await read<{id:string;nickname:string;avatar:Avatar}>(db,{sql:'SELECT id,nickname,avatar FROM profiles WHERE id IN (SELECT value FROM json_each(?))',params:[JSON.stringify(live.map(v=>v.user_id))]});
 const own=live.find(v=>v.user_id===actor.userId),bookId=override?.book_id??own?.book_id;
 const book=bookId?await one<{id:string;title:string;author:string}>(db,'SELECT id,title,author FROM books WHERE id=?',[bookId]):null;
 return {room:publicRoom(r,live.length),seats:live.sort((a,b)=>a.seat_no-b.seat_no).map(v=>({seatNo:v.seat_no,userId:v.user_id,nickname:users.find(u=>u.id===v.user_id)?.nickname||'读者',avatar:users.find(u=>u.id===v.user_id)?.avatar||'fox',state:v.state,leaseUntil:iso(v.lease_until)})),visit:own?{id:own.id,epoch:own.epoch,seq:own.seq,seatNo:own.seat_no,state:own.state,lastActivityAt:iso(own.last_activity),idlePromptAt:own.idle_prompt_at===null?null:iso(own.idle_prompt_at),seconds:own.seconds}:null,serverNow:iso(now),visitSeconds:override?.seconds??own?.seconds??0,book};
}
export function hiddenSnapshot(roomId:string,now:number,seconds:number):Snapshot{return {room:{id:roomId,name:'',capacity:10,visibility:'invite',ownerId:null,occupied:0},seats:[],visit:null,serverNow:iso(now),visitSeconds:seconds,book:null};}
