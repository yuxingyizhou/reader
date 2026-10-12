-- Public bibliographic cache only. No user identifiers, cookies or credentials.
CREATE TABLE IF NOT EXISTS open_library_cache(cache_key TEXT PRIMARY KEY,data TEXT NOT NULL CHECK(json_valid(data)),expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS open_library_cache_expiry ON open_library_cache(expires_at);
