CREATE TABLE IF NOT EXISTS library_rss_groups (
 owner_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 PRIMARY KEY(owner_id, name)
);

INSERT OR IGNORE INTO library_rss_groups(owner_id,name)
SELECT DISTINCT c.owner_id,c.category FROM library_content_items c JOIN user u ON u.id=c.owner_id
WHERE c.kind='newsletter' AND length(c.category) BETWEEN 1 AND 80;

CREATE TRIGGER IF NOT EXISTS library_rss_group_on_add AFTER INSERT ON library_content_items
WHEN NEW.kind='newsletter' AND length(NEW.category) BETWEEN 1 AND 80
BEGIN
 INSERT OR IGNORE INTO library_rss_groups(owner_id,name) VALUES(NEW.owner_id,NEW.category);
END;

CREATE TRIGGER IF NOT EXISTS library_rss_group_on_move AFTER UPDATE OF category ON library_content_items
WHEN NEW.kind='newsletter' AND length(NEW.category) BETWEEN 1 AND 80
BEGIN
 INSERT OR IGNORE INTO library_rss_groups(owner_id,name) VALUES(NEW.owner_id,NEW.category);
END;

CREATE TABLE IF NOT EXISTS library_rss_archives (
 owner_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 subscription_id TEXT NOT NULL,
 article_id TEXT NOT NULL,
 source_title TEXT NOT NULL,
 source_url TEXT,
 article_json TEXT NOT NULL CHECK(json_valid(article_json)),
 saved_at INTEGER NOT NULL,
 PRIMARY KEY(owner_id,subscription_id,article_id)
);
CREATE INDEX IF NOT EXISTS library_rss_archives_saved ON library_rss_archives(owner_id,saved_at DESC);

DROP TRIGGER IF EXISTS library_content_delete;
CREATE TRIGGER IF NOT EXISTS library_content_delete BEFORE DELETE ON library_content_items
WHEN OLD.kind<>'newsletter'
BEGIN
 DELETE FROM library_publications
 WHERE owner_id=OLD.owner_id AND EXISTS(SELECT 1 FROM json_each(selection_json,'$.contentIds') WHERE value=OLD.id);
END;

CREATE TRIGGER IF NOT EXISTS library_rss_withdraw_public_content BEFORE DELETE ON library_content_items
WHEN OLD.kind='newsletter'
BEGIN
 UPDATE library_publications
 SET snapshot_json=json_remove(snapshot_json,'$.content[' || (
      SELECT key FROM json_each(selection_json,'$.contentIds') WHERE value=OLD.id
     ) || ']'),
     selection_json=json_remove(selection_json,'$.contentIds[' || (
      SELECT key FROM json_each(selection_json,'$.contentIds') WHERE value=OLD.id
     ) || ']'),
     revision=revision+1
 WHERE owner_id=OLD.owner_id AND EXISTS(SELECT 1 FROM json_each(selection_json,'$.contentIds') WHERE value=OLD.id);
END;
