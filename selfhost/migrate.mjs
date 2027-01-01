const source=m=>"JSON_OBJECT('openLibraryCoverId',JSON_EXTRACT("+m+",'$.openLibraryCoverId'),'coverUrl',JSON_EXTRACT("+m+",'$.coverUrl'),'isbn',JSON_EXTRACT("+m+",'$.isbn'))"
const coverState="IF(COALESCE(JSON_VALUE(NEW.metadata,'$.openLibraryCoverId'),NULLIF(JSON_VALUE(NEW.metadata,'$.coverUrl'),''),NULLIF(JSON_VALUE(NEW.metadata,'$.isbn'),'')) IS NULL,'missing','queued')"
const queueCover="INSERT INTO book_cover_cleanup(object_key) VALUES(OLD.object_key) ON DUPLICATE KEY UPDATE generation=generation+1;"
const group="IF NEW.kind='newsletter' AND CHAR_LENGTH(NEW.category) BETWEEN 1 AND 80 THEN INSERT IGNORE INTO library_rss_groups(owner_id,name) VALUES(NEW.owner_id,NEW.category); END IF;"
const owner="IF NOT EXISTS(SELECT 1 FROM shelf_entries WHERE id=NEW.entry_id AND user_id=NEW.owner_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='FORBIDDEN'; END IF;"
const triggers={
 library_auth:`BEFORE INSERT ON library_write_auth FOR EACH ROW BEGIN
 IF NOT EXISTS(SELECT 1 FROM session s JOIN user u ON u.id=s.userId WHERE s.id=NEW.session_id AND s.userId=NEW.owner_id AND COALESCE(u.banned,0)=0 AND s.expiresAt>FROM_UNIXTIME(NEW.checked_at/1000))
 OR EXISTS(SELECT 1 FROM account_change_locks WHERE user_id=NEW.owner_id AND expires_at>NEW.checked_at)
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='UNAUTHENTICATED'; END IF; END`,
 details_owner:`BEFORE INSERT ON library_entry_details FOR EACH ROW BEGIN ${owner} END`,
 details_edit:`BEFORE UPDATE ON library_entry_details FOR EACH ROW BEGIN ${owner}
 IF NOT(OLD.category<=>NEW.category) OR OLD.tags_json<>NEW.tags_json THEN
 UPDATE library_organizer_audit_fields SET active=0 WHERE active=1 AND ((field='category' AND NOT(OLD.category<=>NEW.category)) OR (field='tags' AND OLD.tags_json<>NEW.tags_json)) AND audit_id IN (SELECT id FROM library_organizer_audits WHERE owner_id=NEW.owner_id AND entry_id=NEW.entry_id);
 IF TRIM(COALESCE(OLD.category,''))<>'' AND TRIM(COALESCE(NEW.category,''))='' THEN INSERT IGNORE INTO library_organizer_field_locks VALUES(NEW.owner_id,NEW.entry_id,'category'); END IF;
 IF JSON_LENGTH(OLD.tags_json)>0 AND JSON_LENGTH(NEW.tags_json)=0 THEN INSERT IGNORE INTO library_organizer_field_locks VALUES(NEW.owner_id,NEW.entry_id,'tags'); END IF;
 END IF; END`,
 group_add:`AFTER INSERT ON library_content_items FOR EACH ROW BEGIN ${group} END`,
 group_move:`AFTER UPDATE ON library_content_items FOR EACH ROW BEGIN ${group} END`,
 withdraw:`BEFORE DELETE ON library_content_items FOR EACH ROW BEGIN
 IF OLD.kind='newsletter' THEN
 UPDATE library_publications SET snapshot_json=JSON_REMOVE(snapshot_json,REPLACE(JSON_UNQUOTE(JSON_SEARCH(selection_json,'one',OLD.id,NULL,'$.contentIds[*]')),'contentIds','content')),
 selection_json=JSON_REMOVE(selection_json,JSON_UNQUOTE(JSON_SEARCH(selection_json,'one',OLD.id,NULL,'$.contentIds[*]'))),revision=revision+1
 WHERE owner_id=OLD.owner_id AND JSON_CONTAINS(selection_json,JSON_QUOTE(OLD.id),'$.contentIds');
 ELSE DELETE FROM library_publications WHERE owner_id=OLD.owner_id AND JSON_CONTAINS(selection_json,JSON_QUOTE(OLD.id),'$.contentIds'); END IF; END`,
 shelf_add:`AFTER INSERT ON shelf_entries FOR EACH ROW BEGIN
 IF COALESCE(@reader_import,0)=0 THEN
 INSERT INTO book_covers(entry_id,source_json,state) VALUES(NEW.id,${source('NEW.metadata')},${coverState});
 IF NEW.hidden=0 AND EXISTS(SELECT 1 FROM library_organizer_automation WHERE owner_id=NEW.user_id AND auto_fill=1) THEN
 INSERT IGNORE INTO library_organizer_jobs(owner_id,entry_id,status,available_at,automatic) VALUES(NEW.user_id,NEW.id,'queued',NEW.added_at,1); END IF;
 END IF; END`,
 shelf_edit:`AFTER UPDATE ON shelf_entries FOR EACH ROW BEGIN
 IF NOT(${source('NEW.metadata')} <=> ${source('OLD.metadata')}) THEN
 UPDATE book_covers SET source_json=${source('NEW.metadata')},generation=generation+1,state=${coverState},object_key=NULL,mime=NULL,bytes=0,attempts=0,retry_at=0,epub_embedded=0 WHERE entry_id=NEW.id;
 END IF;
 IF NOT(JSON_VALUE(OLD.metadata,'$.intro')<=>JSON_VALUE(NEW.metadata,'$.intro')) THEN
 UPDATE library_organizer_audit_fields SET active=0 WHERE field='intro' AND active=1 AND audit_id IN (SELECT id FROM library_organizer_audits WHERE owner_id=NEW.user_id AND entry_id=NEW.id);
 IF TRIM(COALESCE(JSON_VALUE(NEW.metadata,'$.intro'),''))='' THEN INSERT IGNORE INTO library_organizer_field_locks VALUES(NEW.user_id,NEW.id,'intro'); END IF;
 END IF; END`,
 shelf_remove:`BEFORE DELETE ON shelf_entries FOR EACH ROW BEGIN
 DELETE FROM library_publications WHERE owner_id=OLD.user_id AND JSON_CONTAINS(selection_json,JSON_QUOTE(OLD.id),'$.entryIds');
 DELETE FROM library_entry_details WHERE entry_id=OLD.id;
 DELETE FROM book_covers WHERE entry_id=OLD.id; END`,
 cover_update:`AFTER UPDATE ON book_covers FOR EACH ROW BEGIN IF OLD.object_key IS NOT NULL AND NOT(NEW.object_key<=>OLD.object_key) THEN ${queueCover} END IF; END`,
 cover_remove:`AFTER DELETE ON book_covers FOR EACH ROW BEGIN IF OLD.object_key IS NOT NULL THEN ${queueCover} END IF; END`,
 account_remove:`BEFORE DELETE ON user FOR EACH ROW BEGIN
 DELETE FROM library_entry_details WHERE owner_id=OLD.id;
 DELETE FROM library_profiles WHERE owner_id=OLD.id;
 DELETE FROM library_content_items WHERE owner_id=OLD.id;
 DELETE FROM library_receipts WHERE owner_id=OLD.id;
 DELETE FROM library_publications WHERE owner_id=OLD.id; END`
}

