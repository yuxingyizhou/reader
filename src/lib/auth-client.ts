import {boundedFetch} from './bounded-fetch';
import type {SessionView} from '../server/cloudflare/protocol';
export type {SessionView};
export class ApiError extends Error{constructor(public code:string,public retryable=false,public detail=code){super(`${code}: ${detail}`);}}
export async function apiFetch<T>(path:string,init?:RequestInit,timeout=30000):Promise<T>{
 const response=await boundedFetch(path,{...init,credentials:'same-origin',cache:'no-store',headers:{'content-type':'application/json',...init?.headers}},timeout);
 const data=await response.json() as {error?:{code:string;message:string;retryable:boolean}};
 if(!response.ok){const e=data?.error;throw new ApiError(e?.code||'SERVICE_UNAVAILABLE',e?.retryable||response.status>=500,e?.message);}
 return data as T;
}
let epoch=0,tail:Promise<unknown>=Promise.resolve(),channel:BroadcastChannel|null=null,refreshTicket=0;
const listeners=new Set<(session:SessionView)=>void>();
const invalidations=new Set<()=>void>();
export function subscribeIdentityInvalidation(listener:()=>void){invalidations.add(listener);return()=>{invalidations.delete(listener);};}
export function identityVersion(){return epoch;}
async function refresh(broadcast:boolean){
 const ticket=++refreshTicket;epoch++;for(const listener of invalidations)listener();const session=await getSession();if(ticket!==refreshTicket)return;
 for(const listener of listeners)listener(session);if(broadcast)channel?.postMessage({type:'invalidate'});
}
function ensureChannel(){
 if(typeof window==='undefined'||typeof BroadcastChannel==='undefined'||channel)return;
 channel=new BroadcastChannel('reader-identity');channel.onmessage=e=>{if(e.data?.type==='invalidate')void refresh(false).catch(()=>{epoch++;for(const listener of listeners)listener(null);});};
}
export function subscribeIdentity(listener:(session:SessionView)=>void){ensureChannel();listeners.add(listener);return()=>{listeners.delete(listener);if(!listeners.size){channel?.close();channel=null;}};}
export function getSession(){return apiFetch<SessionView>('/api/session');}
export function getConfig(){return apiFetch<{selfHosted?:boolean;setupRequired?:boolean;setupSecret?:boolean;registrationEnabled:boolean;mailEnabled:boolean;wereadImportEnabled:boolean}>('/api/bookshelf/config');}
function mutation<T>(work:()=>Promise<T>):Promise<T>{
 ensureChannel();const run=()=>typeof navigator!=='undefined'&&navigator.locks?navigator.locks.request('reader-auth',work):work();const next=tail.then(run);tail=next.catch(()=>{});return next;
}
export function signInAnonymous(){return mutation(async()=>{if(await getSession())return;await apiFetch('/api/auth/sign-in/anonymous',{method:'POST',body:'{}'});await refresh(true);});}
export function signIn(email:string,password:string){return mutation(async()=>{await apiFetch('/api/auth/sign-in/email',{method:'POST',body:JSON.stringify({email,password})});await refresh(true);});}
export function signOut(){return mutation(async()=>{await apiFetch('/api/auth/sign-out',{method:'POST',body:'{}'});await refresh(true);});}
export function changeAdminEmail(email:string,password:string){return mutation(async()=>{await apiFetch('/api/admin/email',{method:'POST',body:JSON.stringify({email,password})});await refresh(true);});}
export function changePassword(currentPassword:string,newPassword:string){return mutation(async()=>{await apiFetch('/api/auth/change-password',{method:'POST',body:JSON.stringify({currentPassword,newPassword,revokeOtherSessions:true})});await refresh(true);});}
