CREATE TABLE IF NOT EXISTS books(id TEXT PRIMARY KEY,title TEXT NOT NULL,author TEXT NOT NULL,identity_key TEXT NOT NULL UNIQUE,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reading_notes(visit_id TEXT PRIMARY KEY REFERENCES reading_visits(id),user_id TEXT NOT NULL,body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 50),updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS anonymous_identities(user_id TEXT NOT NULL,book_id TEXT NOT NULL REFERENCES books(id),anonymous_id TEXT NOT NULL UNIQUE,alias TEXT NOT NULL UNIQUE,PRIMARY KEY(user_id,book_id));
CREATE TABLE IF NOT EXISTS discussion_posts(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,book_id TEXT NOT NULL REFERENCES books(id),slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 4),kind TEXT NOT NULL CHECK(kind IN ('summary','reflection')),body TEXT NOT NULL,excerpt TEXT NOT NULL,withdrawn INTEGER NOT NULL DEFAULT 0,deleted INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,CHECK((slot<=3 AND kind='summary') OR(slot=4 AND kind='reflection')));
CREATE UNIQUE INDEX IF NOT EXISTS active_discussion_slot ON discussion_posts(user_id,book_id,slot) WHERE withdrawn=0 AND deleted=0;
CREATE INDEX IF NOT EXISTS discussion_book_created ON discussion_posts(book_id,created_at DESC,id);
CREATE TABLE IF NOT EXISTS discussion_receipts(user_id TEXT NOT NULL,request_id TEXT NOT NULL,payload_hash TEXT NOT NULL,post_id TEXT NOT NULL,PRIMARY KEY(user_id,request_id));
INSERT OR IGNORE INTO schema_version VALUES(3,unixepoch()*1000);
