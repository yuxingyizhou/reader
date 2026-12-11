CREATE TABLE series_connections (
 owner_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 origin TEXT NOT NULL,
 credential TEXT NOT NULL,
 PRIMARY KEY (owner_id,origin)
);

CREATE TABLE private_series (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 origin TEXT NOT NULL,
 folder TEXT NOT NULL,
 title TEXT NOT NULL,
 author TEXT NOT NULL,
 revision INTEGER NOT NULL,
 scan_id TEXT NOT NULL,
 commit_id TEXT NOT NULL,
 updated_at INTEGER NOT NULL,
 UNIQUE (owner_id,origin,folder),
 FOREIGN KEY (owner_id,origin) REFERENCES series_connections(owner_id,origin) ON DELETE CASCADE
);

CREATE TABLE series_chapters (
 id TEXT PRIMARY KEY,
 series_id TEXT NOT NULL REFERENCES private_series(id) ON DELETE CASCADE,
 title TEXT NOT NULL,
 number INTEGER,
 is_split INTEGER NOT NULL CHECK (is_split IN (0,1))
);
CREATE INDEX series_chapters_order ON series_chapters(series_id,number,title);

CREATE TABLE series_media (
 chapter_id TEXT NOT NULL REFERENCES series_chapters(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK (kind IN ('pdf','audio')),
 path TEXT NOT NULL,
 bytes INTEGER NOT NULL CHECK (bytes>0),
 stamp TEXT,
 available INTEGER NOT NULL CHECK (available IN (0,1)),
 PRIMARY KEY (chapter_id,kind)
);

CREATE TABLE series_progress (
 chapter_id TEXT NOT NULL,
 kind TEXT NOT NULL,
 position REAL NOT NULL CHECK (position>=0),
 complete INTEGER NOT NULL CHECK (complete IN (0,1)),
 revision INTEGER NOT NULL,
 PRIMARY KEY (chapter_id,kind),
 FOREIGN KEY (chapter_id,kind) REFERENCES series_media(chapter_id,kind) ON DELETE CASCADE
);

CREATE TABLE series_scan_previews (
 owner_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
 id TEXT NOT NULL UNIQUE,
 payload TEXT NOT NULL,
 credential TEXT NOT NULL,
 expires_at INTEGER NOT NULL
);
