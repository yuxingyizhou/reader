"""Verify additive library migration against synthetic legacy data, never production."""
import sqlite3,json,hashlib
from pathlib import Path
root=Path(__file__).resolve().parents[2]
db=sqlite3.connect(':memory:')
db.execute('PRAGMA foreign_keys=ON')
for path in sorted((root/'cloudflare/migrations').glob('*.sql')):
    if path.name>='0015_library.sql':break
    db.executescript(path.read_text(encoding='utf-8'))
db.execute("INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES('audit-user','Synthetic','audit@example.test',1,1,1)")
db.execute("INSERT INTO profiles(id,nickname,total_seconds) VALUES('audit-user','Synthetic',19000)")
db.execute("INSERT INTO books(id,title,author,identity_key,created_at) VALUES('audit-book','Synthetic Book','Synthetic Author','audit-book',1)")
db.execute("INSERT INTO shelf_entries(id,user_id,book_id,metadata,identity_key,status,source,added_at) VALUES('audit-entry','audit-user','audit-book',?, 'audit-book','read','weread',1)",(json.dumps({'title':'Synthetic Book','author':'Synthetic Author','isbn':None,'coverUrl':None}),))
db.execute("INSERT INTO shelf_sources(user_id,provider,external_id,entry_id,source_private) VALUES('audit-user','weread','audit-external','audit-entry',1)")
db.execute("INSERT INTO weread_book_progress(user_id,external_id,entry_id,seconds,progress,status,synced_at) VALUES('audit-user','audit-external','audit-entry',28260,100,'read',1)")
db.execute("INSERT INTO book_totals VALUES('audit-user','audit-book',19000)")
db.execute("INSERT INTO daily_totals VALUES('audit-user','2026-10-27',19000)")
db.execute("INSERT INTO ambers VALUES('audit-user','audit-book',1)")
db.execute("INSERT INTO reader_uploads(id,book_id,owner_id,object_key,filename,bytes,sha256,status,created_at,expires_at) VALUES('audit-upload','audit-book','audit-user','synthetic/object.epub','synthetic.epub',120,'synthetic-hash','ready',1,9999999)")
db.execute("INSERT INTO reader_progress(user_id,book_id,hash,value_json) VALUES('audit-user','audit-book','synthetic-hash',?)",('{"cfi":"synthetic","percent":38}',))
db.execute("INSERT INTO reader_annotations(user_id,book_id,hash,id,value_json,revision,created_at,updated_at) VALUES('audit-user','audit-book','synthetic-hash','audit-note',?,1,1,1)",('{"text":"private synthetic note"}',))
db.execute("UPDATE book_covers SET state='ready',object_key='synthetic/cover.jpg',mime='image/jpeg',bytes=321 WHERE entry_id='audit-entry'")
db.commit()
tables=[r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
def snapshot():
    return {t:sorted([list(row) for row in db.execute('SELECT * FROM "'+t+'"')],key=lambda row:json.dumps(row,sort_keys=True)) for t in tables}
before=snapshot()
schema_before=list(db.execute("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name"))
migration='\n'.join(p.read_text(encoding='utf-8') for p in sorted((root/'cloudflare/migrations').glob('*.sql')) if p.name=='0015_library.sql')
db.executescript(migration)
assert snapshot()==before,'Legacy rows changed'
schema_after={ (kind,name):sql for kind,name,sql in db.execute("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")}
assert all(schema_after.get((kind,name))==sql for kind,name,sql in schema_before),'Legacy schema replaced'
db.executescript(migration)
assert snapshot()==before,'Repeated migration changed legacy rows'
new_tables=[r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'library_%' ORDER BY name")]
assert all(db.execute('SELECT COUNT(*) FROM "'+t+'"').fetchone()[0]==0 for t in new_tables),'Migration populated unexpected user data'
print(json.dumps({'legacyTablesVerified':len(tables),'legacyRowsVerified':sum(len(x) for x in before.values()),'newTables':len(new_tables),'legacyRowsUnchanged':True,'legacySchemaUnchanged':True,'repeatMigrationSafe':True,'foreignKeyViolations':list(db.execute('PRAGMA foreign_key_check'))},indent=2))

