CREATE TABLE IF NOT EXISTS reader_progress (
 user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
 hash TEXT NOT NULL,
 value_json TEXT,
 revision INTEGER NOT NULL DEFAULT 0,
 state_version INTEGER NOT NULL DEFAULT 0,
 updated_at INTEGER NOT NULL DEFAULT 0,
 device_id TEXT,
 PRIMARY KEY(user_id,book_id,hash)
);
CREATE INDEX IF NOT EXISTS reader_progress_recent ON reader_progress(user_id,updated_at DESC,book_id,hash);
CREATE TABLE IF NOT EXISTS reader_annotations (
 user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
 hash TEXT NOT NULL,
 id TEXT NOT NULL,
 value_json TEXT,
 revision INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 deleted INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(user_id,book_id,hash,id)
);
CREATE TABLE IF NOT EXISTS reader_bookmarks (
 user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
 hash TEXT NOT NULL,
 id TEXT NOT NULL,
 value_json TEXT,
 revision INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 deleted INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(user_id,book_id,hash,id)
);
CREATE TABLE IF NOT EXISTS reader_sync_receipts (
 user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
 hash TEXT NOT NULL,
 op_id TEXT NOT NULL,
 payload_hash TEXT NOT NULL,
 result_json TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 PRIMARY KEY(user_id,book_id,hash,op_id)
);
CREATE INDEX IF NOT EXISTS reader_annotations_book ON reader_annotations(book_id);
CREATE INDEX IF NOT EXISTS reader_bookmarks_book ON reader_bookmarks(book_id);
CREATE INDEX IF NOT EXISTS reader_sync_receipts_book ON reader_sync_receipts(book_id);

