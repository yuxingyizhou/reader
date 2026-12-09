import type {Actor} from '../protocol';
import type {RoomRow} from './rooms';
import {one} from '../db';
export type SocketAttachment={roomId:string;sessionId:string;permissionVersion:number};
export type SocketSession={id:string;userId:string;expiresAt:string|number;isAnonymous:number;role:string;banned:number};
export function sessionActor(s:SocketSession|undefined,now:number):Actor|null{
 if(!s||s.banned||(typeof s.expiresAt==='number'?s.expiresAt:Date.parse(s.expiresAt))<=now)return null;
 return {userId:s.userId,sessionId:s.id,isAnonymous:!!s.isAnonymous,role:s.role==='admin'?'admin':'user'};
}
export function socketPermission(actor:Actor|null,room:RoomRow|undefined,a:SocketAttachment){
 return !!actor&&!!room&&(room.owner_id===actor.userId||room.visibility==='public'||(room.visibility==='invite'&&room.permission_version===a.permissionVersion&&!!room.invite_hash));
}
export async function socketAuthorized(db:D1Database,a:SocketAttachment,now=Date.now()){
 const s=await one<SocketSession>(db,'SELECT s.id,s.userId,s.expiresAt,u.isAnonymous,u.role,u.banned FROM session s JOIN user u ON u.id=s.userId WHERE s.id=?',[a.sessionId]);
 const r=await one<RoomRow>(db,'SELECT * FROM rooms WHERE id=?',[a.roomId]);return socketPermission(sessionActor(s||undefined,now),r||undefined,a);
}
