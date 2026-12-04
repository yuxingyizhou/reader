CREATE TABLE IF NOT EXISTS library_book_organizer (
 owner_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
 provider TEXT NOT NULL CHECK(provider IN ('compatible','deepseek')),
 base_url TEXT NOT NULL,
 model TEXT NOT NULL,
 credential TEXT,
 terms_json TEXT NOT NULL CHECK(json_valid(terms_json)),
 revision INTEGER NOT NULL
);
