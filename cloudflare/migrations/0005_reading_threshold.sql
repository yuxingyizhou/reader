-- Apply the 10-minute rule to confirmed segments, including existing totals.
DELETE FROM daily_totals;
INSERT INTO daily_totals(user_id,day,seconds)
WITH qualified AS (
 SELECT s.* FROM reading_segments s JOIN reading_visits v ON v.id=s.visit_id WHERE v.seconds>=600
), pieces AS (
 SELECT user_id,date(started_at/1000,'unixepoch','+8 hours') day,
 (min(ended_at,(CAST((started_at+28800000)/86400000 AS INTEGER)+1)*86400000-28800000)-started_at)/1000.0 seconds FROM qualified
 UNION ALL
 SELECT user_id,date(ended_at/1000,'unixepoch','+8 hours') day,
 (ended_at-((CAST((started_at+28800000)/86400000 AS INTEGER)+1)*86400000-28800000))/1000.0 seconds FROM qualified
 WHERE ended_at>((CAST((started_at+28800000)/86400000 AS INTEGER)+1)*86400000-28800000)
)
SELECT user_id,day,SUM(seconds) FROM pieces GROUP BY user_id,day;
DELETE FROM book_totals;
INSERT INTO book_totals(user_id,book_id,seconds)
SELECT s.user_id,s.book_id,SUM(s.seconds) FROM reading_segments s JOIN reading_visits v ON v.id=s.visit_id
WHERE v.seconds>=600 AND s.book_id IS NOT NULL GROUP BY s.user_id,s.book_id;
DELETE FROM ambers WHERE NOT EXISTS(SELECT 1 FROM book_totals t WHERE t.user_id=ambers.user_id AND t.book_id=ambers.book_id AND t.seconds>=18000);
UPDATE profiles SET total_seconds=COALESCE((SELECT SUM(seconds) FROM daily_totals WHERE user_id=profiles.id),0);
-- Receipts retain retry hashes and shelf metadata, without obsolete reading snapshots.
UPDATE shelf_import_receipts SET response=json_set(response,'$.items',json((
 SELECT COALESCE(json_group_array(json(json_set(item.value,
 '$.seconds',COALESCE((SELECT seconds FROM book_totals WHERE user_id=shelf_import_receipts.user_id AND book_id=json_extract(item.value,'$.bookId')),0),
 '$.amberCreatedAt',(SELECT strftime('%Y-%m-%dT%H:%M:%fZ',created_at/1000.0,'unixepoch') FROM ambers WHERE user_id=shelf_import_receipts.user_id AND book_id=json_extract(item.value,'$.bookId')),
 '$.lastReadAt',strftime('%Y-%m-%dT%H:%M:%fZ',NULLIF(MAX(
 COALESCE((SELECT MAX(started_at) FROM reading_visits WHERE user_id=shelf_import_receipts.user_id AND book_id=json_extract(item.value,'$.bookId') AND seconds>=600),0),
 COALESCE((SELECT external_read_at FROM shelf_entries WHERE user_id=shelf_import_receipts.user_id AND id=json_extract(item.value,'$.id')),0)),0)/1000.0,'unixepoch')
 ))),'[]') FROM json_each(response,'$.items') item
)));
INSERT OR IGNORE INTO schema_version VALUES(5,unixepoch()*1000);
