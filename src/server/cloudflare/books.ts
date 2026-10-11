import type {Actor,ApiRequest} from './protocol';
import type {Book,ShelfBook} from '../../lib/types';
import {one,read,statement,version} from './db';
import {write} from './reading';
import {fail} from './errors';
import {iso} from './clock';
import {executeJournal} from './journal';
import {executeDiscussion} from './discussion';
import {rateStatement} from './rate-limits';
export function bookIdentity(title:string,author:string){return JSON.stringify([title.toLocaleLowerCase().replace(/\s+/g,''),author.toLocaleLowerCase().replace(/\s+/g,'')]);}
export function bookText(title:unknown,author:unknown){if(typeof title!=='string'||typeof author!=='string'||!title.trim()||!author.trim()||Array.from(title.trim()).length>120||Array.from(author.trim()).length>100)fail('INVALID_BOOK');return {title:title.trim(),author:author.trim()};}
export async function executeBooks(db:D1Database,actor:Actor,input:ApiRequest,now:number):Promise<unknown>{
 const a=input.args;
 if(['discussion_list','publish_summary','edit_summary','delete_summary'].includes(input.method))return executeDiscussion(db,actor,input,now);
 if(['my_reading_history','save_reading_note','delete_reading_note','delete_reading_record','my_reading_one_lines','my_reading_history_page','my_reading_one_lines_page'].includes(input.method))return executeJournal(db,actor,input,now);
 const base=await version(db,'business');
 if(input.method==='get_book')return one<Book>(db,'SELECT id,title,author FROM books WHERE id=?',[a.p_book_id]);
 if(input.method==='catalog_books'){
  const query=String(a.p_query??'').trim().toLowerCase(),offset=Number(a.p_offset)||0;if(Array.from(query).length>120||!Number.isInteger(offset)||offset<0||offset>100000)fail('INVALID_INPUT');
  return read<Book>(db,{sql:"SELECT id,title,author FROM books WHERE instr(lower(title||' '||author),?)>0 ORDER BY title,author,id LIMIT 30 OFFSET ?",params:[query,offset]});
 }
 if(input.method==='add_book'){
  const {title,author}=bookText(a.p_title,a.p_author),key=bookIdentity(title,author),existing=await one<Book>(db,'SELECT id,title,author FROM books WHERE identity_key=?',[key]);if(existing)return existing;
  const book={id:crypto.randomUUID(),title,author};await write(db,[await rateStatement(db,`book:${actor.userId}`,30,now),statement('INSERT INTO books(id,title,author,identity_key,created_at) VALUES(?,?,?,?,?)',book.id,title,author,key,now)],base);return book;
 }
 if(input.method==='my_book_shelf'){
  const rows=await read<{id:string;title:string;author:string;seconds:number;amber:number|null}>(db,{sql:'SELECT b.id,b.title,b.author,t.seconds,a.created_at AS amber FROM book_totals t JOIN books b ON b.id=t.book_id LEFT JOIN ambers a ON a.user_id=t.user_id AND a.book_id=t.book_id WHERE t.user_id=? ORDER BY t.seconds DESC,b.id',params:[actor.userId]});
  return rows.map(r=>({book:{id:r.id,title:r.title,author:r.author},seconds:r.seconds,amberCreatedAt:r.amber===null?null:iso(r.amber)} satisfies ShelfBook));
 }fail('UNKNOWN_METHOD',404);
}