import {storageSchema} from './rss-storage.mjs'
export async function extend(c){
 await c.query(`CREATE TABLE IF NOT EXISTS library_book_notes (
 entry_id VARCHAR(160) PRIMARY KEY,
 owner_id VARCHAR(160) NOT NULL,
 notes_json LONGTEXT NOT NULL,
 revision INTEGER NOT NULL,
 updated_at BIGINT NOT NULL,
 INDEX notes_owner(owner_id), FOREIGN KEY(entry_id) REFERENCES shelf_entries(id) ON DELETE CASCADE
)`)
 await c.query(`CREATE TABLE IF NOT EXISTS device_documents(
 seq BIGINT PRIMARY KEY AUTO_INCREMENT,owner_id VARCHAR(160) NOT NULL,doc_key VARCHAR(128) NOT NULL,
 payload LONGTEXT NOT NULL,stamp CHAR(64) NOT NULL, UNIQUE(owner_id,doc_key),INDEX(owner_id,seq),
 FOREIGN KEY(owner_id) REFERENCES user(id) ON DELETE CASCADE)`)
 await c.query(`CREATE TABLE IF NOT EXISTS device_progress(seq BIGINT PRIMARY KEY AUTO_INCREMENT,owner_id VARCHAR(160) NOT NULL,media_key VARCHAR(40) NOT NULL,payload TEXT NOT NULL,UNIQUE(owner_id,media_key),INDEX(owner_id,seq),FOREIGN KEY(owner_id) REFERENCES user(id) ON DELETE CASCADE)`)
 await archives(c)
 await storageSchema(c)
 const [[done]]=await c.query('SELECT version FROM server_migrations WHERE version=3')
 if(done)return
 const [columns]=await c.query("SHOW COLUMNS FROM rss_articles LIKE 'source_sequence'")
 if(!columns.length)await c.query('ALTER TABLE rss_articles ADD source_sequence BIGINT NULL, ADD UNIQUE KEY(feed_id,source_sequence)')
 await c.query('INSERT INTO server_migrations VALUES(3)')
}
async function archives(c){
 const [[done]]=await c.query('SELECT version FROM server_migrations WHERE version=2')
 if(done)return
 await c.query(`CREATE TABLE IF NOT EXISTS rss_feeds(id CHAR(64) PRIMARY KEY,metadata LONGTEXT NOT NULL,refresh_due TINYINT NOT NULL DEFAULT 0)`)
 await c.query(`CREATE TABLE IF NOT EXISTS rss_articles(seq BIGINT PRIMARY KEY AUTO_INCREMENT,feed_id CHAR(64) NOT NULL,article_id TEXT NOT NULL,article_hash BINARY(32) GENERATED ALWAYS AS (UNHEX(SHA2(article_id,256))) STORED,url_hash CHAR(64) NOT NULL,published_at BIGINT NOT NULL,summary_json LONGTEXT NOT NULL,body_json LONGTEXT,
 UNIQUE(feed_id,article_hash),UNIQUE(feed_id,url_hash),INDEX(feed_id,published_at,seq),FOREIGN KEY(feed_id) REFERENCES rss_feeds(id))`)
 for(const t of ['library_rss_archives','library_rss_article_state']){
  const [existing]=await c.query("SHOW COLUMNS FROM "+t+" LIKE 'article_hash'")
  if(!existing.length)await c.query("ALTER TABLE "+t+" DROP PRIMARY KEY, MODIFY article_id TEXT NOT NULL, ADD article_hash BINARY(32) GENERATED ALWAYS AS (UNHEX(SHA2(article_id,256))) STORED, ADD UNIQUE KEY ("+(t==='library_rss_archives'?'owner_id,':'')+"subscription_id,article_hash)")
 }
 await c.query("INSERT IGNORE INTO book_cover_maintenance(id,`cursor`) VALUES(1,NULL)")
 await c.query("INSERT IGNORE INTO rooms(id,name,capacity,visibility,created_at) VALUES('00000000-0000-4000-8000-000000000001','窗边共读书房',6,'public',0)")
 for(const [name,ddl] of Object.entries(triggers)){
  await c.query('DROP TRIGGER IF EXISTS '+name)
  await c.query('CREATE TRIGGER '+name+' '+ddl)
 }
 await c.query('INSERT INTO server_migrations VALUES(2)')
}
