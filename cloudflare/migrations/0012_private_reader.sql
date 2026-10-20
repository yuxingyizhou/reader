CREATE TABLE IF NOT EXISTS private_books (
 book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS private_books_owner ON private_books(user_id);
INSERT OR IGNORE INTO shelf_entries(id,user_id,book_id,metadata,identity_key,status,source,added_at)
SELECT 'epub:'||u.owner_id||':'||u.book_id,u.owner_id,u.book_id,
 json_object('title',b.title,'author',b.author,'isbn',NULL,'coverUrl',NULL,'intro',NULL,'sourceUrl',NULL),
 json_array(lower(replace(b.title,' ','')),lower(replace(b.author,' ','')),NULL),'want','file',MIN(u.created_at)
FROM reader_uploads u JOIN books b ON b.id=u.book_id
WHERE u.status='ready' AND NOT EXISTS(SELECT 1 FROM shelf_entries e WHERE e.user_id=u.owner_id AND e.book_id=u.book_id)
GROUP BY u.owner_id,u.book_id;
