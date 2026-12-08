import type {Env} from '../env';
import {one,read} from '../db';
import {fail} from '../errors';
import {lookupOpenLibrary} from '../open-library';
import {openLibraryCoverUrl} from '../../../lib/bookshelf/open-library';
import {safeCoverUrl} from '../../../lib/bookshelf/urls';
import {validIsbn} from '../../../lib/bookshelf/normalize';
import {downloadCover} from './download';
import {coverFailureCode,type CoverFailureStage} from '../../../lib/bookshelf/cover-errors';
import type {EpubMetadata} from '../../../lib/reader/epub-metadata';

export type CoverState='queued'|'saving'|'ready'|'failed'|'deleted'|'missing';
export type CoverRow={entry_id:string;source_json:string;resolved_source:string|null;state:CoverState;generation:number;object_key:string|null;mime:string|null;bytes:number;attempts:number;retry_at:number;updated_at:number;saved_at:number|null;last_error:string|null};
type Options={fetcher?:typeof fetch;lookup?:(isbn:string)=>Promise<string|null>};
const row=(env:Env,id:string)=>one<CoverRow>(env.DB,'SELECT * FROM book_covers WHERE entry_id=?',[id]);
const cleanup=(env:Env,key:string)=>env.DB.prepare('INSERT INTO book_cover_cleanup(object_key) VALUES(?) ON CONFLICT(object_key) DO UPDATE SET generation=generation+1').bind(key).run();

export async function saveEmbeddedCover(env:Env,entryId:string,uploadId:string,cover:NonNullable<EpubMetadata['cover']>){
 const bucket=env.READER_FILES;
 const current=await row(env,entryId);
 if(!bucket||!current||current.state==='ready'||current.state==='deleted')return;
 const key=`covers/${entryId}/${crypto.randomUUID()}`;
 try{
  await bucket.put(key,cover.bytes,{httpMetadata:{contentType:cover.mime}});
  const now=Date.now();
  const saved=await env.DB.prepare(`UPDATE book_covers SET state='ready',generation=generation+1,object_key=?,epub_embedded=1,
   mime=?,bytes=?,resolved_source=NULL,attempts=0,retry_at=0,updated_at=?,saved_at=?,last_error=NULL
   WHERE entry_id=? AND generation=? AND state NOT IN ('ready','deleted') AND
   EXISTS (SELECT 1 FROM reader_uploads u JOIN shelf_entries e ON e.user_id=u.owner_id AND e.book_id=u.book_id
    WHERE u.id=? AND u.status='ready' AND e.id=book_covers.entry_id AND e.hidden=0)`)
   .bind(key,cover.mime,cover.bytes.length,now,now,entryId,current.generation,uploadId).run();
  if(saved.meta.changes)return;
 }catch(error){
  await cleanup(env,key);
  throw error;
 }
 await cleanup(env,key);
}

