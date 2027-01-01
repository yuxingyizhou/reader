// Only use a disposable, empty MySQL test database on localhost.
import assert from 'node:assert/strict'
import {DB,pool} from './db.mjs'
import {notesFor,saveNotes,highlights} from '../src/server/cloudflare/library/notes.ts'
import {removeNoteDocuments} from '../src/server/cloudflare/library/note-documents.ts'

const port=Number(process.env.TEST_MYSQL_PORT)
assert.ok(port>1024&&port<=65535&&process.env.DB_PASSWORD)
Object.assign(pool.pool.config.connectionConfig,{host:'127.0.0.1',port})
DB.privateNoteDocuments=true
const exec=s=>DB.prepare(s.sql).bind(...s.params).run()
try{
 const [tables]=await pool.query('SHOW TABLES')
 assert.equal(tables.length,0)
 await pool.query('CREATE TABLE device_documents(seq BIGINT PRIMARY KEY AUTO_INCREMENT,owner_id VARCHAR(160) NOT NULL,doc_key VARCHAR(128) NOT NULL,payload LONGTEXT NOT NULL,stamp CHAR(64) NOT NULL,UNIQUE(owner_id,doc_key),INDEX(owner_id,seq))')
 await pool.query('CREATE TABLE shelf_entries(id VARCHAR(160) PRIMARY KEY,user_id VARCHAR(160),metadata LONGTEXT,hidden BIGINT)')
 await pool.query('CREATE TABLE shelf_sources(user_id VARCHAR(160),provider VARCHAR(160),external_id VARCHAR(160),entry_id VARCHAR(160))')
 await pool.query("INSERT INTO shelf_entries VALUES ('b','owner','{}',0)")
 const change=async v=>exec((await saveNotes(DB,'owner','b',v,Date.now())).change)
 await change({revision:0,payload:{updated:[{bookmarkId:1,markText:'私有摘记'}]}})
 const page=await notesFor(DB,'owner','b')
 assert.equal(page.revision,1)
 assert.equal((await notesFor(DB,'other','b')).notes.length,0)
 assert.deepEqual(await highlights(DB,'owner',['b']),[])
 await change({revision:1,edit:{id:page.notes[0].id,shared:true,comment:'测试'}})
 assert.equal((await highlights(DB,'owner',['b']))[0].text,'私有摘记')
 await pool.query("INSERT INTO device_documents(owner_id,doc_key,payload,stamp) VALUES ('owner','catalog:normal','{}','x')")
 await exec(removeNoteDocuments(DB,'["b"]','owner')[0])
 assert.equal((await notesFor(DB,'owner','b')).revision,0)
 assert.deepEqual((await pool.query('SELECT doc_key FROM device_documents'))[0],[{doc_key:'catalog:normal'}])
 console.log('PASS MySQL note storage, isolation, publication, cleanup')
}finally{await pool.end()}
