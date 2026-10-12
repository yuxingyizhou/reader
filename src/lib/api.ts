import type {Bootstrap,Room,Snapshot,Profile,Summary,ReadingAction} from './types';
import type {RpcName} from '../server/cloudflare/protocol';
import {apiFetch,getSession,signInAnonymous,identityVersion,ApiError} from './auth-client';
import {claimTabIdentity} from './tab-identity';
export {roomChannel} from './realtime';
let initialization:Promise<Bootstrap>|null=null,initializedEpoch=-1,available=true;
// Optimistic until the first same-origin readiness check; no build-time credentials.
export function configured(){return available;}
export async function rpc<T>(method:RpcName,args:Record<string,unknown>={}):Promise<T>{return (await apiFetch<{data:T}>('/api/rpc',{method:'POST',body:JSON.stringify({method,args})})).data;}
export function resetIdentity(){initialization=null;initializedEpoch=-1;}
export function initialize():Promise<Bootstrap>{
 if(initialization&&initializedEpoch===identityVersion())return initialization;
 const initialEpoch=identityVersion();initializedEpoch=initialEpoch;
 const work=(async()=>{
  let ready:{status:string};try{ready=await apiFetch<{status:string}>('/api/readyz');available=ready.status==='ready';}catch(e){available=false;throw e;}if(!available)throw new ApiError('UNCONFIGURED');
  let session=await getSession();if(identityVersion()!==initialEpoch)throw new ApiError('IDENTITY_CHANGED');
  if(!session){await signInAnonymous();session=await getSession();}
  if(!session)throw new ApiError('UNAUTHENTICATED');const epoch=identityVersion(),userId=session.user.id;
  const result=await rpc<Bootstrap>('bootstrap_profile');if(epoch!==identityVersion()||result.profile.id!==userId)throw new ApiError('IDENTITY_CHANGED');
  initializedEpoch=epoch;return result;
 })();initialization=work;void work.catch(()=>{if(initialization===work)resetIdentity();});return work;
}
let tabClaim:ReturnType<typeof claimTabIdentity>|null=null;
export async function tabId(){if(!tabClaim){tabClaim=claimTabIdentity(sessionStorage);window.addEventListener('pagehide',()=>{void tabClaim?.then(c=>c.close());tabClaim=null;},{once:true});}return (await tabClaim).id;}
export const readingApi={
 list:()=>rpc<Room[]>('list_open_rooms'),mine:()=>rpc<Room[]>('list_my_rooms'),
 join:(roomId:string,clientId:string,invite?:string,takeover=false,bookId?:string)=>rpc<Snapshot>('join_book_session',{p_room_id:roomId,p_client_id:clientId,p_book_id:bookId||null,p_invite:invite||null,p_takeover:takeover}),
 snapshot:(roomId:string,invite?:string)=>rpc<Snapshot>('book_room_snapshot',{p_room_id:roomId,p_invite:invite||null}),
 command:(id:string,epoch:string,seq:number,action:ReadingAction,seat?:number,activity=false,note?:string)=>action==='leave'&&note!==undefined?rpc<Snapshot>('finish_book_session',{p_visit_id:id,p_epoch:epoch,p_seq:seq,p_body:note,p_activity:activity}):rpc<Snapshot>('reading_command',{p_visit_id:id,p_epoch:epoch,p_seq:seq,p_action:action,p_seat_no:seat??null,p_activity:activity}),
 summary:()=>rpc<Summary>('reading_summary'),profile:(nickname:string,avatar:string)=>rpc<Profile>('update_profile',{p_nickname:nickname,p_avatar:avatar}),
 create:(name:string,visibility:string,capacity=6)=>rpc<Room>('create_room',{p_name:name,p_visibility:visibility,p_capacity:capacity}),invite:(roomId:string)=>rpc<string>('rotate_invite',{p_room_id:roomId}),revoke:(roomId:string)=>rpc<void>('revoke_invite',{p_room_id:roomId}),room:(roomId:string,visibility:string,name:string,capacity?:number)=>rpc<Room>('set_room_visibility',{p_room_id:roomId,p_visibility:visibility,p_name:name,...(capacity!==undefined?{p_capacity:capacity}:{})})
};
export async function pageTurn(visitId:string,epoch:string){await rpc<void>('page_turn',{p_visit_id:visitId,p_epoch:epoch});}
