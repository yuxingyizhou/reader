CREATE TABLE IF NOT EXISTS library_rss_feishu (
 owner_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 time TEXT NOT NULL,
 timezone TEXT NOT NULL,
 credential TEXT,
 next_run_at INTEGER NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 last_test_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS library_rss_feishu_due ON library_rss_feishu(enabled,next_run_at);
CREATE TABLE IF NOT EXISTS library_rss_feishu_runs (
 owner_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 local_day TEXT NOT NULL,
 scheduled_at INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('running','sent','failed','unknown','cancelled')),
 source_count INTEGER NOT NULL DEFAULT 0,
 failed_count INTEGER NOT NULL DEFAULT 0,
 article_count INTEGER NOT NULL DEFAULT 0,
 finished_at INTEGER,
 PRIMARY KEY(owner_id,local_day)
);
CREATE INDEX IF NOT EXISTS library_rss_feishu_runs_recent ON library_rss_feishu_runs(owner_id,scheduled_at DESC);
