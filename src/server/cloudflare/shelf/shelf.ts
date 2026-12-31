import {ownedReaderBook} from './private-books';
import type {Actor,ApiRequest} from '../protocol';
import type {ShelfPage} from '../../../lib/bookshelf/types';
import type {Book} from '../../../lib/types';
import {one,read,statement,version} from '../db';
import {write} from '../reading/reading';
import {fail} from '../errors';
import {bookIdentity} from '../catalog/books';
import {SHELF_SELECT,metadataInput,shelfIdentity,statusInput,ownEntry,shelfItem,checkLinkedMetadata,type ShelfRow} from './shelf-store';
import {executeShelfImport} from './shelf-import';
import {deleteShelfEntries} from './shelf-delete';
import {wereadTargets} from '../catalog/weread-sync';
export async function executeShelf(db:D1Database,actor:Actor,input:ApiRequest,now:number):Promise<unknown>{
 if(input.method==='my_weread_sync_targets')return wereadTargets(db,actor);
 if(input.method==='preview_shelf_import'||input.method==='import_shelf_batch')return executeShelfImport(db,actor,input,now);
 const a=input.args,base=await version(db,'business');
 if(input.method==='shelf_reading_context'){
  const v=await one<{roomId:string;bookId:string|null}>(db,'SELECT room_id AS roomId,book_id AS bookId FROM reading_visits WHERE user_id=? AND ended_at IS NULL AND lease_until>?',[actor.userId,now]);return v;
 }
 if(input.method==='my_personal_shelf'||input.method==='my_removed_shelf'){
  const hidden=input.method==='my_removed_shelf'?1:0,query=String(a.p_query??'').trim().toLowerCase(),status=a.p_status??'all',sort=a.p_sort??'added';
  if(Array.from(query).length>120||!['all','want','reading','read'].includes(String(status))||!['added','readAt','title','author'].includes(String(sort))||a.p_page!==undefined&&(!Number.isInteger(a.p_page)||Number(a.p_page)<1))fail('INVALID_INPUT');
  const filters=['e.user_id=?','e.hidden=?',"instr(lower(json_extract(e.metadata,'$.title')||' '||json_extract(e.metadata,'$.author')||' '||COALESCE(json_extract(e.metadata,'$.isbn'),'')),?)>0"],params:unknown[]=[actor.userId,hidden,query];if(status!=='all'){filters.push('e.status=?');params.push(status);}
  if(!hidden&&a.p_missing!==undefined){
   if(a.p_missing==='intro')filters.push("trim(COALESCE(json_extract(e.metadata,'$.intro'),''))='' AND coalesce(e.epub_intro,'')=''");
   else if(a.p_missing==='tags')filters.push("NOT EXISTS(SELECT 1 FROM library_entry_details d WHERE d.entry_id=e.id AND d.owner_id=e.user_id AND json_array_length(d.tags_json)>0)");
   else fail('INVALID_INPUT');
  }
  const total=(await one<{n:number}>(db,`SELECT COUNT(*) n FROM shelf_entries e WHERE ${filters.join(' AND ')}`,params))!.n,pages=Math.max(1,Math.ceil(total/24)),page=Math.min(pages,Number(a.p_page)||1);
  const counts=(await one<{all:number;want:number;reading:number;read:number}>(db,"SELECT COUNT(*) AS 'all',COALESCE(SUM(status='want'),0) want,COALESCE(SUM(status='reading'),0) reading,COALESCE(SUM(status='read'),0) read FROM shelf_entries WHERE user_id=? AND hidden=?",[actor.userId,hidden]))!;
  const ordering:Record<string,string>={added:'e.added_at DESC,e.id DESC',readAt:'MAX(COALESCE(last_read,0),COALESCE(e.external_read_at,0)) DESC,e.id',title:"json_extract(e.metadata,'$.title'),e.id",author:"json_extract(e.metadata,'$.author'),e.id"};
  const priority=!hidden&&status==='all'?"CASE WHEN e.status='reading' THEN 0 ELSE 1 END,":'';
  const items=(await read<ShelfRow>(db,{sql:`${SHELF_SELECT} WHERE ${filters.join(' AND ')} ORDER BY ${priority}${ordering[String(sort)]} LIMIT 24 OFFSET ?`,params:[...params,(page-1)*24]})).map(shelfItem);
  return {items,total,page,pages,pageSize:24,counts} satisfies ShelfPage;
 }
 if(input.method==='add_shelf_entry'){
  const m=metadataInput(a.p_metadata),status=statusInput(a.p_status),id=crypto.randomUUID();await write(db,[statement("INSERT INTO shelf_entries(id,user_id,metadata,identity_key,status,source,added_at) VALUES(?,?,?,?,?,'manual',?)",id,actor.userId,JSON.stringify(m),shelfIdentity(m),status,now)],base);return shelfItem(await ownEntry(db,actor,id));
 }
 if(input.method==='prepare_private_epub'){
  const m=metadataInput(a.p_metadata),status=statusInput(a.p_status??'want'),key=shelfIdentity(m),old=await one<{id:string}>(db,'SELECT id FROM shelf_entries WHERE user_id=? AND identity_key=? AND hidden=0 ORDER BY added_at,id LIMIT 1',[actor.userId,key]),id=old?.id||crypto.randomUUID();
  if(!old)await write(db,[statement("INSERT INTO shelf_entries(id,user_id,metadata,identity_key,status,source,added_at) VALUES(?,?,?,?,?,'file',?)",id,actor.userId,JSON.stringify(m),key,status,now)],base);
  const book=await executeShelf(db,actor,{method:'register_private_shelf_book',args:{p_entry_id:id}},now);return {entryId:id,book};
 }
 if(input.method==='delete_shelf_entries')return deleteShelfEntries(db,actor,a.p_entry_ids,base,now);
 const e=await ownEntry(db,actor,a.p_entry_id);
 if(input.method==='get_personal_shelf_entry')return shelfItem(e);
 if(input.method==='hide_shelf_entry'||input.method==='restore_shelf_entry'){
  await write(db,[statement('UPDATE shelf_entries SET hidden=? WHERE id=? AND user_id=?',input.method==='hide_shelf_entry'?1:0,e.id,actor.userId)],base);return input.method==='hide_shelf_entry'?null:shelfItem({...e,hidden:0});
 }
 if(input.method==='update_shelf_entry'){
  const m=metadataInput(a.p_metadata),status=statusInput(a.p_status);checkLinkedMetadata(e,m);
  const clear=e.epub_intro&&!m.intro&&Object.hasOwn(a.p_metadata as object,'intro');
  await write(db,[...(clear?[statement("INSERT OR IGNORE INTO library_organizer_field_locks(owner_id,entry_id,field) VALUES(?,?,'intro')",actor.userId,e.id)]:[]),statement('UPDATE shelf_entries SET metadata=?,identity_key=?,status=? WHERE id=? AND user_id=?',JSON.stringify(m),shelfIdentity(m),status,e.id,actor.userId)],base);return shelfItem(await ownEntry(db,actor,e.id));
 }
 if(input.method==='register_private_shelf_book'){
  if(e.hidden)fail('FORBIDDEN',403);if(e.book_id)return ownedReaderBook(db,actor.userId,e.book_id);const m=metadataInput(JSON.parse(e.metadata)),key='private:'+actor.userId+':'+bookIdentity(m.title,m.author),old=await one<Book>(db,'SELECT id,title,author FROM books WHERE identity_key=?',[key]),book=old||{id:crypto.randomUUID(),title:m.title,author:m.author};
  await write(db,[...(!old?[statement('INSERT INTO books(id,title,author,identity_key,created_at) VALUES(?,?,?,?,?)',book.id,m.title,m.author,key,now),statement('INSERT INTO private_books(book_id,user_id) VALUES(?,?)',book.id,actor.userId)]:[]),statement('UPDATE shelf_entries SET book_id=? WHERE id=? AND user_id=?',book.id,e.id,actor.userId)],base);return {...book,private:true};
 }
 if(input.method==='register_shelf_book'){
  if(e.hidden)fail('FORBIDDEN',403);const m=metadataInput(JSON.parse(e.metadata));if(e.book_id)return ownedReaderBook(db,actor.userId,e.book_id);
  const key=bookIdentity(m.title,m.author),old=await one<Book>(db,'SELECT id,title,author FROM books WHERE identity_key=?',[key]),book=old||{id:crypto.randomUUID(),title:m.title,author:m.author};
  await write(db,[...(!old?[statement('INSERT INTO books(id,title,author,identity_key,created_at) VALUES(?,?,?,?,?)',book.id,m.title,m.author,key,now)]:[]),statement('UPDATE shelf_entries SET book_id=? WHERE id=? AND user_id=?',book.id,e.id,actor.userId)],base);return book;
 }fail('UNKNOWN_METHOD',404);
}
