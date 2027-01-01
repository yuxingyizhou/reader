import {removeNoteDocuments} from '../library/note-documents';
import type {Actor,Statement} from '../protocol';
import {one,read,statement,version} from '../db';
import {fail} from '../errors';
import {write} from '../reading/reading';
import {dailyPieces} from '../reading/ledger';
import {readerCleanupStatements} from '../reader/reader-file-state';
import {readerStateCleanupStatements} from '../reader/reader-state-store';
import {bookIdentity} from '../catalog/books';
import {MIN_READING_SECONDS} from '../../../lib/reading-policy';

const audit=(actor:Actor,target:string,action:string,now:number)=>statement('INSERT INTO admin_audit(id,actor_id,target_id,action,created_at) VALUES(?,?,?,?,?)',crypto.randomUUID(),actor.userId,target,action,now);
const confirm=(value:unknown,expected:string)=>{if(typeof value!=='string'||value!==expected)fail('CONFIRMATION_MISMATCH');};

// Called only inside the coordinator queue. Both checks and deletion share the
// business version guard, so a reader cannot join between them and the commit.
export async function deletePublicBook(db:D1Database,actor:Actor,id:string,confirmation:unknown,now:number){
 const base=await version(db,'business'),book=await one<{title:string;author:string;identity_key:string}>(db,'SELECT title,author,identity_key FROM books WHERE id=?',[id]);if(!book)fail('NOT_FOUND',404);
 confirm(confirmation,book.title);
 if(await one(db,'SELECT id FROM reading_visits WHERE book_id=? AND ended_at IS NULL AND lease_until>?',[id,now]))fail('ACTIVE_READING',409);
 const privateBook=await one(db,'SELECT book_id FROM private_books WHERE book_id=?',[id]);
 const [title,author]=JSON.parse(bookIdentity(book.title,book.author)) as string[];
 const entries=privateBook?await read<{id:string}>(db,{sql:'SELECT id FROM shelf_entries WHERE book_id=?',params:[id]}):await read<{id:string}>(db,{sql:"SELECT id FROM shelf_entries WHERE book_id=? OR (book_id IS NULL AND json_extract(identity_key,'$[0]')=? AND json_extract(identity_key,'$[1]')=?)",params:[id,title,author]});
 const ids=JSON.stringify(entries.map(e=>e.id));
 const users=JSON.stringify((await read<{user_id:string}>(db,{sql:'SELECT user_id FROM reading_visits WHERE book_id=? UNION SELECT user_id FROM reading_segments WHERE book_id=? UNION SELECT user_id FROM book_totals WHERE book_id=?',params:[id,id,id]})).map(r=>r.user_id));
 const visits='SELECT id FROM reading_visits WHERE book_id=?';
 const pieces=dailyPieces(`user_id IN (SELECT value FROM json_each(?)) AND visit_id IN (SELECT id FROM reading_visits WHERE seconds>=${MIN_READING_SECONDS})`,true);
 const commands:Statement[]=[
  ...readerCleanupStatements('book_id=?',[id],now),
  ...readerStateCleanupStatements('book',id),
  statement('DELETE FROM weread_book_progress WHERE entry_id IN (SELECT value FROM json_each(?))',ids),
  statement('DELETE FROM shelf_sources WHERE entry_id IN (SELECT value FROM json_each(?))',ids),
  ...removeNoteDocuments(db,ids),
  statement('DELETE FROM shelf_entries WHERE id IN (SELECT value FROM json_each(?))',ids),
  // Keep retry hashes while removing deleted items from cached import results.
  statement("UPDATE shelf_import_receipts SET response=json_set(response,'$.items',json((SELECT COALESCE(json_group_array(json(item.value)),'[]') FROM json_each(response,'$.items') item WHERE COALESCE(json_extract(item.value,'$.bookId'),'')<>? AND COALESCE(json_extract(item.value,'$.id'),'') NOT IN (SELECT value FROM json_each(?))))) WHERE EXISTS(SELECT 1 FROM json_each(response,'$.items') item WHERE json_extract(item.value,'$.bookId')=? OR json_extract(item.value,'$.id') IN (SELECT value FROM json_each(?)))",id,ids,id,ids),
  statement(`DELETE FROM reading_notes WHERE visit_id IN (${visits})`,id),
  statement(`DELETE FROM reading_command_receipts WHERE visit_id IN (${visits})`,id),
  statement('DELETE FROM reading_segments WHERE book_id=?',id),
  statement('DELETE FROM reading_visits WHERE book_id=?',id),
  statement('DELETE FROM book_totals WHERE book_id=?',id),
  statement('DELETE FROM ambers WHERE book_id=?',id),
  statement('DELETE FROM discussion_receipts WHERE post_id IN (SELECT id FROM discussion_posts WHERE book_id=?)',id),
  statement('DELETE FROM discussion_posts WHERE book_id=?',id),
  statement('DELETE FROM anonymous_identities WHERE book_id=?',id),
  statement('DELETE FROM books WHERE id=?',id),
  statement('DELETE FROM daily_totals WHERE user_id IN (SELECT value FROM json_each(?))',users),
  statement(`INSERT INTO daily_totals(user_id,day,seconds) WITH pieces AS (${pieces}) SELECT user_id,day,SUM(seconds) FROM pieces GROUP BY user_id,day`,users,users),
  statement('UPDATE profiles SET total_seconds=(SELECT COALESCE(SUM(seconds),0) FROM daily_totals WHERE user_id=profiles.id) WHERE id IN (SELECT value FROM json_each(?))',users),
  audit(actor,id,'delete_book',now),
 ];
 await write(db,commands,base);return {ok:true};
}

