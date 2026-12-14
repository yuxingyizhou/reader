import type {Actor} from '../protocol';
import type {Env} from '../env';
import type {QrChallenge} from '../../../lib/music/types';
import {fail} from '../errors';
const encode=(a:Uint8Array)=>btoa(String.fromCharCode(...a));
function decode(s:string){return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}
export async function musicCryptoKey(value:string){try{const bytes=decode(value.trim());if(bytes.length!==32)throw Error();return await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);}catch{fail('MUSIC_CREDENTIAL_KEY_INVALID',503);}}
export async function sealMusic(key:string,userId:string,purpose:string,value:unknown):Promise<string>{const iv=crypto.getRandomValues(new Uint8Array(12));const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(JSON.stringify([userId,purpose]))},await musicCryptoKey(key),new TextEncoder().encode(JSON.stringify(value)));return encode(iv)+'.'+encode(new Uint8Array(encrypted));}
export async function openMusic<T>(key:string,userId:string,purpose:string,sealed:string):Promise<T>{try{const [iv,data]=sealed.split('.');const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv),additionalData:new TextEncoder().encode(JSON.stringify([userId,purpose]))},await musicCryptoKey(key),decode(data));return JSON.parse(new TextDecoder().decode(bytes));}catch{fail('MUSIC_RECONNECT_REQUIRED',409);}}
// Auth library's D1 dates are epoch milliseconds. Re-check sessions inside the write transaction.
const liveSession=`EXISTS(SELECT 1 FROM session s JOIN user u ON u.id=s.userId WHERE s.id=? AND s.userId=? AND s.expiresAt>? AND COALESCE(u.banned,0)=0 AND NOT EXISTS(SELECT 1 FROM account_change_locks l WHERE l.user_id=s.userId AND l.expires_at>CAST(strftime('%s','now') AS INTEGER)*1000))`;
export async function beginChallenge(env:Env,actor:Actor,now:number):Promise<string>{
 const id=crypto.randomUUID();const result=await env.DB.batch([env.DB.prepare(`INSERT INTO music_generations(user_id,current_id) SELECT ?,? WHERE ${liveSession} ON CONFLICT(user_id) DO UPDATE SET current_id=excluded.current_id`).bind(actor.userId,id,actor.sessionId,actor.userId,now),env.DB.prepare('DELETE FROM music_challenges WHERE user_id=? AND EXISTS(SELECT 1 FROM music_generations WHERE user_id=? AND current_id=?)').bind(actor.userId,actor.userId,id)]);if(!result[0].meta.changes)fail('UNAUTHENTICATED',401);return id;
}
export async function createChallenge(env:Env,actor:Actor,upstreamKey:string,image:string,now:number,reservedId?:string):Promise<QrChallenge>{
 const id=reservedId||await beginChallenge(env,actor,now),expires=now+300000,sealed=await sealMusic(env.MUSIC_CREDENTIAL_KEY!,actor.userId,'challenge',upstreamKey);
 const result=await env.DB.batch([env.DB.prepare('DELETE FROM music_challenges WHERE expires_at<?').bind(now),env.DB.prepare(`INSERT INTO music_challenges(id,user_id,session_id,sealed_key,expires_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM music_generations WHERE user_id=? AND current_id=?) AND ${liveSession} ON CONFLICT(user_id) DO UPDATE SET id=excluded.id,session_id=excluded.session_id,sealed_key=excluded.sealed_key,expires_at=excluded.expires_at,last_poll=0`).bind(id,actor.userId,actor.sessionId,sealed,expires,actor.userId,id,actor.sessionId,actor.userId,now)]);
 if(!result[1].meta.changes)fail('MUSIC_QR_EXPIRED',410);return {id,image,expiresAt:new Date(expires).toISOString()};
}
export async function claimPoll(db:D1Database,actor:Actor,id:string,now:number):Promise<string>{
 // D1 batches and the MySQL adapter execute both statements in one transaction.
 const [claim,read]=await db.batch([
  db.prepare(`UPDATE music_challenges SET last_poll=? WHERE id=? AND user_id=? AND session_id=? AND expires_at>? AND last_poll<=? AND ${liveSession}`).bind(now,id,actor.userId,actor.sessionId,now,now-2000,actor.sessionId,actor.userId,now),
  db.prepare('SELECT sealed_key FROM music_challenges WHERE id=? AND user_id=? AND session_id=? AND last_poll=?').bind(id,actor.userId,actor.sessionId,now)
 ]);
 const row=claim.meta.changes?read.results[0] as {sealed_key:string}|undefined:undefined;
 if(!row){const q=await db.prepare('SELECT last_poll,expires_at FROM music_challenges WHERE id=? AND user_id=? AND session_id=?').bind(id,actor.userId,actor.sessionId).first<{last_poll:number;expires_at:number}>();if(q&&q.expires_at>now&&q.last_poll>now-2000)fail('RATE_LIMITED',429,true);fail('MUSIC_QR_EXPIRED',410);}return row.sealed_key;
}
export async function saveConnection(env:Env,actor:Actor,id:string,cookie:string,neteaseUid:string,now:number):Promise<boolean>{
 const sealed=await sealMusic(env.MUSIC_CREDENTIAL_KEY!,actor.userId,'connection',{cookie,uid:neteaseUid});
 const result=await env.DB.batch([env.DB.prepare(`INSERT INTO music_connections(user_id,sealed,updated_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM music_challenges c JOIN music_generations g ON g.user_id=c.user_id AND g.current_id=c.id WHERE c.id=? AND c.user_id=? AND c.session_id=? AND c.expires_at>?) AND ${liveSession} ON CONFLICT(user_id) DO UPDATE SET sealed=excluded.sealed,updated_at=excluded.updated_at`).bind(actor.userId,sealed,now,id,actor.userId,actor.sessionId,now,actor.sessionId,actor.userId,now),env.DB.prepare('DELETE FROM music_challenges WHERE id=? AND user_id=?').bind(id,actor.userId),env.DB.prepare('DELETE FROM music_generations WHERE current_id=? AND user_id=?').bind(id,actor.userId)]);
 return !!result[0].meta.changes;
}
export async function readConnection(env:Env,userId:string){const row=await env.DB.prepare('SELECT sealed FROM music_connections WHERE user_id=?').bind(userId).first<{sealed:string}>();return row?openMusic<{cookie:string;uid:string}>(env.MUSIC_CREDENTIAL_KEY!,userId,'connection',row.sealed):null;}
export async function disconnectMusic(db:D1Database,userId:string):Promise<void>{await db.batch([db.prepare('DELETE FROM music_generations WHERE user_id=?').bind(userId),db.prepare('DELETE FROM music_challenges WHERE user_id=?').bind(userId),db.prepare('DELETE FROM music_connections WHERE user_id=?').bind(userId)]);}
