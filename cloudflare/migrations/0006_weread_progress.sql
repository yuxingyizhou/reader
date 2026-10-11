-- Private, absolute WeRead totals. These never enter reading_segments or daily_totals.
CREATE TABLE IF NOT EXISTS weread_book_progress(
 user_id TEXT NOT NULL,
 provider TEXT NOT NULL DEFAULT 'weread' CHECK(provider='weread'),
 external_id TEXT NOT NULL,
 entry_id TEXT NOT NULL REFERENCES shelf_entries(id) ON DELETE CASCADE,
 seconds INTEGER NOT NULL CHECK(seconds>=0),
 progress INTEGER NOT NULL CHECK(progress BETWEEN 0 AND 100),
 status TEXT NOT NULL CHECK(status IN ('want','reading','read')),
 last_read_at INTEGER,
 amber_at INTEGER,
 synced_at INTEGER NOT NULL,
 PRIMARY KEY(user_id,external_id),
 FOREIGN KEY(user_id,provider,external_id) REFERENCES shelf_sources(user_id,provider,external_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS weread_progress_entry ON weread_book_progress(user_id,entry_id);
INSERT OR IGNORE INTO schema_version VALUES(6,unixepoch()*1000);
