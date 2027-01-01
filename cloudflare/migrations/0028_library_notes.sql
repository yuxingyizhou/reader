CREATE TABLE IF NOT EXISTS library_book_notes (
 entry_id VARCHAR(160) PRIMARY KEY,
 owner_id VARCHAR(160) NOT NULL,
 notes_json TEXT NOT NULL,
 revision INTEGER NOT NULL,
 updated_at BIGINT NOT NULL,
 FOREIGN KEY(entry_id) REFERENCES shelf_entries(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS notes_owner ON library_book_notes(owner_id);
