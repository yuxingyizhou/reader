CREATE TABLE IF NOT EXISTS book_covers (
 entry_id TEXT PRIMARY KEY REFERENCES shelf_entries(id) ON DELETE CASCADE,
 source_json TEXT NOT NULL,
 resolved_source TEXT,
 state TEXT NOT NULL CHECK(state IN ('queued','saving','ready','failed','deleted','missing')),
 generation INTEGER NOT NULL DEFAULT 1,
 object_key TEXT,
 mime TEXT,
 bytes INTEGER NOT NULL DEFAULT 0,
 attempts INTEGER NOT NULL DEFAULT 0,
 retry_at INTEGER NOT NULL DEFAULT 0,
 updated_at INTEGER NOT NULL DEFAULT 0,
 saved_at INTEGER,
 last_error TEXT
);
CREATE INDEX IF NOT EXISTS book_covers_jobs ON book_covers(state,retry_at,attempts);
CREATE TABLE IF NOT EXISTS book_cover_cleanup (
 object_key TEXT PRIMARY KEY,
 generation INTEGER NOT NULL DEFAULT 1,
 created_at INTEGER NOT NULL DEFAULT (unixepoch()*1000)
);
CREATE TABLE IF NOT EXISTS book_cover_maintenance (
 id INTEGER PRIMARY KEY CHECK(id=1),
 cursor TEXT
);
INSERT OR IGNORE INTO book_cover_maintenance(id,cursor) VALUES(1,NULL);
CREATE TRIGGER IF NOT EXISTS book_cover_key_changed AFTER UPDATE OF object_key ON book_covers
WHEN OLD.object_key IS NOT NULL AND OLD.object_key IS NOT NEW.object_key
BEGIN
 INSERT INTO book_cover_cleanup(object_key) VALUES(OLD.object_key) ON CONFLICT(object_key) DO UPDATE SET generation=generation+1;
END;
CREATE TRIGGER IF NOT EXISTS book_cover_deleted AFTER DELETE ON book_covers
WHEN OLD.object_key IS NOT NULL
BEGIN
 INSERT INTO book_cover_cleanup(object_key) VALUES(OLD.object_key) ON CONFLICT(object_key) DO UPDATE SET generation=generation+1;
END;
INSERT OR IGNORE INTO book_covers(entry_id,source_json,state) SELECT e.id,json_object('openLibraryCoverId',json_extract(e.metadata,'$.openLibraryCoverId'),'coverUrl',json_extract(e.metadata,'$.coverUrl'),'isbn',json_extract(e.metadata,'$.isbn')),CASE WHEN (json_extract(e.metadata,'$.openLibraryCoverId') IS NOT NULL OR NULLIF(json_extract(e.metadata,'$.coverUrl'),'') IS NOT NULL OR NULLIF(json_extract(e.metadata,'$.isbn'),'') IS NOT NULL) THEN 'queued' ELSE 'missing' END FROM shelf_entries e;
CREATE TRIGGER IF NOT EXISTS book_cover_entry_added AFTER INSERT ON shelf_entries BEGIN
 INSERT INTO book_covers(entry_id,source_json,state) VALUES(NEW.id,json_object('openLibraryCoverId',json_extract(NEW.metadata,'$.openLibraryCoverId'),'coverUrl',json_extract(NEW.metadata,'$.coverUrl'),'isbn',json_extract(NEW.metadata,'$.isbn')),CASE WHEN (json_extract(NEW.metadata,'$.openLibraryCoverId') IS NOT NULL OR NULLIF(json_extract(NEW.metadata,'$.coverUrl'),'') IS NOT NULL OR NULLIF(json_extract(NEW.metadata,'$.isbn'),'') IS NOT NULL) THEN 'queued' ELSE 'missing' END);
END;
CREATE TRIGGER IF NOT EXISTS book_cover_source_changed AFTER UPDATE OF metadata ON shelf_entries WHEN (CASE WHEN json_extract(OLD.metadata,'$.openLibraryCoverId') IS NOT NULL THEN json_array('openlibrary',json_extract(OLD.metadata,'$.openLibraryCoverId')) WHEN NULLIF(json_extract(OLD.metadata,'$.coverUrl'),'') IS NOT NULL THEN json_array('url',json_extract(OLD.metadata,'$.coverUrl')) ELSE json_array('isbn',json_extract(OLD.metadata,'$.isbn')) END) IS NOT (CASE WHEN json_extract(NEW.metadata,'$.openLibraryCoverId') IS NOT NULL THEN json_array('openlibrary',json_extract(NEW.metadata,'$.openLibraryCoverId')) WHEN NULLIF(json_extract(NEW.metadata,'$.coverUrl'),'') IS NOT NULL THEN json_array('url',json_extract(NEW.metadata,'$.coverUrl')) ELSE json_array('isbn',json_extract(NEW.metadata,'$.isbn')) END) BEGIN
 UPDATE book_covers SET source_json=json_object('openLibraryCoverId',json_extract(NEW.metadata,'$.openLibraryCoverId'),'coverUrl',json_extract(NEW.metadata,'$.coverUrl'),'isbn',json_extract(NEW.metadata,'$.isbn')),resolved_source=NULL,state=CASE WHEN (json_extract(NEW.metadata,'$.openLibraryCoverId') IS NOT NULL OR NULLIF(json_extract(NEW.metadata,'$.coverUrl'),'') IS NOT NULL OR NULLIF(json_extract(NEW.metadata,'$.isbn'),'') IS NOT NULL) THEN 'queued' ELSE 'missing' END,generation=generation+1,object_key=NULL,mime=NULL,bytes=0,attempts=0,retry_at=0,saved_at=NULL,last_error=NULL WHERE entry_id=NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS book_cover_metadata_refreshed AFTER UPDATE OF metadata ON shelf_entries WHEN (CASE WHEN json_extract(OLD.metadata,'$.openLibraryCoverId') IS NOT NULL THEN json_array('openlibrary',json_extract(OLD.metadata,'$.openLibraryCoverId')) WHEN NULLIF(json_extract(OLD.metadata,'$.coverUrl'),'') IS NOT NULL THEN json_array('url',json_extract(OLD.metadata,'$.coverUrl')) ELSE json_array('isbn',json_extract(OLD.metadata,'$.isbn')) END) IS (CASE WHEN json_extract(NEW.metadata,'$.openLibraryCoverId') IS NOT NULL THEN json_array('openlibrary',json_extract(NEW.metadata,'$.openLibraryCoverId')) WHEN NULLIF(json_extract(NEW.metadata,'$.coverUrl'),'') IS NOT NULL THEN json_array('url',json_extract(NEW.metadata,'$.coverUrl')) ELSE json_array('isbn',json_extract(NEW.metadata,'$.isbn')) END) BEGIN
 UPDATE book_covers SET source_json=json_object('openLibraryCoverId',json_extract(NEW.metadata,'$.openLibraryCoverId'),'coverUrl',json_extract(NEW.metadata,'$.coverUrl'),'isbn',json_extract(NEW.metadata,'$.isbn')) WHERE entry_id=NEW.id;
END;
