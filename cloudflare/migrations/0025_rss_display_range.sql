ALTER TABLE library_rss_settings ADD COLUMN show_all INTEGER NOT NULL DEFAULT 0 CHECK(show_all IN (0,1));
