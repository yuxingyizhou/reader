import {ownedReaderBook} from './private-books';
import type {Actor,ApiRequest} from './protocol';
import type {Book,ShelfBook} from '../../lib/types';
import {one,read,statement,version} from './db';
import {write} from './reading';
import {fail} from './errors';
import {iso} from './clock';
import {executeJournal} from './journal';
import {executeDiscussion} from './discussion';
import {rateStatement} from './rate-limits';
import {SHELF_SELECT,shelfItem,type ShelfRow} from './shelf-store';
export function bookIdentity(title:string,author:string){return JSON.stringify([title.toLocaleLowerCase().replace(/\s+/g,''),author.toLocaleLowerCase().replace(/\s+/g,'')]);}
export function bookText(title:unknown,author:unknown){if(typeof title!=='string'||typeof author!=='string'||!title.trim()||!author.trim()||Array.from(title.trim()).length>120||Array.from(author.trim()).length>100)fail('INVALID_BOOK');return {title:title.trim(),author:author.trim()};}
export async function executeBooks(db:D1Database,actor:Actor,input:ApiRequest,now:number):Promise<unknown>{
 const a=input.args;
 if(['discussion_list','publish_summary','edit_summary','delete_summary'].includes(input.method))return executeDiscussion(db,actor,input,now);
 if(['my_reading_history','save_reading_note','delete_reading_note','delete_reading_record','my_reading_one_lines','my_reading_history_page','my_reading_one_lines_page'].includes(input.method))return executeJournal(db,actor,input,now);
 const base=await version(db,'business');
 if(input.method==='get_book')return ownedReaderBook(db,actor.userId,a.p_book_id);
 if(input.method==='catalog_books'||input.method==='catalog_books_page'){
  const query=String(a.p_query??'').trim().toLowerCase();if(Array.from(query).length>120)fail('INVALID_INPUT');
  const select="SELECT b.id,b.title,b.author FROM books b LEFT JOIN (SELECT book_id,MAX(started_at) AS last_used FROM reading_visits WHERE user_id=? GROUP BY book_id) recent ON recent.book_id=b.id WHERE NOT EXISTS(SELECT 1 FROM private_books p WHERE p.book_id=b.id) AND instr(lower(b.title||' '||b.author),?)>0 ORDER BY recent.last_used DESC,b.title,b.author,b.id LIMIT ? OFFSET ?";
  if(input.method==='catalog_books'){
   const offset=Number(a.p_offset??0);if(!Number.isInteger(offset)||offset<0||offset>100000)fail('INVALID_INPUT');
   return read<Book>(db,{sql:select,params:[actor.userId,query,30,offset]});
  }
  const requested=Number(a.p_page??1);if(!Number.isInteger(requested)||requested<1||requested>100000)fail('INVALID_INPUT');
  const total=(await one<{n:number}>(db,"SELECT COUNT(*) n FROM books WHERE NOT EXISTS(SELECT 1 FROM private_books p WHERE p.book_id=books.id) AND instr(lower(title||' '||author),?)>0",[query]))!.n,pageSize=6,pages=Math.max(1,Math.ceil(total/pageSize)),page=Math.min(requested,pages);
  return {items:await read<Book>(db,{sql:select,params:[actor.userId,query,pageSize,(page-1)*pageSize]}),page,pages,total,pageSize};
 }
 if(input.method==='add_book'){
  const {title,author}=bookText(a.p_title,a.p_author),key=bookIdentity(title,author),existing=await one<Book>(db,'SELECT id,title,author FROM books WHERE identity_key=?',[key]);if(existing)return existing;
  const book={id:crypto.randomUUID(),title,author};await write(db,[await rateStatement(db,`book:${actor.userId}`,30,now),statement('INSERT INTO books(id,title,author,identity_key,created_at) VALUES(?,?,?,?,?)',book.id,title,author,key,now)],base);return book;
 }
 if(input.method==='my_book_shelf'){
  const rows=await read<{id:string;title:string;author:string;seconds:number;amber:number|null}>(db,{sql:'SELECT b.id,b.title,b.author,t.seconds,a.created_at AS amber FROM book_totals t JOIN books b ON b.id=t.book_id LEFT JOIN ambers a ON a.user_id=t.user_id AND a.book_id=t.book_id WHERE t.user_id=? ORDER BY t.seconds DESC,b.id',params:[actor.userId]});
  const result=new Map<string,ShelfBook>(rows.map(r=>[r.id,{book:{id:r.id,title:r.title,author:r.author},seconds:r.seconds,amberCreatedAt:r.amber===null?null:iso(r.amber)}]));
  const external=(await read<ShelfRow>(db,{sql:`${SHELF_SELECT} WHERE e.user_id=? AND EXISTS(SELECT 1 FROM weread_book_progress p WHERE p.entry_id=e.id AND p.user_id=e.user_id AND p.seconds>0)`,params:[actor.userId]})).map(shelfItem);
  for(const item of external){const key=item.bookId||item.id,old=result.get(key),dates=[old?.amberCreatedAt,item.amberCreatedAt].filter((t):t is string=>!!t);result.set(key,{book:old?.book||{id:key,title:item.title,author:item.author},seconds:Math.max(old?.seconds||0,item.amberSeconds||0),amberCreatedAt:dates.length?dates.sort()[0]:null,...(!item.bookId?{shelfEntryId:item.id}:{})});}
  return [...result.values()].sort((a,b)=>b.seconds-a.seconds||a.book.id.localeCompare(b.book.id));
 }fail('UNKNOWN_METHOD',404);
}
