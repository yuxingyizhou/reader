CREATE TABLE IF NOT EXISTS library_organizer_automation (
 owner_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
 auto_fill INTEGER NOT NULL DEFAULT 0,
 auto_publish INTEGER NOT NULL DEFAULT 0,
 pilot_verified_at INTEGER,
 pilot_summary TEXT
);

CREATE TABLE IF NOT EXISTS library_organizer_jobs (
 owner_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 entry_id TEXT NOT NULL REFERENCES shelf_entries(id) ON DELETE CASCADE,
 status TEXT NOT NULL,
 reason TEXT,
 attempts INTEGER NOT NULL DEFAULT 0,
 available_at INTEGER NOT NULL,
 lease TEXT,
 cache_only INTEGER NOT NULL DEFAULT 0,
 automatic INTEGER NOT NULL DEFAULT 0,
 target TEXT NOT NULL DEFAULT 'all' CHECK(target IN ('all','intro','category','tags')),
 PRIMARY KEY(owner_id,entry_id)
);
CREATE INDEX IF NOT EXISTS library_organizer_jobs_due ON library_organizer_jobs(status,available_at);

CREATE TRIGGER IF NOT EXISTS library_organizer_enqueue_new
AFTER INSERT ON shelf_entries
WHEN NEW.hidden=0 AND EXISTS(SELECT 1 FROM library_organizer_automation WHERE owner_id=NEW.user_id AND auto_fill=1)
BEGIN
 INSERT OR IGNORE INTO library_organizer_jobs(owner_id,entry_id,status,available_at,automatic)
 VALUES(NEW.user_id,NEW.id,'queued',NEW.added_at,1);
END;

CREATE TABLE IF NOT EXISTS library_organizer_audits (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 entry_id TEXT NOT NULL REFERENCES shelf_entries(id) ON DELETE CASCADE,
 evidence TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 undone_at INTEGER
);
CREATE INDEX IF NOT EXISTS library_organizer_audit_owner ON library_organizer_audits(owner_id,created_at DESC);
CREATE TABLE IF NOT EXISTS library_organizer_audit_fields (
 audit_id TEXT NOT NULL REFERENCES library_organizer_audits(id) ON DELETE CASCADE,
 field TEXT NOT NULL CHECK(field IN ('intro','category','tags')),
 before_value TEXT NOT NULL,
 after_value TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1,
 public_before TEXT,
 publication_id TEXT,
 public_active INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(audit_id,field)
);

CREATE TRIGGER IF NOT EXISTS library_organizer_intro_edited
AFTER UPDATE OF metadata ON shelf_entries
WHEN json_extract(OLD.metadata,'$.intro') IS NOT json_extract(NEW.metadata,'$.intro')
BEGIN
 UPDATE library_organizer_audit_fields SET active=0
 WHERE field='intro' AND active=1 AND audit_id IN
 (SELECT id FROM library_organizer_audits WHERE owner_id=NEW.user_id AND entry_id=NEW.id);
END;

CREATE TRIGGER IF NOT EXISTS library_organizer_classification_edited
AFTER UPDATE OF category,tags_json ON library_entry_details
WHEN OLD.category IS NOT NEW.category OR OLD.tags_json IS NOT NEW.tags_json
BEGIN
 UPDATE library_organizer_audit_fields SET active=0
 WHERE active=1 AND ((field='category' AND OLD.category IS NOT NEW.category) OR (field='tags' AND OLD.tags_json IS NOT NEW.tags_json))
 AND audit_id IN (SELECT id FROM library_organizer_audits WHERE owner_id=NEW.owner_id AND entry_id=NEW.entry_id);
END;

CREATE TRIGGER IF NOT EXISTS library_organizer_public_fields_edited
AFTER UPDATE OF snapshot_json,selection_json,enabled ON library_publications
BEGIN
 UPDATE library_organizer_audit_fields SET public_active=0
 WHERE public_active=1 AND publication_id=OLD.id AND NOT EXISTS (
  SELECT 1 FROM library_organizer_audits a
  JOIN json_each(NEW.selection_json,'$.entryIds') j ON j.value=a.entry_id
  WHERE a.id=audit_id AND a.owner_id=NEW.owner_id
  AND (library_organizer_audit_fields.field='intro' OR EXISTS(SELECT 1 FROM json_each(NEW.selection_json,'$.fields') WHERE value=library_organizer_audit_fields.field))
  AND json_quote(json_extract(NEW.snapshot_json,'$.books['||j.key||'].'||library_organizer_audit_fields.field))=after_value
 );
END;

CREATE TABLE IF NOT EXISTS library_organizer_field_locks (
 owner_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 entry_id TEXT NOT NULL REFERENCES shelf_entries(id) ON DELETE CASCADE,
 field TEXT NOT NULL CHECK(field IN ('intro','category','tags')),
 PRIMARY KEY(owner_id,entry_id,field)
);

CREATE TRIGGER IF NOT EXISTS library_organizer_lock_cleared_intro
AFTER UPDATE OF metadata ON shelf_entries
WHEN trim(coalesce(json_extract(OLD.metadata,'$.intro'),''))<>'' AND trim(coalesce(json_extract(NEW.metadata,'$.intro'),''))=''
BEGIN
 INSERT OR IGNORE INTO library_organizer_field_locks VALUES(NEW.user_id,NEW.id,'intro');
END;

CREATE TRIGGER IF NOT EXISTS library_organizer_lock_cleared_details
AFTER UPDATE OF category,tags_json ON library_entry_details
BEGIN
 INSERT OR IGNORE INTO library_organizer_field_locks
 SELECT NEW.owner_id,NEW.entry_id,'category' WHERE trim(coalesce(OLD.category,''))<>'' AND trim(coalesce(NEW.category,''))='';
 INSERT OR IGNORE INTO library_organizer_field_locks
 SELECT NEW.owner_id,NEW.entry_id,'tags' WHERE json_array_length(OLD.tags_json)>0 AND json_array_length(NEW.tags_json)=0;
END;

CREATE TABLE IF NOT EXISTS library_organizer_catalog_editions (
 edition_id TEXT PRIMARY KEY,
 title_key TEXT NOT NULL,
 data TEXT NOT NULL CHECK(json_valid(data))
);
CREATE INDEX IF NOT EXISTS library_organizer_catalog_title ON library_organizer_catalog_editions(title_key);
CREATE TABLE IF NOT EXISTS library_organizer_catalog_isbns (
 isbn TEXT NOT NULL,
 edition_id TEXT NOT NULL REFERENCES library_organizer_catalog_editions(edition_id) ON DELETE CASCADE,
 PRIMARY KEY(isbn,edition_id)
);

CREATE TABLE IF NOT EXISTS library_organizer_revoked_sources (
 owner_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 url TEXT NOT NULL,
 revoked_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,url)
);
