import {statement} from './db';
import type {Statement} from './protocol';
import type {VisitRow} from './rooms';
import {splitShanghai} from './clock';
export function creditStatements(v:VisitRow,seq:number,start:number,end:number,now:number):Statement[]{
 if(end<=start)return [];
 const seconds=(end-start)/1000;
 const result=[statement('INSERT INTO reading_segments(id,visit_id,user_id,book_id,started_at,ended_at,seconds) VALUES(?,?,?,?,?,?,?)',`${v.id}:${v.epoch}:${seq}`,v.id,v.user_id,v.book_id,start,end,seconds)];
 for(const piece of splitShanghai(start,end))result.push(statement('INSERT INTO daily_totals(user_id,day,seconds) VALUES(?,?,?) ON CONFLICT(user_id,day) DO UPDATE SET seconds=seconds+excluded.seconds',v.user_id,piece.day,piece.seconds));
 if(v.book_id){
  result.push(statement('INSERT INTO book_totals(user_id,book_id,seconds) VALUES(?,?,?) ON CONFLICT(user_id,book_id) DO UPDATE SET seconds=seconds+excluded.seconds',v.user_id,v.book_id,seconds));
  result.push(statement('INSERT OR IGNORE INTO ambers(user_id,book_id,created_at) SELECT user_id,book_id,? FROM book_totals WHERE user_id=? AND book_id=? AND seconds>=18000',now,v.user_id,v.book_id));
 }
 return result;
}
