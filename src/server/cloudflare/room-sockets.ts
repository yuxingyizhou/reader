import type {Env} from './env';
import type {RoomEvent} from './protocol';
import {authRuntime} from './auth';
import {requireRoom,type RoomRow} from './rooms';
import {SocketAttachment,SocketSession,socketAuthorized,socketPermission,sessionActor} from './room-permissions';
import {assertOrigin} from './security';
import {fail} from './errors';
import {read} from './db';
export class RoomSockets{
 constructor(private ctx:DurableObjectState,private env:Env){}
 async accept(request:Request,roomId:string):Promise<Response>{
  assertOrigin(request,this.env);if(request.headers.get('upgrade')?.toLowerCase()!=='websocket')fail('UPGRADE_REQUIRED',426);
  const actor=await authRuntime(this.env).resolveActor(request);if(!actor)fail('UNAUTHENTICATED',401);
  const r=await requireRoom(this.env.DB,actor,roomId,new URL(request.url).searchParams.get('invite'));
  const pair=new WebSocketPair();this.ctx.acceptWebSocket(pair[1]);pair[1].serializeAttachment({roomId:r.id,sessionId:actor.sessionId,permissionVersion:r.permission_version} satisfies SocketAttachment);
  return new Response(null,{status:101,webSocket:pair[0]});
 }
 async emit(events:RoomEvent[]):Promise<void>{
  const sockets=this.ctx.getWebSockets();if(!sockets.length||!events.length)return;
  const attachments=sockets.map(s=>s.deserializeAttachment() as SocketAttachment);
  // Bulk authorization keeps multi-room changes below D1's 50-query invocation limit.
  const sessions=await read<SocketSession>(this.env.DB,{sql:'SELECT s.id,s.userId,s.expiresAt,u.isAnonymous,u.role,u.banned FROM session s JOIN user u ON u.id=s.userId WHERE s.id IN (SELECT value FROM json_each(?))',params:[JSON.stringify([...new Set(attachments.map(a=>a.sessionId))])]});
  const rooms=await read<RoomRow>(this.env.DB,{sql:'SELECT * FROM rooms WHERE id IN (SELECT value FROM json_each(?))',params:[JSON.stringify([...new Set(attachments.map(a=>a.roomId))])]});
  for(let i=0;i<sockets.length;i++){
   const a=attachments[i],actor=sessionActor(sessions.find(s=>s.id===a.sessionId),Date.now());
   if(!socketPermission(actor,rooms.find(r=>r.id===a.roomId),a)){sockets[i].close(1008,'Permission expired');continue;}
   for(const event of events.filter(e=>e.roomId===a.roomId)){try{sockets[i].send(JSON.stringify({event:event.event,serverNow:event.serverNow}));}catch{sockets[i].close(1011,'Reconnect');}}
  }
 }
 closeSessions(ids:string[]){const selected=new Set(ids);for(const socket of this.ctx.getWebSockets()){const a=socket.deserializeAttachment() as SocketAttachment;if(selected.has(a.sessionId))socket.close(1008,'Session revoked');}}
 async message(socket:WebSocket,message:string|ArrayBuffer){
  if((typeof message==='string'?new TextEncoder().encode(message).length:message.byteLength)>1024){socket.close(1009,'Message too large');return;}
  if(!await socketAuthorized(this.env.DB,socket.deserializeAttachment() as SocketAttachment))socket.close(1008,'Permission expired');
  // Server-only protocol. Messages never grant seats, settle time or broadcast.
 }
}
