import {statement} from './db';
import type {Statement} from './protocol';
import type {VisitRow} from './rooms';
import {splitShanghai} from './clock';
import {MIN_READING_SECONDS} from '../../lib/reading-policy';
// Every confirmed segment is at most 20 seconds and can straddle at most two days.
export function dailyPieces(where:string,includeUser=false){
 const boundary='(CAST((started_at+28800000)/86400000 AS INTEGER)+1)*86400000-28800000';
 const user=includeUser?'user_id,':'';
 return `SELECT ${user}date(started_at/1000,'unixepoch','+8 hours') day,(min(ended_at,${boundary})-started_at)/1000.0 seconds FROM reading_segments WHERE ${where} UNION ALL SELECT ${user}date(ended_at/1000,'unixepoch','+8 hours') day,(ended_at-(${boundary}))/1000.0 seconds FROM reading_segments WHERE ${where} AND ended_at>(${boundary})`;
}
export function rebuildDailyStatements(userId:string):Statement[]{
 const pieces=dailyPieces(`user_id=? AND visit_id IN (SELECT id FROM reading_visits WHERE seconds>=${MIN_READING_SECONDS})`);
 return [statement('DELETE FROM daily_totals WHERE user_id=?',userId),statement(`INSERT INTO daily_totals(user_id,day,seconds) WITH pieces AS (${pieces}) SELECT ?,day,SUM(seconds) FROM pieces GROUP BY day`,userId,userId,userId),statement('UPDATE profiles SET total_seconds=(SELECT COALESCE(SUM(seconds),0) FROM daily_totals WHERE user_id=?) WHERE id=?',userId,userId)];
}
export function refreshBookStatements(userId:string,bookId:string):Statement[]{
 return [statement('DELETE FROM book_totals WHERE user_id=? AND book_id=?',userId,bookId),statement(`INSERT INTO book_totals(user_id,book_id,seconds) SELECT user_id,book_id,SUM(seconds) FROM reading_segments WHERE user_id=? AND book_id=? AND visit_id IN (SELECT id FROM reading_visits WHERE seconds>=${MIN_READING_SECONDS}) GROUP BY user_id,book_id`,userId,bookId),statement('DELETE FROM ambers WHERE user_id=? AND book_id=? AND NOT EXISTS(SELECT 1 FROM book_totals WHERE user_id=? AND book_id=? AND seconds>=18000)',userId,bookId,userId,bookId)];
}
export function creditStatements(v:VisitRow,seq:number,start:number,end:number,now:number):Statement[]{
 if(end<=start)return [];
 const seconds=(end-start)/1000;
 const result=[statement('INSERT INTO reading_segments(id,visit_id,user_id,book_id,started_at,ended_at,seconds) VALUES(?,?,?,?,?,?,?)',`${v.id}:${v.epoch}:${seq}`,v.id,v.user_id,v.book_id,start,end,seconds)];
 if(v.seconds+seconds<MIN_READING_SECONDS)return result;
 const crossing=v.seconds<MIN_READING_SECONDS;
 if(crossing){const pieces=dailyPieces('visit_id=?');result.push(statement(`INSERT INTO daily_totals(user_id,day,seconds) WITH pieces AS (${pieces}) SELECT ?,day,SUM(seconds) FROM pieces WHERE true GROUP BY day ON CONFLICT(user_id,day) DO UPDATE SET seconds=seconds+excluded.seconds`,v.id,v.id,v.user_id));}
 else for(const piece of splitShanghai(start,end))result.push(statement('INSERT INTO daily_totals(user_id,day,seconds) VALUES(?,?,?) ON CONFLICT(user_id,day) DO UPDATE SET seconds=seconds+excluded.seconds',v.user_id,piece.day,piece.seconds));
 if(v.book_id){
  result.push(statement('INSERT INTO book_totals(user_id,book_id,seconds) VALUES(?,?,?) ON CONFLICT(user_id,book_id) DO UPDATE SET seconds=seconds+excluded.seconds',v.user_id,v.book_id,crossing?v.seconds+seconds:seconds));
  result.push(statement('INSERT OR IGNORE INTO ambers(user_id,book_id,created_at) SELECT user_id,book_id,? FROM book_totals WHERE user_id=? AND book_id=? AND seconds>=18000',now,v.user_id,v.book_id));
 }
 return result;
}
