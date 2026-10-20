import {ownedReaderBook} from './private-books';
import type {Actor} from './protocol';
import {one,read,statement,version} from './db';
import {write} from './reading';
import {fail} from './errors';
import type {SharedUpload} from '../../lib/reader/shared-types';
export type UploadRow={id:string;book_id:string;owner_id:string;object_key:string;filename:string;bytes:number;sha256:string;status:'pending'|'uploading'|'ready';created_at:number;expires_at:number};
export const FILE_LIMIT=30*1024*1024,LIBRARY_LIMIT=5*1024*1024*1024;
export function registered(actor:Actor|null):Actor{if(!actor)fail('UNAUTHENTICATED',401);if(actor.isAnonymous)fail('LOGIN_REQUIRED',403);return actor;}
export function readerCleanupStatements(where:string,params:unknown[],now:number){return [statement(`INSERT OR IGNORE INTO reader_file_cleanup(object_key,bytes,created_at,available_at) SELECT object_key,bytes,?,CASE WHEN status='uploading' THEN ? ELSE 0 END FROM reader_uploads WHERE ${where}`,now,now+5*60000,...params),statement(`DELETE FROM reader_uploads WHERE ${where}`,...params)];}
export async function listReaderFiles(db:D1Database,actor:Actor,bookId:string|null,requested:number,hash:string|null=null,management=false){
 if(management&&actor.role!=='admin')fail('FORBIDDEN',403);
 if(!Number.isInteger(requested)||requested<1||requested>100000)fail('INVALID_INPUT');
 if(hash&&(!bookId||!/^[a-f0-9]{64}$/.test(hash)))fail('INVALID_INPUT');
 const filter="u.status='ready'"+(management?'':' AND u.owner_id=?')+(bookId?' AND u.book_id=?':'')+(hash?' AND u.sha256=?':''),params=[...(!management?[actor.userId]:[]),...(bookId?[bookId]:[]),...(hash?[hash]:[])],total=(await one<{n:number}>(db,`SELECT COUNT(*) n FROM reader_uploads u WHERE ${filter}`,params))!.n,pages=Math.max(1,Math.ceil(total/12)),page=Math.min(pages,requested);
 const rows=await read<UploadRow&{title:string;author:string}>(db,{sql:`SELECT u.*,b.title,b.author FROM reader_uploads u JOIN books b ON b.id=u.book_id WHERE ${filter} ORDER BY u.created_at DESC,u.id LIMIT 12 OFFSET ?`,params:[...params,(page-1)*12]});
 const items:SharedUpload[]=rows.map(row=>({id:row.id,bookId:row.book_id,title:row.title,author:row.author,filename:row.filename,bytes:row.bytes,sha256:row.sha256,createdAt:new Date(row.created_at).toISOString(),mine:row.owner_id===actor.userId,canDelete:row.owner_id===actor.userId||actor.role==='admin'}));return {items,total,page,pages,pageSize:12};
}
function ensureFileShelf(owner:string,book:string,now:number){return statement(`INSERT OR IGNORE INTO shelf_entries(id,user_id,book_id,metadata,identity_key,status,source,added_at) SELECT ?,?,b.id,json_object('title',b.title,'author',b.author,'isbn',NULL,'coverUrl',NULL,'intro',NULL,'sourceUrl',NULL),json_array(lower(replace(b.title,' ','')),lower(replace(b.author,' ','')),NULL),'want','file',? FROM books b WHERE b.id=? AND NOT EXISTS(SELECT 1 FROM shelf_entries e WHERE e.user_id=? AND e.book_id=b.id)`,'epub:'+owner+':'+book,owner,now,book,owner);}
export async function mutateReaderFile(db:D1Database,actor:Actor,action:string,args:Record<string,unknown>,now:number){
 const base=await version(db,'business');
 if(action==='reserve'){
  const {bookId,filename,bytes,sha256}=args;if(typeof bookId!=='string'||typeof filename!=='string'||!filename.trim()||Array.from(filename).length>240||/[\x00-\x1f/\\]/.test(filename)||!filename.toLowerCase().endsWith('.epub')||!Number.isInteger(bytes)||Number(bytes)<=0||typeof sha256!=='string'||!/^[a-f0-9]{64}$/.test(sha256))fail('INVALID_INPUT');if(Number(bytes)>FILE_LIMIT)fail('PAYLOAD_TOO_LARGE',413);
  await ownedReaderBook(db,actor.userId,bookId);
  if(args.reuse!==undefined&&typeof args.reuse!=='boolean')fail('INVALID_INPUT');if(args.reuse===true){const existing=await one<UploadRow>(db,"SELECT * FROM reader_uploads WHERE owner_id=? AND book_id=? AND sha256=? AND status='ready' ORDER BY created_at,id LIMIT 1",[actor.userId,bookId,sha256]);if(existing)return {id:existing.id,existing:true};}
  const size=(await one<{bytes:number}>(db,'SELECT (SELECT COALESCE(SUM(bytes),0) FROM reader_uploads)+(SELECT COALESCE(SUM(bytes),0) FROM reader_file_cleanup) bytes'))!.bytes;if(size+Number(bytes)>LIBRARY_LIMIT)fail('LIBRARY_FULL',409);
  const id=crypto.randomUUID(),object_key='epub/'+crypto.randomUUID()+'.epub';await write(db,[statement("INSERT INTO reader_uploads(id,book_id,owner_id,object_key,filename,bytes,sha256,status,created_at,expires_at) VALUES(?,?,?,?,?,?,?,'pending',?,?)",id,bookId,actor.userId,object_key,filename,bytes,sha256,now,now+15*60000)],base);return {id};
 }
 const row=await one<UploadRow>(db,'SELECT * FROM reader_uploads WHERE id=?',[args.id]);if(!row)fail('NOT_FOUND',404);
 if(action==='delete'){
  if(row.owner_id!==actor.userId&&actor.role!=='admin')fail('FORBIDDEN',403);if(args.confirmation!==row.filename)fail('CONFIRMATION_MISMATCH');await write(db,readerCleanupStatements('id=?',[row.id],now),base);return {ok:true};
 }
 if(row.owner_id!==actor.userId)fail('FORBIDDEN',403);if(row.expires_at<=now)fail('UPLOAD_EXPIRED',409);
 if(action==='claim'){if(row.status!=='pending')fail('UPLOAD_CONFLICT',409);await write(db,[statement("UPDATE reader_uploads SET status='uploading' WHERE id=?",row.id)],base);return {...row,status:'uploading'};}
 if(action==='finish'){if(row.status!=='uploading')fail('UPLOAD_CONFLICT',409);const existing=await one<UploadRow>(db,"SELECT * FROM reader_uploads WHERE owner_id=? AND book_id=? AND sha256=? AND status='ready' AND id<>? LIMIT 1",[actor.userId,row.book_id,row.sha256,row.id]);if(existing){await write(db,[...readerCleanupStatements('id=?',[row.id],now),ensureFileShelf(actor.userId,row.book_id,now)],base);return {ok:true,id:existing.id,existing:true};}await write(db,[statement("UPDATE reader_uploads SET status='ready' WHERE id=?",row.id),ensureFileShelf(actor.userId,row.book_id,now)],base);return {ok:true};}
 fail('INVALID_INPUT');
}
