import type {Env} from '../../env';
import type {Actor} from '../../protocol';
import type {JevSettings} from '../../../../lib/library/models';
import {one,statement} from '../../db';
import {write} from '../../reading/reading';
import {rateStatement} from '../../rate-limits';
import {fail} from '../../errors';
import {record,keys,revision,text} from '../validation';
import {encryptJevKey,decryptJevKey,encryptionReady} from './jev-crypto';
import {overview} from '../insights';
import {omitRestrictedIntroductions} from '../organizer/book-organizer-rights';
import {sanitizePublicLibrary} from '../publications';
import {batchSize,recommendWithJev} from './jev-provider';
export interface JevRow {credential:string|null;enabled:number;public_enabled:number;model:string;daily_limit:number;revision:number}
export const jevRow=(db:D1Database,owner:string)=>one<JevRow>(db,'SELECT credential,enabled,public_enabled,model,daily_limit,revision FROM library_jev_settings WHERE owner_id=?',[owner]);
const day=(now:number)=>new Date(now).toISOString().slice(0,10);
export async function jevSettings(env:Env,owner:string,now=Date.now()):Promise<JevSettings>{const r=await jevRow(env.DB,owner),usage=await one<{used:number}>(env.DB,'SELECT used FROM library_jev_usage WHERE owner_id=? AND day=?',[owner,day(now)]);return {configured:!!r?.credential,enabled:!!r?.enabled,publicEnabled:!!r?.public_enabled,model:r?.model||'jev-latest',dailyLimit:r?.daily_limit||30,usedToday:usage?.used||0,encryptionReady:encryptionReady(env),revision:r?.revision||0};}
export async function jevChange(env:Env,actor:Actor,action:string,input:unknown){const v=record(input),old=await jevRow(env.DB,actor.userId);revision(v.expectedRevision,old?.revision||0);keys(v,action==='jev.delete'?['expectedRevision']:['apiKey','enabled','publicEnabled','model','dailyLimit','expectedRevision']);let credential=old?.credential||null,enabled=!!old?.enabled,publicEnabled=!!old?.public_enabled,model=old?.model||'jev-latest',dailyLimit=old?.daily_limit||30;
 if(action==='jev.delete'){credential=null;enabled=false;publicEnabled=false;}else {if(v.apiKey!==undefined){const apiKey=text(v.apiKey,512,false)!;if(/[\s\x00-\x1f\x7f]/.test(apiKey))fail('INVALID_INPUT');credential=await encryptJevKey(env,actor.userId,apiKey);}for(const f of ['enabled','publicEnabled'])if(v[f]!==undefined&&typeof v[f]!=='boolean')fail('INVALID_INPUT');if(v.enabled!==undefined)enabled=v.enabled as boolean;if(v.publicEnabled!==undefined)publicEnabled=v.publicEnabled as boolean;if(v.model!==undefined){model=text(v.model,80,false)!;if(!/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(model))fail('INVALID_INPUT');}if(v.dailyLimit!==undefined){if(!Number.isInteger(v.dailyLimit)||Number(v.dailyLimit)<1||Number(v.dailyLimit)>100)fail('INVALID_INPUT');dailyLimit=Number(v.dailyLimit);}if((enabled||publicEnabled)&&!credential)fail('JEV_KEY_REQUIRED');}
 const result={configured:!!credential,enabled,publicEnabled,model,dailyLimit,usedToday:(await jevSettings(env,actor.userId)).usedToday,encryptionReady:encryptionReady(env),revision:(old?.revision||0)+1};return {result,statement:statement('INSERT INTO library_jev_settings(owner_id,credential,enabled,public_enabled,model,daily_limit,revision) VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET credential=excluded.credential,enabled=excluded.enabled,public_enabled=excluded.public_enabled,model=excluded.model,daily_limit=excluded.daily_limit,revision=excluded.revision',actor.userId,credential,enabled?1:0,publicEnabled?1:0,model,dailyLimit,result.revision)};
}
export async function reserveJev(env:Env,actor:Actor|null,slug:string|null,input:unknown,now:number){const v=record(input);keys(v,slug?['query']:['query','probe']);const probe=!slug&&v.probe===true;const query=probe?'连接测试':text(v.query,500,false)!;let owner=actor?.userId||'',publicationRevision:number|null=null,candidates:{id:string;title:string;author:string;intro?:string|null;category?:string|null;tags?:string[];publicationYear?:number|null;isbn?:string|null}[]=[];
 if(slug){
  const p=await one<{owner_id:string;revision:number;snapshot_json:string;selection_json:string}>(env.DB,
   'SELECT p.owner_id,p.revision,p.snapshot_json,p.selection_json FROM library_publications p JOIN user u ON u.id=p.owner_id WHERE p.slug=? AND p.enabled=1 AND COALESCE(u.banned,0)=0',[slug]);
  if(!p)fail('NOT_FOUND',404);
  owner=p.owner_id;publicationRevision=p.revision;
  const books=sanitizePublicLibrary(JSON.parse(p.snapshot_json)).books;
  candidates=(await omitRestrictedIntroductions(env.DB,owner,books,JSON.parse(p.selection_json).entryIds||[],'model'))
   .map((b,index)=>({id:String(index),title:b.title,author:b.author,intro:b.intro,category:b.category,tags:b.tags,publicationYear:b.publicationYear,isbn:b.isbn}));
 }else if(probe&&actor){
  candidates=[{id:'probe',title:'连接测试',author:''}];
 }else{
  if(!actor)fail('UNAUTHENTICATED',401);
  const books=(await overview(env.DB,actor)).books;
  candidates=(await omitRestrictedIntroductions(env.DB,owner,books,books.map(book=>book.id),'model'))
   .map(b=>({id:b.id,title:b.title,author:b.author,intro:b.introSource==="epub"?null:b.intro,category:b.details.category,tags:b.details.tags,publicationYear:b.details.publicationYear,isbn:b.isbn}));
 }
 const config=await jevRow(env.DB,owner);if(!config?.credential||!config.enabled||(slug&&!config.public_enabled))fail('SEMANTIC_SEARCH_UNCONFIGURED',503);
 const batches=Math.max(1,Math.ceil(candidates.length/batchSize));

 const usage=await one<{used:number}>(env.DB,'SELECT used FROM library_jev_usage WHERE owner_id=? AND day=?',[owner,day(now)]);
 if((usage?.used||0)+batches>config.daily_limit)fail('JEV_DAILY_LIMIT',429);
 const auth=actor?[statement('INSERT INTO library_write_auth(owner_id,session_id,checked_at) VALUES(?,?,?)',actor.userId,actor.sessionId,now),statement('DELETE FROM library_write_auth WHERE owner_id=? AND session_id=?',actor.userId,actor.sessionId)]:[];
 await write(env.DB,[...auth,await rateStatement(env.DB,`jev:${owner}`,5,now),statement('INSERT INTO library_jev_usage(owner_id,day,used) VALUES(?,?,?) ON CONFLICT(owner_id,day) DO UPDATE SET used=used+?',owner,day(now),batches,batches)]);
 return {owner,slug,query,publicationRevision,config,candidates,probe};
}
type Ranked={id:string;score:number}[];
const cache=new Map<string,{expires:number;results:Ranked}>();
const running=new Set<string>();
export async function runJev(env:Env,reserved:Awaited<ReturnType<typeof reserveJev>>){
 const {owner,config,publicationRevision,slug,query,candidates}=reserved;
 const bytes=new TextEncoder().encode(JSON.stringify([owner,config.revision,config.model,publicationRevision,slug,query,candidates]));
 const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('.');
 const hit=cache.get(key);
 if(!reserved.probe&&hit&&hit.expires>Date.now())return hit.results;
 if(running.has(owner))fail('JEV_RATE_LIMITED',429);
 running.add(owner);
 try{
  const apiKey=await decryptJevKey(env,owner,config.credential!);
  const results=await recommendWithJev(apiKey,config.model,query,candidates,{fetcher:fetch,signal:AbortSignal.timeout(15000)});
  if(reserved.probe)return [];
  if(cache.size>=64)cache.delete(cache.keys().next().value!);
  cache.set(key,{expires:Date.now()+120000,results});return results;
 }finally{running.delete(owner);}
}
export async function finishJev(env:Env,reserved:Awaited<ReturnType<typeof reserveJev>>,results:{id:string;score:number}[]){const current=await jevRow(env.DB,reserved.owner),user=await one<{banned:number}>(env.DB,'SELECT COALESCE(banned,0) banned FROM user WHERE id=?',[reserved.owner]);if(!user||user.banned||!current?.enabled||!current.credential||current.revision!==reserved.config.revision)fail('JEV_REVOKED',409);
 if(reserved.slug){const p=await one<{revision:number}>(env.DB,'SELECT revision FROM library_publications WHERE owner_id=? AND slug=? AND enabled=1',[reserved.owner,reserved.slug]);if(!current.public_enabled||!p||p.revision!==reserved.publicationRevision)fail('JEV_REVOKED',409);}
 const ids=new Set(reserved.candidates.map(c=>c.id));const safe=results.filter(r=>ids.has(r.id)&&Number.isFinite(r.score));return reserved.slug?{mode:'live' as const,results:safe.map(r=>({index:Number(r.id),score:r.score})),publicationRevision:reserved.publicationRevision!}:{mode:'live' as const,results:safe.map(r=>({entryId:r.id,score:r.score}))};
}
