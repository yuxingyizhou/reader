CREATE TABLE IF NOT EXISTS reader_uploads (
 id TEXT PRIMARY KEY,
 book_id TEXT NOT NULL REFERENCES books(id),
 owner_id TEXT NOT NULL REFERENCES user(id),
 object_key TEXT NOT NULL UNIQUE,
 filename TEXT NOT NULL,
 bytes INTEGER NOT NULL CHECK(bytes>0 AND bytes<=31457280),
 sha256 TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','uploading','ready')),
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reader_uploads_book ON reader_uploads(book_id,status,created_at);
CREATE INDEX IF NOT EXISTS reader_uploads_owner ON reader_uploads(owner_id);
CREATE TABLE IF NOT EXISTS reader_file_cleanup (
 object_key TEXT PRIMARY KEY,
 bytes INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 generation INTEGER NOT NULL DEFAULT 0,
 available_at INTEGER NOT NULL DEFAULT 0
);
