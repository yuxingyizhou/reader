import {createBrowserClient} from '@supabase/ssr';
import type {SupabaseClient,RealtimeChannel} from '@supabase/supabase-js';
import type {Bootstrap,Room,Snapshot,Profile,Summary,ReadingAction} from './types';
import {boundedFetch} from './bounded-fetch';
import {claimTabIdentity} from './tab-identity';
let client:SupabaseClient|null=null;let initialization:Promise<Bootstrap>|null=null;
export function configured(){return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL&&process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);}
export function getClient(){if(!configured())throw new Error('UNCONFIGURED');if(!client)client=createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,{global:{fetch:boundedFetch}});return client;}
export async function rpc<T>(name:string,args?:Record<string,unknown>):Promise<T>{const{data,error}=await getClient().rpc(name,args);if(error)throw new Error(error.message);return data as T;}
export function initialize(){if(initialization)return initialization;const work=(async()=>{const db=getClient();const existing=await db.auth.getSession();if(existing.error)throw existing.error;if(!existing.data.session){const{error}=await db.auth.signInAnonymously();if(error)throw error;}return rpc<Bootstrap>('bootstrap_profile');})();initialization=work;void work.catch(()=>{if(initialization===work)initialization=null;});return work;}
export function resetIdentity(){initialization=null;}
let tabClaim:ReturnType<typeof claimTabIdentity>|null=null;
export async function tabId(){if(!tabClaim){tabClaim=claimTabIdentity(sessionStorage);window.addEventListener('pagehide',()=>{void tabClaim?.then(c=>c.close());tabClaim=null;},{once:true});}return (await tabClaim).id;}
export const readingApi={
 list:()=>rpc<Room[]>('list_open_rooms'),
 mine:()=>rpc<Room[]>('list_my_rooms'),
 join:(roomId:string,clientId:string,invite?:string,takeover=false,bookId?:string)=>rpc<Snapshot>('join_book_session',{p_room_id:roomId,p_client_id:clientId,p_book_id:bookId||null,p_invite:invite||null,p_takeover:takeover}),
 snapshot:(roomId:string,invite?:string)=>rpc<Snapshot>('book_room_snapshot',{p_room_id:roomId,p_invite:invite||null}),
 command:(id:string,epoch:string,seq:number,action:ReadingAction,seat?:number,activity=false,note?:string)=>action==='leave'&&note!==undefined?rpc<Snapshot>('finish_book_session',{p_visit_id:id,p_epoch:epoch,p_seq:seq,p_body:note,p_activity:activity}):rpc<Snapshot>('reading_command',{p_visit_id:id,p_epoch:epoch,p_seq:seq,p_action:action,p_seat_no:seat??null,p_activity:activity}),
 summary:()=>rpc<Summary>('reading_summary'),
 profile:(nickname:string,avatar:string)=>rpc<Profile>('update_profile',{p_nickname:nickname,p_avatar:avatar}),
 create:(name:string,visibility:string)=>rpc<Room>('create_room',{p_name:name,p_visibility:visibility}),
 invite:(roomId:string)=>rpc<string>('rotate_invite',{p_room_id:roomId}),
 revoke:(roomId:string)=>rpc<void>('revoke_invite',{p_room_id:roomId}),
 room:(roomId:string,visibility:string,name:string)=>rpc<Room>('set_room_visibility',{p_room_id:roomId,p_visibility:visibility,p_name:name}),
};
export function roomChannel(roomId:string,onChange:()=>void,onPageTurn:()=>void,onStatus:(status:string)=>void){const db=getClient();const channel=db.channel(`room:${roomId}`,{config:{private:true,presence:{key:crypto.randomUUID()}}})
.on('broadcast',{event:'snapshot_changed'},()=>onChange())
.on('broadcast',{event:'page_turn'},()=>onPageTurn())
.on('presence',{event:'sync'},()=>{/* Presence is not seat authorization. */})
.subscribe((status)=>{onStatus(status);if(status==='SUBSCRIBED'){void channel.track({online:true});onChange();}});
return {channel,close:()=>{void db.removeChannel(channel);}};
}
export async function pageTurn(visitId:string,epoch:string){await rpc<void>('page_turn',{p_visit_id:visitId,p_epoch:epoch});}
