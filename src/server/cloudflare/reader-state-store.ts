import {ownedReaderBook} from './private-books';
import {localCoverUrl} from '../../lib/bookshelf/cover-image';
import {safeCoverUrl} from '../../lib/bookshelf/urls';
import {coverId} from '../../lib/bookshelf/open-library';
import {one,read,statement,version} from './db';
import {write} from './reading';
import {fail} from './errors';
import type {Actor,Statement} from './protocol';
import type {AnnotationValue,BookmarkValue,ReaderCloudRecord,ReaderOperation,ReaderOperationResult,ReaderPoint,ReaderProgressRecord,ReaderRecentItem,ReaderRecord,ReaderScope,ReaderStatePage} from '../../lib/reader/state-types';
type Head={value_json:string|null;revision:number;state_version:number;updated_at:number;device_id:string|null};
type Row={id:string;value_json:string|null;revision:number;created_at:number;updated_at:number;deleted:number};
const scopeSql='user_id=? AND book_id=? AND hash=?';
const params=(userId:string,scope:ReaderScope)=>[userId,scope.bookId,scope.hash];
const progress=(row:Head|null):ReaderProgressRecord=>({value:row?.value_json?JSON.parse(row.value_json):null,revision:row?.revision||0,updatedAt:row?.updated_at||0,deviceId:row?.device_id||null});
const record=<T>(row:Row):ReaderRecord<T>=>({id:row.id,value:row.deleted?null:row.value_json?JSON.parse(row.value_json):null,revision:row.revision,createdAt:row.created_at,updatedAt:row.updated_at,deleted:!!row.deleted});
const head=(db:D1Database,userId:string,scope:ReaderScope)=>one<Head>(db,`SELECT * FROM reader_progress WHERE ${scopeSql}`,params(userId,scope));
const encode=(v:unknown)=>btoa(JSON.stringify(v));
function decode(v:string){try{if(v.length>2048)fail('INVALID_INPUT');const item=JSON.parse(atob(v));if(!item||typeof item!=='object'||Array.isArray(item))fail('INVALID_INPUT');return item;}catch{fail('INVALID_INPUT');}}
async function exists(db:D1Database,scope:ReaderScope,userId:string){await ownedReaderBook(db,userId,scope.bookId);}
export async function readReaderState(db:D1Database,userId:string,scope:ReaderScope,cursor:string|null,knownVersion:number|null=null):Promise<ReaderStatePage>{
 await exists(db,scope,userId);const before=await head(db,userId,scope),stateVersion=before?.state_version||0;
 if(knownVersion!==null&&knownVersion===stateVersion&&!cursor)return {scope,stateVersion,progress:progress(before),annotations:[],bookmarks:[],nextCursor:null,unchanged:true};
 const page=cursor?decode(cursor):null;if(page&&(page.bookId!==scope.bookId||page.hash!==scope.hash||typeof page.a!=='string'||typeof page.b!=='string'||!Number.isSafeInteger(page.version)))fail('INVALID_INPUT');if(page&&page.version!==stateVersion)fail('READER_STATE_CHANGED',409,true);
 const a=await read<Row>(db,{sql:`SELECT * FROM reader_annotations WHERE ${scopeSql} AND id>? ORDER BY id LIMIT 101`,params:[...params(userId,scope),page?.a||'']}),b=await read<Row>(db,{sql:`SELECT * FROM reader_bookmarks WHERE ${scopeSql} AND id>? ORDER BY id LIMIT 101`,params:[...params(userId,scope),page?.b||'']});
 if((await head(db,userId,scope))?.state_version!==before?.state_version)fail('READER_STATE_CHANGED',409,true);
 return {scope,stateVersion,progress:progress(before),annotations:a.slice(0,100).map(r=>record<AnnotationValue>(r)),bookmarks:b.slice(0,100).map(r=>record<BookmarkValue>(r)),nextCursor:a.length>100||b.length>100?encode({...scope,version:stateVersion,a:a.slice(0,100).at(-1)?.id||page?.a||'',b:b.slice(0,100).at(-1)?.id||page?.b||''}):null};
}
function recentCover(value:string|null){try{const metadata=JSON.parse(value||'null');if(!metadata)return null;const url=safeCoverUrl(metadata.coverUrl),id=coverId(metadata.openLibraryCoverId);return metadata._entry?{coverUrl:url,openLibraryCoverId:id,localCoverUrl:localCoverUrl(metadata._entry,metadata._state||'missing',metadata._generation||1)}:url||id?{coverUrl:url,openLibraryCoverId:id}:null;}catch{return null;}}
export async function readRecentReaderState(db:D1Database,userId:string,cursor:string|null,bookId:string|null=null):Promise<{items:ReaderRecentItem[];nextCursor:string|null}>{
 const after=cursor?decode(cursor):null;if(after&&(!Number.isSafeInteger(after.at)||typeof after.bookId!=='string'||typeof after.hash!=='string'))fail('INVALID_INPUT');
 const rows=await read<Head&{book_id:string;hash:string;title:string;author:string;upload_id:string|null;cover_metadata:string|null}>(db,{sql:`SELECT p.*,b.title,b.author,(SELECT json_set(e.metadata,'$._entry',e.id,'$._state',(SELECT state FROM book_covers WHERE entry_id=e.id),'$._generation',(SELECT generation FROM book_covers WHERE entry_id=e.id)) FROM shelf_entries e WHERE e.user_id=p.user_id AND e.book_id=p.book_id AND e.hidden=0 ORDER BY e.added_at DESC,e.id LIMIT 1) cover_metadata,(SELECT id FROM reader_uploads u WHERE u.book_id=p.book_id AND u.sha256=p.hash AND u.owner_id=p.user_id AND u.status='ready' ORDER BY created_at DESC,id LIMIT 1) upload_id FROM reader_progress p JOIN books b ON b.id=p.book_id WHERE p.user_id=? AND p.value_json IS NOT NULL ${bookId?'AND p.book_id=?':''} ${after?'AND (p.updated_at<? OR (p.updated_at=? AND (p.book_id>? OR (p.book_id=? AND p.hash>?))))':''} ORDER BY p.updated_at DESC,p.book_id,p.hash LIMIT 13`,params:[userId,...(bookId?[bookId]:[]),...(after?[after.at,after.at,after.bookId,after.bookId,after.hash]:[])]});
 const items=rows.slice(0,12).map(r=>({scope:{bookId:r.book_id,hash:r.hash},title:r.title,author:r.author,position:JSON.parse(r.value_json!) as ReaderPoint,updatedAt:r.updated_at,uploadId:r.upload_id,cover:recentCover(r.cover_metadata)})),last=items.at(-1);
 return {items,nextCursor:rows.length>12&&last?encode({at:last.updatedAt,...last.scope}):null};
}
async function digest(value:unknown){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))].map(v=>v.toString(16).padStart(2,'0')).join('');}
export async function mutateReaderState(db:D1Database,actor:Actor,scope:ReaderScope,operations:ReaderOperation[],now:number):Promise<{results:ReaderOperationResult[];stateVersion:number}>{
 await exists(db,scope,actor.userId);const p=params(actor.userId,scope),results:ReaderOperationResult[]=[];
 for(const op of operations){
  const payloadHash=await digest(op),receipt=await one<{payload_hash:string;result_json:string}>(db,`SELECT payload_hash,result_json FROM reader_sync_receipts WHERE ${scopeSql} AND op_id=?`,[...p,op.opId]);
  if(receipt){results.push(receipt.payload_hash===payloadHash?JSON.parse(receipt.result_json):{opId:op.opId,status:'rejected',code:'READER_OP_REUSED'});continue;}
  const currentHead=await head(db,actor.userId,scope),table=op.kind==='annotation'?'reader_annotations':'reader_bookmarks';
  const row=op.kind==='progress'?null:await one<Row>(db,`SELECT * FROM ${table} WHERE ${scopeSql} AND id=?`,[...p,op.id]);
  const current:ReaderCloudRecord|null=op.kind==='progress'?progress(currentHead):row?record(row):null;
  if((current?.revision||0)!==op.baseRevision){results.push({opId:op.opId,status:'conflict',current});continue;}
  if(op.kind!=='progress'&&op.value&&(!row||row.deleted)){
   // Deleted IDs are immutable tombstones. Restoring requires a new annotation ID.
   if(row?.deleted){results.push({opId:op.opId,status:'conflict',current});continue;}
   const count=(await one<{n:number}>(db,`SELECT COUNT(*) n FROM ${table} WHERE ${scopeSql} AND deleted=0`,p))!.n;
   if(count>=(op.kind==='annotation'?1000:100)){results.push({opId:op.opId,status:'rejected',code:'READER_LIMIT'});continue;}
  }
  const nextRevision=op.baseRevision+1;
  const next:ReaderCloudRecord=op.kind==='progress'?{value:op.value,revision:nextRevision,updatedAt:now,deviceId:op.deviceId}:{id:op.id,value:op.value,revision:nextRevision,createdAt:row?.created_at||now,updatedAt:now,deleted:op.value===null};
  const result:ReaderOperationResult={opId:op.opId,status:'applied',record:next};
  const commands:Statement[]=[statement('INSERT OR IGNORE INTO reader_progress(user_id,book_id,hash) VALUES(?,?,?)',...p)];
  if(op.kind==='progress')commands.push(statement(`UPDATE reader_progress SET value_json=?,revision=?,updated_at=?,device_id=? WHERE ${scopeSql}`,JSON.stringify(op.value),nextRevision,now,op.deviceId,...p));
  else commands.push(statement(`INSERT INTO ${table}(user_id,book_id,hash,id,value_json,revision,created_at,updated_at,deleted) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,book_id,hash,id) DO UPDATE SET value_json=excluded.value_json,revision=excluded.revision,updated_at=excluded.updated_at,deleted=excluded.deleted`,...p,op.id,op.value===null?null:JSON.stringify(op.value),nextRevision,row?.created_at||now,now,op.value===null?1:0));
  commands.push(statement(`UPDATE reader_progress SET state_version=state_version+1 WHERE ${scopeSql}`,...p),statement(`DELETE FROM reader_sync_receipts WHERE ${scopeSql} AND created_at<?`,...p,now-30*86400000),statement('INSERT INTO reader_sync_receipts(user_id,book_id,hash,op_id,payload_hash,result_json,created_at) VALUES(?,?,?,?,?,?,?)',...p,op.opId,payloadHash,JSON.stringify(result),now));
  await write(db,commands,await version(db,'business'));results.push(result);
 }
 return {results,stateVersion:(await head(db,actor.userId,scope))?.state_version||0};
}
export function readerStateCleanupStatements(kind:'user'|'book',id:string):Statement[]{return ['reader_sync_receipts','reader_annotations','reader_bookmarks','reader_progress'].map(table=>statement(`DELETE FROM ${table} WHERE ${kind==='user'?'user_id':'book_id'}=?`,id));}
