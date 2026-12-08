ALTER TABLE shelf_entries ADD COLUMN epub_intro TEXT;
ALTER TABLE book_covers ADD COLUMN epub_embedded INTEGER NOT NULL DEFAULT 0 CHECK(epub_embedded IN (0,1));
