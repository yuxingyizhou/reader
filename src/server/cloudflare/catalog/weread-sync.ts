import type {Actor} from '../protocol';
import type {WereadTarget,WereadSyncRow,WereadSyncPreview} from '../../../lib/weread/types';
import {read,statement,version} from '../db';
import {fail} from '../errors';
import {iso} from '../clock';
import {loadWereadProgress} from '../../../lib/weread/client';
import {write} from '../reading/reading';
import {SHELF_SELECT,shelfItem,type ShelfRow} from '../shelf/shelf-store';
export async function wereadTargets(db:D1Database,actor:Actor):Promise<WereadTarget[]>{
 if(actor.isAnonymous)fail('FORMAL_ACCOUNT_REQUIRED',403);
 const rows=await read<{entryId:string;externalId:string;title:string;status:WereadTarget['status'];last_read_at:number|null;seconds:number}>(db,{sql:"SELECT e.id entryId,s.external_id externalId,json_extract(e.metadata,'$.title') title,e.status,p.last_read_at,COALESCE(p.seconds,0) seconds FROM shelf_sources s JOIN shelf_entries e ON e.id=s.entry_id AND e.user_id=s.user_id LEFT JOIN weread_book_progress p ON p.user_id=s.user_id AND p.external_id=s.external_id WHERE s.user_id=? AND s.provider='weread' AND e.hidden=0 ORDER BY e.id,s.external_id",params:[actor.userId]});
 return rows.map(r=>({entryId:r.entryId,externalId:r.externalId,title:r.title,status:r.status,lastReadAt:r.last_read_at?iso(r.last_read_at):null,externalSeconds:r.seconds}));
}
type SignedPreview={userId:string;sessionId:string;durationSource:'readingTime';createdAt:number;expiresAt:number;rows:WereadSyncRow[]};
const encode=(bytes:Uint8Array)=>btoa(Array.from(bytes,b=>String.fromCharCode(b)).join('')).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
function decode(value:string){return Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));}
async function signingKey(secret:string){return crypto.subtle.importKey('raw',new TextEncoder().encode(`weread-sync-v1:${secret}`),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);}
async function sign(p:SignedPreview,secret:string){const value=new TextEncoder().encode(JSON.stringify(p)),signature=await crypto.subtle.sign('HMAC',await signingKey(secret),value);return `${encode(value)}.${encode(new Uint8Array(signature))}`;}
async function verify(token:unknown,secret:string,actor:Actor,now:number):Promise<SignedPreview>{
 let p:SignedPreview;
 try{if(typeof token!=='string'||token.length>40000)throw Error();const parts=token.split('.');if(parts.length!==2)throw Error();const value=decode(parts[0]);if(!await crypto.subtle.verify('HMAC',await signingKey(secret),decode(parts[1]),value))throw Error();p=JSON.parse(new TextDecoder().decode(value));if(p.userId!==actor.userId||p.sessionId!==actor.sessionId||!Array.isArray(p.rows)||p.rows.length>20||!Number.isFinite(p.expiresAt)||!Number.isFinite(p.createdAt)||p.createdAt>now)throw Error();}catch{fail('SYNC_PREVIEW_INVALID',403);}
 if(p.durationSource!=='readingTime')fail('SYNC_PREVIEW_CHANGED',409);
 if(now>=p.expiresAt)fail('SYNC_PREVIEW_EXPIRED',409);return p;
}
export async function createSyncPreview(db:D1Database,actor:Actor,secret:string,key:string,externalIds:unknown,now:number,options:{fetcher:typeof fetch;signal:AbortSignal},importTargets?:unknown):Promise<WereadSyncPreview>{
 if(actor.isAnonymous)fail('FORMAL_ACCOUNT_REQUIRED',403);
 if(!Array.isArray(externalIds)||!externalIds.length||externalIds.length>20||externalIds.some(id=>typeof id!=='string'||!id||id.length>200)||new Set(externalIds).size!==externalIds.length)fail('INVALID_INPUT');
 const targets=await wereadTargets(db,actor),links=new Set<string>();
 if(importTargets!==undefined){
  if(!Array.isArray(importTargets)||importTargets.length!==externalIds.length||importTargets.some(id=>typeof id!=='string'||!id))fail('INVALID_INPUT');
  const owned=await read<{id:string;metadata:string;status:WereadTarget['status']}>(db,{sql:"SELECT id,metadata,status FROM shelf_entries WHERE user_id=? AND hidden=0 AND id IN (SELECT value FROM json_each(?))",params:[actor.userId,JSON.stringify(importTargets)]});
  externalIds.forEach((externalId,i)=>{
   const entry=owned.find(e=>e.id===importTargets[i]),bound=targets.find(t=>t.externalId===externalId);
   if(!entry||bound&&bound.entryId!==entry.id)fail('FORBIDDEN',403);
   if(bound)return;
   links.add(externalId);
   targets.push({entryId:entry.id,externalId,title:JSON.parse(entry.metadata).title,status:entry.status,lastReadAt:null,externalSeconds:0});
  });
 }
 const selected=externalIds.map(id=>targets.find(t=>t.externalId===id));if(selected.some(t=>!t))fail('FORBIDDEN',403);
 const result=await loadWereadProgress(key,externalIds,options),rows=result.items.map(item=>{const old=selected.find(t=>t!.externalId===item.externalId)!;return {...item,...(links.has(item.externalId)?{linkOnConfirm:true}:{}),entryId:old.entryId,title:old.title,previousStatus:old.status,previousSeconds:old.externalSeconds,previousReadAt:old.lastReadAt};}).filter(row=>importTargets===undefined||row.status!==row.previousStatus||row.seconds!==row.previousSeconds);
 const expiresAt=now+900000;
 return {rows,failed:result.failed.map(id=>selected.find(t=>t!.externalId===id)!.title),token:await sign({userId:actor.userId,sessionId:actor.sessionId,durationSource:'readingTime',createdAt:now,expiresAt,rows},secret),expiresAt:iso(expiresAt)};
}
export async function commitWereadSync(db:D1Database,actor:Actor,secret:string,token:unknown,now:number){
 if(actor.isAnonymous)fail('FORMAL_ACCOUNT_REQUIRED',403);
 const p=await verify(token,secret,actor,now),base=await version(db,'business');
 const current=await read<{external_id:string;entry_id:string;status:string;synced_at:number|null}>(db,{sql:"SELECT s.external_id,s.entry_id,e.status,p.synced_at FROM shelf_sources s JOIN shelf_entries e ON e.id=s.entry_id AND e.user_id=s.user_id LEFT JOIN weread_book_progress p ON p.user_id=s.user_id AND p.external_id=s.external_id WHERE s.user_id=? AND s.provider='weread' AND e.hidden=0 AND s.external_id IN (SELECT json_extract(value,'$.externalId') FROM json_each(?))",params:[actor.userId,JSON.stringify(p.rows)]});
 const rows:WereadSyncRow[]=[],bindings=[];
 const pending=p.rows.filter(r=>r.linkOnConfirm);
 const owned=pending.length?await read<{id:string;status:string}>(db,{sql:"SELECT id,status FROM shelf_entries WHERE user_id=? AND hidden=0 AND id IN (SELECT value FROM json_each(?))",params:[actor.userId,JSON.stringify(pending.map(r=>r.entryId))]}):[];
 for(const row of p.rows){const old=current.find(c=>c.external_id===row.externalId);
  if(!old&&row.linkOnConfirm){
   if(!owned.some(e=>e.id===row.entryId&&e.status===row.previousStatus))fail('SYNC_PREVIEW_CHANGED',409);
   bindings.push(statement("INSERT INTO shelf_sources(user_id,provider,external_id,entry_id,external_progress,source_private) VALUES(?,'weread',?,?,?,1)",actor.userId,row.externalId,row.entryId,row.progress));
   rows.push(row);continue;
  }
  if(!old||old.entry_id!==row.entryId)fail('SYNC_PREVIEW_CHANGED',409);if(old.synced_at!==null&&old.synced_at>=p.createdAt)continue;if(old.status!==row.previousStatus)fail('SYNC_PREVIEW_CHANGED',409);rows.push(row);}
 if(!rows.length)return {updated:0};
 const encoded=JSON.stringify(rows.map(r=>({...r,lastReadMs:r.lastReadAt?Date.parse(r.lastReadAt):null})));
 // One absolute snapshot per provider book: retries and later snapshots cannot add the same hours twice.
 const statements=[...bindings,statement("INSERT INTO weread_book_progress(user_id,external_id,entry_id,seconds,progress,status,last_read_at,amber_at,synced_at) SELECT ?,json_extract(value,'$.externalId'),json_extract(value,'$.entryId'),json_extract(value,'$.seconds'),json_extract(value,'$.progress'),json_extract(value,'$.status'),json_extract(value,'$.lastReadMs'),CASE WHEN json_extract(value,'$.seconds')>=18000 THEN ? ELSE NULL END,? FROM json_each(?) WHERE true ON CONFLICT(user_id,external_id) DO UPDATE SET seconds=excluded.seconds,progress=excluded.progress,status=excluded.status,last_read_at=excluded.last_read_at,amber_at=CASE WHEN excluded.seconds>=18000 THEN COALESCE(weread_book_progress.amber_at,excluded.amber_at) ELSE NULL END,synced_at=excluded.synced_at",actor.userId,now,p.createdAt,encoded)];
 // Multiple provider editions may share one entry; the most recently read edition controls status.

 statements.push(statement("UPDATE shelf_entries SET status=(SELECT status FROM weread_book_progress WHERE user_id=shelf_entries.user_id AND entry_id=shelf_entries.id ORDER BY COALESCE(last_read_at,0) DESC,synced_at DESC,external_id LIMIT 1),external_read_at=MAX(COALESCE(external_read_at,0),COALESCE((SELECT MAX(last_read_at) FROM weread_book_progress WHERE user_id=shelf_entries.user_id AND entry_id=shelf_entries.id),0)) WHERE user_id=? AND id IN (SELECT json_extract(value,'$.entryId') FROM json_each(?))",actor.userId,encoded));
 await write(db,statements,base);
 const items=(await read<ShelfRow>(db,{sql:`${SHELF_SELECT} WHERE e.user_id=? AND e.id IN (SELECT json_extract(value,'$.entryId') FROM json_each(?))`,params:[actor.userId,encoded]})).map(shelfItem);
 return {updated:rows.length,items};
}
