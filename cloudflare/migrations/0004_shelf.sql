CREATE TABLE IF NOT EXISTS shelf_entries(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,book_id TEXT REFERENCES books(id),metadata TEXT NOT NULL CHECK(json_valid(metadata)),identity_key TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('want','reading','read')),source TEXT NOT NULL CHECK(source IN ('manual','file','goodreads','weread','site')),hidden INTEGER NOT NULL DEFAULT 0,added_at INTEGER NOT NULL,external_read_at INTEGER);
CREATE INDEX IF NOT EXISTS shelf_user_visible ON shelf_entries(user_id,hidden,status,added_at DESC);
CREATE TABLE IF NOT EXISTS shelf_sources(user_id TEXT NOT NULL,provider TEXT NOT NULL,external_id TEXT NOT NULL,entry_id TEXT NOT NULL REFERENCES shelf_entries(id),external_progress REAL,source_private INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_id,provider,external_id));
CREATE INDEX IF NOT EXISTS shelf_sources_entry ON shelf_sources(entry_id);
CREATE TABLE IF NOT EXISTS shelf_import_receipts(user_id TEXT NOT NULL,request_id TEXT NOT NULL,payload_hash TEXT NOT NULL,response TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(user_id,request_id));
INSERT OR IGNORE INTO schema_version VALUES(4,unixepoch()*1000);
