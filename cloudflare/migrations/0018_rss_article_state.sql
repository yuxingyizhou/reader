CREATE TABLE IF NOT EXISTS library_rss_article_state (
 subscription_id TEXT NOT NULL REFERENCES library_content_items(id) ON DELETE CASCADE,
 article_id TEXT NOT NULL,
 article_json TEXT NOT NULL CHECK(json_valid(article_json)),
 read_at INTEGER,
 opened_at INTEGER,
 starred INTEGER NOT NULL DEFAULT 0 CHECK(starred IN (0,1)),
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(subscription_id, article_id)
);
CREATE INDEX IF NOT EXISTS library_rss_article_recent ON library_rss_article_state(subscription_id, opened_at DESC);
CREATE INDEX IF NOT EXISTS library_rss_article_starred ON library_rss_article_state(subscription_id, starred, updated_at DESC);