export async function saveCover(env:Env,id:string,options:Options={}):Promise<CoverState>{
 if(!env.READER_FILES)fail('READER_STORAGE_UNCONFIGURED',503);
 const current=await row(env,id),now=Date.now();if(!current)fail('NOT_FOUND',404);
 if(current.state==='ready'||current.state==='deleted'||current.state==='missing'||current.state==='saving'&&current.retry_at>now||current.state==='failed'&&(current.attempts>=3||current.retry_at>now))return current.state;
 const key=`covers/${id}/${crypto.randomUUID()}`;
 const claim=await env.DB.prepare("UPDATE book_covers SET state='saving',object_key=?,generation=generation+1,attempts=attempts+1,retry_at=?,updated_at=? WHERE entry_id=? AND generation=? AND state=?").bind(key,now+90000,now,id,current.generation,current.state).run();
 if(!claim.meta.changes)return (await row(env,id))?.state||'missing';
 const generation=current.generation+1;
 let stage:CoverFailureStage='lookup';
 try{
  const metadata=JSON.parse(current.source_json),direct=openLibraryCoverUrl(metadata)||safeCoverUrl(metadata.coverUrl);
  let source=direct||current.resolved_source;
  if(!source&&validIsbn(metadata.isbn||''))source=await (options.lookup||(async(isbn:string)=>{const result=await lookupOpenLibrary(env,isbn);return result.found?openLibraryCoverUrl(result):null;}))(metadata.isbn);
  if(!source){await env.DB.prepare("UPDATE book_covers SET state='missing',object_key=NULL,last_error='COVER_NOT_FOUND',updated_at=? WHERE entry_id=? AND generation=? AND state='saving'").bind(Date.now(),id,generation).run();return 'missing';}
  stage='download';const image=await downloadCover(source,options.fetcher);
  stage='storage';
  await env.READER_FILES.put(key,image.bytes,{httpMetadata:{contentType:image.mime}});
  stage='registry';
  const publish=await env.DB.prepare("UPDATE book_covers SET state='ready',epub_embedded=0,resolved_source=?,mime=?,bytes=?,saved_at=?,updated_at=?,last_error=NULL,retry_at=0 WHERE entry_id=? AND generation=? AND state='saving' AND object_key=?").bind(source,image.mime,image.bytes.length,Date.now(),Date.now(),id,generation,key).run();
  if(!publish.meta.changes)await cleanup(env,key);
 }catch(error){
  await env.DB.prepare("UPDATE book_covers SET state='failed',object_key=NULL,last_error=?,updated_at=?,retry_at=? WHERE entry_id=? AND generation=? AND state='saving'").bind(coverFailureCode(error,stage),Date.now(),Date.now()+Math.min(3600000,60000*2**current.attempts),id,generation).run();
  await cleanup(env,key);
 }
 return (await row(env,id))?.state||'missing';
}
export async function deleteCover(env:Env,id:string){
 const result=await env.DB.prepare("UPDATE book_covers SET state='deleted',generation=generation+1,object_key=NULL,mime=NULL,bytes=0,saved_at=NULL,last_error=NULL,updated_at=? WHERE entry_id=?").bind(Date.now(),id).run();
 if(!result.meta.changes)fail('NOT_FOUND',404);
}
export async function retryCover(env:Env,id:string){
 const result=await env.DB.prepare("UPDATE book_covers SET state='queued',generation=generation+1,object_key=NULL,mime=NULL,bytes=0,saved_at=NULL,attempts=0,retry_at=0,last_error=NULL,updated_at=? WHERE entry_id=? AND state!='ready' AND state!='saving'").bind(Date.now(),id).run();
 if(!result.meta.changes)fail('COVER_BUSY',409,true);
}
export async function queueCoverBackfill(env:Env){
 // Missing ISBN matches may be retried explicitly. Deleted covers are never requeued implicitly.
 await env.DB.prepare("UPDATE book_covers SET state='queued',attempts=0,retry_at=0,last_error=NULL WHERE state='failed' OR (state='missing' AND NULLIF(json_extract(source_json,'$.isbn'),'') IS NOT NULL)").run();
 return coverStats(env);
}
export async function coverStats(env:Env){
 const rows=await read<{state:CoverState;n:number}>(env.DB,{sql:'SELECT state,COUNT(*) n FROM book_covers GROUP BY state',params:[]});
 const stats={total:0,queued:0,saving:0,ready:0,failed:0,deleted:0,missing:0};for(const r of rows){stats[r.state]=r.n;stats.total+=r.n;}return stats;
}
export async function processCoverJobs(env:Env,limit=3,options:Options={}){
 if(!env.READER_FILES)return {processed:0};const now=Date.now();
 const jobs=await read<{entry_id:string}>(env.DB,{sql:"SELECT entry_id FROM book_covers WHERE state='queued' OR (state='failed' AND attempts<3 AND retry_at<=?) OR (state='saving' AND retry_at<=?) ORDER BY updated_at,entry_id LIMIT ?",params:[now,now,Math.max(1,Math.min(10,limit))]});
 for(const job of jobs)await saveCover(env,job.entry_id,options);await drainCoverCleanup(env,5);return {processed:jobs.length};
}
// A writer can be interrupted after R2 put and before its compensating cleanup.
// Scan bounded pages with a grace period; object keys are unique and never reused.
export async function sweepCoverOrphans(env:Env,limit=10){
 if(!env.READER_FILES)return;
 const checkpoint=await one<{cursor:string|null}>(env.DB,'SELECT cursor FROM book_cover_maintenance WHERE id=1');
 const list=await env.READER_FILES.list({prefix:'covers/',limit:Math.max(1,Math.min(100,limit)),...(checkpoint?.cursor?{cursor:checkpoint.cursor}:{})});
 for(const object of list.objects){
  if(object.uploaded.getTime()>Date.now()-3600000)continue;
  const referenced=await one<{entry_id:string}>(env.DB,'SELECT entry_id FROM book_covers WHERE object_key=? LIMIT 1',[object.key]);
  if(!referenced)await env.READER_FILES.delete(object.key);
 }
 await env.DB.prepare('UPDATE book_cover_maintenance SET cursor=? WHERE id=1').bind(list.truncated?list.cursor:null).run();
}
export async function drainCoverCleanup(env:Env,limit=30){
 if(!env.READER_FILES)return;const jobs=await read<{object_key:string;generation:number}>(env.DB,{sql:'SELECT object_key,generation FROM book_cover_cleanup ORDER BY created_at LIMIT ?',params:[Math.min(100,limit)]});
 for(const job of jobs)try{await env.READER_FILES.delete(job.object_key);await env.DB.prepare('DELETE FROM book_cover_cleanup WHERE object_key=? AND generation=?').bind(job.object_key,job.generation).run();}catch{/* Leave the outbox record for the next scheduled attempt. */}
}