export async function deleteUserAccount(db:D1Database,actor:Actor,id:string,confirmation:unknown,now:number){
 const base=await version(db,'business');
 if(id===actor.userId)fail('CANNOT_CHANGE_SELF',409);
 const target=await one<{email:string;role:string}>(db,'SELECT email,role FROM user WHERE id=?',[id]);if(!target)fail('NOT_FOUND',404);if(target.role==='admin')fail('FORBIDDEN',403);
 confirm(confirmation,target.email);
 if(await one(db,'SELECT id FROM reading_visits WHERE (user_id=? OR room_id IN (SELECT id FROM rooms WHERE owner_id=?)) AND ended_at IS NULL AND lease_until>?',[id,id,now]))fail('ACTIVE_READING',409);
 if(await one(db,'SELECT user_id FROM account_change_locks WHERE user_id=? AND expires_at>?',[id,now]))fail('AUTH_CHANGE_IN_PROGRESS',409,true);
 const sessions=(await read<{id:string}>(db,{sql:'SELECT id FROM session WHERE userId=?',params:[id]})).map(s=>s.id);
 const rooms=(await read<{id:string}>(db,{sql:'SELECT id FROM rooms WHERE owner_id=? UNION SELECT room_id id FROM reading_visits WHERE user_id=? AND ended_at IS NULL',params:[id,id]})).map(r=>r.id);
 const visits='SELECT id FROM reading_visits WHERE user_id=?';
 const commands:Statement[]=[
  ...readerCleanupStatements('owner_id=?',[id],now),
  ...readerStateCleanupStatements('user',id),
  statement(`DELETE FROM reading_command_receipts WHERE visit_id IN (${visits})`,id),
  // Other readers retry their original acknowledgements. Remove snapshots of
  // this reader while preserving those receipts and their sequence guarantees.
  statement("UPDATE reading_command_receipts SET ack=json_set(ack,'$.seats',json((SELECT COALESCE(json_group_array(json(seat.value)),'[]') FROM json_each(ack,'$.seats') seat WHERE json_extract(seat.value,'$.userId') IS NOT ?)),'$.room.occupied',(SELECT COUNT(*) FROM json_each(ack,'$.seats') seat WHERE json_extract(seat.value,'$.userId') IS NOT ?),'$.room.ownerId',CASE WHEN json_extract(ack,'$.room.ownerId')=? THEN NULL ELSE json_extract(ack,'$.room.ownerId') END,'$.room.name',CASE WHEN json_extract(ack,'$.room.ownerId')=? THEN '共读书房' ELSE json_extract(ack,'$.room.name') END) WHERE json_extract(ack,'$.room.ownerId')=? OR EXISTS(SELECT 1 FROM json_each(ack,'$.seats') seat WHERE json_extract(seat.value,'$.userId')=?)",id,id,id,id,id,id),
  statement(`DELETE FROM reading_notes WHERE user_id=? OR visit_id IN (${visits})`,id,id),
  statement('DELETE FROM reading_segments WHERE user_id=?',id),
  statement('DELETE FROM reading_visits WHERE user_id=?',id),
  statement('DELETE FROM book_totals WHERE user_id=?',id),
  statement('DELETE FROM daily_totals WHERE user_id=?',id),
  statement('DELETE FROM ambers WHERE user_id=?',id),
  statement('DELETE FROM discussion_receipts WHERE user_id=? OR post_id IN (SELECT id FROM discussion_posts WHERE user_id=?)',id,id),
  statement('DELETE FROM discussion_posts WHERE user_id=?',id),
  statement('DELETE FROM anonymous_identities WHERE user_id=?',id),
  statement('DELETE FROM weread_book_progress WHERE user_id=?',id),
  statement('DELETE FROM shelf_sources WHERE user_id=?',id),
  statement('DELETE FROM shelf_entries WHERE user_id=?',id),
  statement('DELETE FROM books WHERE id IN (SELECT book_id FROM private_books WHERE user_id=?)',id),
  statement('DELETE FROM shelf_import_receipts WHERE user_id=?',id),
  statement('DELETE FROM room_permissions WHERE user_id=? OR room_id IN (SELECT id FROM rooms WHERE owner_id=? AND NOT EXISTS(SELECT 1 FROM reading_visits WHERE room_id=rooms.id))',id,id),
  statement('DELETE FROM rooms WHERE owner_id=? AND NOT EXISTS(SELECT 1 FROM reading_visits WHERE room_id=rooms.id)',id),
  // Retain rooms referenced by other readers historical records, without the
  // former owner name or invite. Never delete another reader journal.
  statement("UPDATE rooms SET owner_id=NULL,name='共读书房',invite_hash=NULL,permission_version=permission_version+1 WHERE owner_id=?",id),
  statement('DELETE FROM account_change_locks WHERE user_id=?',id),
  statement('DELETE FROM rate_limits WHERE id IN (?,?,?,?,?)',`book:${id}`,`post:${id}`,`page:${id}`,`weread:${id}`,`weread-sync:${id}`),
  statement('DELETE FROM profiles WHERE id=?',id),
  statement('DELETE FROM music_challenges WHERE user_id=?',id),
  statement('DELETE FROM music_connections WHERE user_id=?',id),
  statement('DELETE FROM music_generations WHERE user_id=?',id),
  statement('DELETE FROM session WHERE userId=?',id),
  statement('DELETE FROM account WHERE userId=?',id),
  statement('DELETE FROM verification WHERE identifier=? OR identifier=?',id,target.email),
  statement('DELETE FROM user WHERE id=?',id),
  audit(actor,id,'delete_user',now),
 ];
 await write(db,commands,base);return {sessions,rooms};
}
