import type {Actor} from './protocol';
import {one,read,statement,version} from './db';
import {write} from './reading';
import {fail} from './errors';
import type {SharedUpload} from '../../lib/reader/shared-types';
export type UploadRow={id:string;book_id:string;owner_id:string;object_key:string;filename:string;bytes:number;sha256:string;status:'pending'|'uploading'|'ready';created_at:number;expires_at:number};
export const FILE_LIMIT=30*1024*1024,LIBRARY_LIMIT=5*1024*1024*1024;
export function registered(actor:Actor|null):Actor{if(!actor)fail('UNAUTHENTICATED',401);if(actor.isAnonymous)fail('LOGIN_REQUIRED',403);return actor;}
export function readerCleanupStatements(where:string,params:unknown[],now:number){return [statement(`INSERT OR IGNORE INTO reader_file_cleanup(object_key,bytes,created_at,available_at) SELECT object_key,bytes,?,CASE WHEN status='uploading' THEN ? ELSE 0 END FROM reader_uploads WHERE ${where}`,now,now+5*60000,...params),statement(`DELETE FROM reader_uploads WHERE ${where}`,...params)];}
export async function listReaderFiles(db:D1Database,actor:Actor,bookId:string|null,requested:number,hash:string|null=null){
 if(!Number.isInteger(requested)||requested<1||requested>100000)fail('INVALID_INPUT');
 if(hash&&(!bookId||!/^[a-f0-9]{64}$/.test(hash)))fail('INVALID_INPUT');
 const filter="u.status='ready'"+(bookId?' AND u.book_id=?':'')+(hash?' AND u.sha256=?':''),params=[...(bookId?[bookId]:[]),...(hash?[hash]:[])],total=(await one<{n:number}>(db,`SELECT COUNT(*) n FROM reader_uploads u WHERE ${filter}`,params))!.n,pages=Math.max(1,Math.ceil(total/12)),page=Math.min(pages,requested);
 const rows=await read<UploadRow&{title:string;author:string}>(db,{sql:`SELECT u.*,b.title,b.author FROM reader_uploads u JOIN books b ON b.id=u.book_id WHERE ${filter} ORDER BY u.created_at DESC,u.id LIMIT 12 OFFSET ?`,params:[...params,(page-1)*12]});
 const items:SharedUpload[]=rows.map(row=>({id:row.id,bookId:row.book_id,title:row.title,author:row.author,filename:row.filename,bytes:row.bytes,sha256:row.sha256,createdAt:new Date(row.created_at).toISOString(),mine:row.owner_id===actor.userId,canDelete:row.owner_id===actor.userId||actor.role==='admin'}));return {items,total,page,pages,pageSize:12};
}
export async function mutateReaderFile(db:D1Database,actor:Actor,action:string,args:Record<string,unknown>,now:number){
 const base=await version(db,'business');
 if(action==='reserve'){
  const {bookId,filename,bytes,sha256}=args;if(typeof bookId!=='string'||typeof filename!=='string'||!filename.trim()||Array.from(filename).length>240||/[\x00-\x1f/\\]/.test(filename)||!filename.toLowerCase().endsWith('.epub')||!Number.isInteger(bytes)||Number(bytes)<=0||typeof sha256!=='string'||!/^[a-f0-9]{64}$/.test(sha256))fail('INVALID_INPUT');if(Number(bytes)>FILE_LIMIT)fail('PAYLOAD_TOO_LARGE',413);
  if(!await one(db,'SELECT id FROM books WHERE id=?',[bookId]))fail('BOOK_NOT_FOUND',404);
  const size=(await one<{bytes:number}>(db,'SELECT (SELECT COALESCE(SUM(bytes),0) FROM reader_uploads)+(SELECT COALESCE(SUM(bytes),0) FROM reader_file_cleanup) bytes'))!.bytes;if(size+Number(bytes)>LIBRARY_LIMIT)fail('LIBRARY_FULL',409);
  const id=crypto.randomUUID(),object_key='epub/'+crypto.randomUUID()+'.epub';await write(db,[statement("INSERT INTO reader_uploads(id,book_id,owner_id,object_key,filename,bytes,sha256,status,created_at,expires_at) VALUES(?,?,?,?,?,?,?,'pending',?,?)",id,bookId,actor.userId,object_key,filename,bytes,sha256,now,now+15*60000)],base);return {id};
 }
 const row=await one<UploadRow>(db,'SELECT * FROM reader_uploads WHERE id=?',[args.id]);if(!row)fail('NOT_FOUND',404);
 if(action==='delete'){
  if(row.owner_id!==actor.userId&&actor.role!=='admin')fail('FORBIDDEN',403);if(args.confirmation!==row.filename)fail('CONFIRMATION_MISMATCH');await write(db,readerCleanupStatements('id=?',[row.id],now),base);return {ok:true};
 }
 if(row.owner_id!==actor.userId)fail('FORBIDDEN',403);if(row.expires_at<=now)fail('UPLOAD_EXPIRED',409);
 if(action==='claim'){if(row.status!=='pending')fail('UPLOAD_CONFLICT',409);await write(db,[statement("UPDATE reader_uploads SET status='uploading' WHERE id=?",row.id)],base);return {...row,status:'uploading'};}
 if(action==='finish'){if(row.status!=='uploading')fail('UPLOAD_CONFLICT',409);await write(db,[statement("UPDATE reader_uploads SET status='ready' WHERE id=?",row.id)],base);return {ok:true};}
 fail('INVALID_INPUT');
}
