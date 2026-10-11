CREATE TABLE IF NOT EXISTS schema_version(version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
INSERT OR IGNORE INTO schema_version VALUES(2,unixepoch()*1000);
CREATE TABLE IF NOT EXISTS mutation_versions(scope TEXT PRIMARY KEY,version INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS mutation_guards(scope TEXT PRIMARY KEY,expected INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS verify_mutation_version BEFORE INSERT ON mutation_guards
WHEN COALESCE((SELECT version FROM mutation_versions WHERE scope=NEW.scope),0)!=NEW.expected
BEGIN SELECT RAISE(ABORT,'VERSION_CONFLICT'); END;
CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY,nickname TEXT NOT NULL,avatar TEXT NOT NULL DEFAULT 'fox',total_seconds REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,name TEXT NOT NULL,capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 10),visibility TEXT NOT NULL CHECK(visibility IN ('public','invite','private')),owner_id TEXT,invite_hash TEXT,permission_version INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL);
INSERT OR IGNORE INTO rooms(id,name,capacity,visibility,created_at) VALUES('00000000-0000-4000-8000-000000000001','窗边共读书房',10,'public',0);
CREATE TABLE IF NOT EXISTS reading_visits(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,room_id TEXT NOT NULL REFERENCES rooms(id),book_id TEXT,client_id TEXT NOT NULL,epoch TEXT NOT NULL,seq INTEGER NOT NULL DEFAULT 0,seat_no INTEGER NOT NULL CHECK(seat_no BETWEEN 1 AND 10),state TEXT NOT NULL CHECK(state IN ('reading','resting','prompt')),started_at INTEGER NOT NULL,ended_at INTEGER,last_tick INTEGER NOT NULL,last_activity INTEGER NOT NULL,lease_until INTEGER NOT NULL,idle_prompt_at INTEGER,rest_started_at INTEGER,seconds REAL NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_user ON reading_visits(user_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS one_active_seat ON reading_visits(room_id,seat_no) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS visit_user_history ON reading_visits(user_id,started_at DESC);
CREATE TABLE IF NOT EXISTS reading_segments(id TEXT PRIMARY KEY,visit_id TEXT NOT NULL,user_id TEXT NOT NULL,book_id TEXT,started_at INTEGER NOT NULL,ended_at INTEGER NOT NULL,seconds REAL NOT NULL);
CREATE TABLE IF NOT EXISTS reading_command_receipts(visit_id TEXT NOT NULL,epoch TEXT NOT NULL,seq INTEGER NOT NULL,payload TEXT NOT NULL,ack TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(visit_id,epoch,seq));
CREATE TABLE IF NOT EXISTS daily_totals(user_id TEXT NOT NULL,day TEXT NOT NULL,seconds REAL NOT NULL DEFAULT 0,PRIMARY KEY(user_id,day));
CREATE TABLE IF NOT EXISTS book_totals(user_id TEXT NOT NULL,book_id TEXT NOT NULL,seconds REAL NOT NULL DEFAULT 0,PRIMARY KEY(user_id,book_id));
CREATE TABLE IF NOT EXISTS ambers(user_id TEXT NOT NULL,book_id TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(user_id,book_id));
CREATE TABLE IF NOT EXISTS account_change_locks(user_id TEXT PRIMARY KEY,nonce TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS room_permissions(room_id TEXT NOT NULL,user_id TEXT NOT NULL,permission_version INTEGER NOT NULL,PRIMARY KEY(room_id,user_id));
CREATE TABLE IF NOT EXISTS rate_limits(id TEXT PRIMARY KEY,count INTEGER NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bootstrap_state(id INTEGER PRIMARY KEY CHECK(id=1),closed INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO bootstrap_state VALUES(1,0);
CREATE TABLE IF NOT EXISTS admin_audit(id TEXT PRIMARY KEY,actor_id TEXT NOT NULL,target_id TEXT,action TEXT NOT NULL,created_at INTEGER NOT NULL);
