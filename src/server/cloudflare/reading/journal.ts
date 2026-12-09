import type {Actor,ApiRequest} from '../protocol';
import type {JournalEntry,JournalPage} from '../../../lib/types';
import {one,read,statement,version} from '../db';
import {write} from './reading';
import {iso} from '../clock';
import {fail} from '../errors';
import {MIN_READING_SECONDS} from '../../../lib/reading-policy';
import {rebuildDailyStatements,refreshBookStatements} from './ledger';
import {refreshImportReceipts} from '../shelf/shelf-delete';
type JournalRow={id:string;book_id:string|null;title:string|null;author:string|null;started_at:number;ended_at:number;seconds:number;body:string|null};
const entry=(r:JournalRow):JournalEntry=>({id:r.id,book:r.book_id&&r.title?{id:r.book_id,title:r.title,author:r.author||''}:null,startedAt:iso(r.started_at),endedAt:iso(r.ended_at),seconds:r.seconds,note:r.body});
export async function executeJournal(db:D1Database,actor:Actor,input:ApiRequest,now:number){
 const a=input.args,base=await version(db,'business');
 if(input.method==='delete_reading_record'){
  if(typeof a.p_visit_id!=='string'||!a.p_visit_id||a.p_visit_id.length>200)fail('INVALID_INPUT');
  const visit=await one<{user_id:string;ended_at:number|null;book_id:string|null}>(db,'SELECT user_id,ended_at,book_id FROM reading_visits WHERE id=?',[a.p_visit_id]);
  if(!visit)return null;if(visit.user_id!==actor.userId)fail('FORBIDDEN',403);if(visit.ended_at===null)fail('ACTIVE_READING',409);
  await write(db,[statement('DELETE FROM reading_notes WHERE visit_id=? AND user_id=?',a.p_visit_id,actor.userId),statement('DELETE FROM reading_command_receipts WHERE visit_id=?',a.p_visit_id),statement('DELETE FROM reading_segments WHERE visit_id=? AND user_id=?',a.p_visit_id,actor.userId),statement('DELETE FROM reading_visits WHERE id=? AND user_id=?',a.p_visit_id,actor.userId),...rebuildDailyStatements(actor.userId),...(visit.book_id?[...refreshBookStatements(actor.userId,visit.book_id),refreshImportReceipts(actor.userId,'[]',JSON.stringify([visit.book_id]))]:[])],base);return null;
 }
 if(input.method==='save_reading_note'||input.method==='delete_reading_note'){
  const visit=await one<{user_id:string;ended_at:number|null;seconds:number}>(db,'SELECT user_id,ended_at,seconds FROM reading_visits WHERE id=?',[a.p_visit_id]);if(!visit||visit.user_id!==actor.userId)fail('FORBIDDEN',403);if(visit.ended_at===null)fail('ACTIVE_READING',409);
  if(input.method==='delete_reading_note'){await write(db,[statement('DELETE FROM reading_notes WHERE visit_id=? AND user_id=?',a.p_visit_id,actor.userId)],base);return null;}
  if(visit.seconds<MIN_READING_SECONDS)fail('READING_TOO_SHORT');
  if(typeof a.p_body!=='string'||!a.p_body.trim())fail('NOTE_REQUIRED');const body=a.p_body.trim();if(Array.from(body).length>50)fail('NOTE_TOO_LONG');
  await write(db,[statement('INSERT INTO reading_notes(visit_id,user_id,body,updated_at) VALUES(?,?,?,?) ON CONFLICT(visit_id) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at',a.p_visit_id,actor.userId,body,now)],base);return null;
 }
 const lines=input.method.includes('one_lines'),paginated=input.method.endsWith('_page');
 const filters=['v.user_id=?','v.ended_at IS NOT NULL',`v.seconds>=${MIN_READING_SECONDS}`],params:unknown[]=[actor.userId];if(lines)filters.push('n.body IS NOT NULL');
 if(a.p_book_id!==null&&a.p_book_id!==undefined){filters.push('v.book_id=?');params.push(a.p_book_id);}
 const from=`FROM reading_visits v LEFT JOIN books b ON b.id=v.book_id LEFT JOIN reading_notes n ON n.visit_id=v.id AND n.user_id=v.user_id WHERE ${filters.join(' AND ')}`;
 const total=(await one<{n:number}>(db,`SELECT COUNT(*) n ${from}`,params))!.n,pages=Math.max(1,Math.ceil(total/5));
 if(a.p_page!==undefined&&(!Number.isInteger(a.p_page)||Number(a.p_page)<1)||a.p_offset!==undefined&&(!Number.isInteger(a.p_offset)||Number(a.p_offset)<0||Number(a.p_offset)>100000))fail('INVALID_INPUT');
 const page=Math.min(pages,Number(a.p_page)||1),offset=paginated?(page-1)*5:Number(a.p_offset)||0;
 const items=(await read<JournalRow>(db,{sql:`SELECT v.id,v.book_id,b.title,b.author,v.started_at,v.ended_at,v.seconds,n.body ${from} ORDER BY v.started_at DESC,v.id DESC LIMIT 5 OFFSET ?`,params:[...params,offset]})).map(entry);
 return paginated?{items,total,page,pages,pageSize:5} satisfies JournalPage:items;
}
