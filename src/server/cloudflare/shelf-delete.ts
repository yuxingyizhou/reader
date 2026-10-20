import {readerCleanupStatements} from './reader-file-state';
import type {Actor} from './protocol';
import {bookIdentity} from './books';
import {rebuildDailyStatements} from './ledger';
import {MIN_READING_SECONDS} from '../../lib/reading-policy';
import {one,read,statement} from './db';
import {write} from './reading';
import {fail} from './errors';

export function refreshImportReceipts(userId:string,ids:string,books:string){
 // Keep opaque retry hashes, but refresh every cached reading field for affected books.
 const book="json_extract(item.value,'$.bookId')",entry="json_extract(item.value,'$.id')";
 const last=`MAX(COALESCE((SELECT MAX(started_at) FROM reading_visits WHERE user_id=? AND book_id=${book} AND seconds>=${MIN_READING_SECONDS}),0),COALESCE((SELECT external_read_at FROM shelf_entries WHERE user_id=? AND id=${entry}),0))`;
 return statement(`UPDATE shelf_import_receipts SET response=json_set(response,'$.items',json((SELECT COALESCE(json_group_array(json(CASE WHEN ${book} IN (SELECT value FROM json_each(?)) THEN json_set(item.value,'$.seconds',COALESCE((SELECT seconds FROM book_totals WHERE user_id=? AND book_id=${book}),0),'$.amberCreatedAt',(SELECT strftime('%Y-%m-%dT%H:%M:%fZ',created_at/1000.0,'unixepoch') FROM ambers WHERE user_id=? AND book_id=${book}),'$.lastReadAt',strftime('%Y-%m-%dT%H:%M:%fZ',NULLIF(${last},0)/1000.0,'unixepoch')) ELSE item.value END)),'[]') FROM json_each(response,'$.items') item WHERE ${entry} NOT IN (SELECT value FROM json_each(?))))) WHERE user_id=?`,books,userId,userId,userId,userId,ids,userId);
}

export async function deleteShelfEntries(db:D1Database,actor:Actor,value:unknown,base:number,now:number){
 if(!Array.isArray(value)||!value.length||value.length>24||value.some(id=>typeof id!=='string'||!id||id.length>200)||new Set(value).size!==value.length)fail('INVALID_INPUT');
 const ids=JSON.stringify(value),entries=await read<{id:string;book_id:string|null;metadata:string}>(db,{sql:'SELECT id,book_id,metadata FROM shelf_entries WHERE user_id=? AND id IN (SELECT value FROM json_each(?))',params:[actor.userId,ids]});
 if(entries.length!==value.length){
  // A lost deletion acknowledgement may be retried after every target is gone.
  const remaining=await one<{n:number}>(db,'SELECT COUNT(*) n FROM shelf_entries WHERE id IN (SELECT value FROM json_each(?))',[ids]);
  if(!remaining?.n)return {deleted:value.length};
  fail('FORBIDDEN',403);
 }
 const keys=entries.map(e=>{const m=JSON.parse(e.metadata);return bookIdentity(m.title,m.author);});
 const resolved=await read<{id:string}>(db,{sql:'SELECT id FROM books WHERE identity_key IN (SELECT value FROM json_each(?))',params:[JSON.stringify(keys)]});
 const books=JSON.stringify([...new Set([...entries.map(e=>e.book_id).filter(Boolean),...resolved.map(b=>b.id)])]);
 if(await one(db,'SELECT id FROM reading_visits WHERE user_id=? AND book_id IN (SELECT value FROM json_each(?)) AND ended_at IS NULL AND lease_until>?',[actor.userId,books,now]))fail('ACTIVE_READING',409);
 const visits='SELECT id FROM reading_visits WHERE user_id=? AND book_id IN (SELECT value FROM json_each(?))';
 const commands=[
  ...readerCleanupStatements('owner_id=? AND book_id IN (SELECT value FROM json_each(?))',[actor.userId,books],now),
  ...['reader_sync_receipts','reader_annotations','reader_bookmarks','reader_progress'].map(table=>statement(`DELETE FROM ${table} WHERE user_id=? AND book_id IN (SELECT value FROM json_each(?))`,actor.userId,books)),
  statement('DELETE FROM shelf_sources WHERE user_id=? AND entry_id IN (SELECT value FROM json_each(?))',actor.userId,ids),
  statement(`DELETE FROM reading_notes WHERE user_id=? AND visit_id IN (${visits})`,actor.userId,actor.userId,books),
  statement(`DELETE FROM reading_command_receipts WHERE visit_id IN (${visits})`,actor.userId,books),
  statement('DELETE FROM reading_segments WHERE user_id=? AND book_id IN (SELECT value FROM json_each(?))',actor.userId,books),
  statement('DELETE FROM reading_visits WHERE user_id=? AND book_id IN (SELECT value FROM json_each(?))',actor.userId,books),
  statement('DELETE FROM book_totals WHERE user_id=? AND book_id IN (SELECT value FROM json_each(?))',actor.userId,books),
  statement('DELETE FROM ambers WHERE user_id=? AND book_id IN (SELECT value FROM json_each(?))',actor.userId,books),
  // Existing discussion receipts act as content-free tombstones: a replay returns POST_DELETED.
  statement('DELETE FROM discussion_posts WHERE user_id=? AND book_id IN (SELECT value FROM json_each(?))',actor.userId,books),
  statement('DELETE FROM anonymous_identities WHERE user_id=? AND book_id IN (SELECT value FROM json_each(?))',actor.userId,books),
  statement('DELETE FROM shelf_entries WHERE user_id=? AND id IN (SELECT value FROM json_each(?))',actor.userId,ids),
  statement('DELETE FROM books WHERE id IN (SELECT book_id FROM private_books WHERE user_id=?) AND id IN (SELECT value FROM json_each(?)) AND NOT EXISTS(SELECT 1 FROM shelf_entries e WHERE e.book_id=books.id)',actor.userId,books),
 ];
 if(books!=='[]'){
  commands.push(...rebuildDailyStatements(actor.userId));
 }
 commands.push(refreshImportReceipts(actor.userId,ids,books));
 await write(db,commands,base);
 return {deleted:value.length};
}
