import {MIN_READING_SECONDS} from '../src/lib/reading-policy.ts'
import {splitShanghai} from '../src/server/cloudflare/clock.ts'
import {updateReceipts} from './receipts.mjs'

// Run in the same transaction as the migration marker. Only add segments that
// were excluded by the former policy, preserving existing imported balances.
export async function creditPriorVisits(c){
 const [marker]=await c.query('INSERT IGNORE INTO server_migrations VALUES(4)')
 if(!marker.affectedRows)return
 const [users]=await c.query('SELECT DISTINCT user_id FROM reading_visits WHERE seconds>=? AND seconds<600',[MIN_READING_SECONDS])
 for(const {user_id:user} of users){
  const [segments]=await c.query(`SELECT s.book_id,s.started_at,s.ended_at,s.seconds
   FROM reading_segments s JOIN reading_visits v ON v.id=s.visit_id AND v.user_id=s.user_id
   WHERE v.user_id=? AND v.seconds>=? AND v.seconds<600`,[user,MIN_READING_SECONDS])
  const days=new Map(),books=new Map()
  for(const segment of segments){
   for(const {day,seconds} of splitShanghai(segment.started_at,segment.ended_at))
    days.set(day,(days.get(day)||0)+seconds)
   if(segment.book_id)books.set(segment.book_id,(books.get(segment.book_id)||0)+segment.seconds)
  }
  for(const [day,seconds] of days)
   await c.query('INSERT INTO daily_totals(user_id,day,seconds) VALUES(?,?,?) ON DUPLICATE KEY UPDATE seconds=seconds+?',[user,day,seconds,seconds])
  for(const [book,seconds] of books){
   await c.query('INSERT INTO book_totals(user_id,book_id,seconds) VALUES(?,?,?) ON DUPLICATE KEY UPDATE seconds=seconds+?',[user,book,seconds,seconds])
   await c.query('INSERT IGNORE INTO ambers(user_id,book_id,created_at) SELECT user_id,book_id,? FROM book_totals WHERE user_id=? AND book_id=? AND seconds>=18000',[Date.now(),user,book])
  }
  await c.query('UPDATE profiles SET total_seconds=(SELECT COALESCE(SUM(seconds),0) FROM daily_totals WHERE user_id=?) WHERE id=?',[user,user])
  if(books.size)await updateReceipts(c,user,new Set(books.keys()))
 }
}
