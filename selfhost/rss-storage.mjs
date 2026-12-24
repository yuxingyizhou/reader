import {gzipSync,gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'

// Only server-generated references are used. Clients cannot request a blob by hash.
// History snapshots survive unsubscribe. Keep the existing JSON path so
// json_remove in the favourites list can still avoid fetching the body.
export function compactSnapshot(text){
 const item=JSON.parse(text)
 if(!item.content?.value)return text
 const raw=JSON.stringify(item.content)
 if(raw.length<256)return text
 const encoded=gzipSync(raw).toString('base64')
 if(encoded.length+32>=Buffer.byteLength(raw))return text
 item.content={_rssPacked:encoded}
 return JSON.stringify(item)
}
export function expandSnapshot(text){
 if(!text.includes('_rssPacked'))return text
 const item=JSON.parse(text)
 if(!item.content?.value&&typeof item.content?._rssPacked==='string'){
  item.content=JSON.parse(gunzipSync(Buffer.from(item.content._rssPacked,'base64'),{maxOutputLength:4194304}).toString())
  return JSON.stringify(item)
 }
 return text
}
export async function compactSnapshots(c,table,after){
 const names=table==='library_rss_archives'?['owner_id','subscription_id','article_hash']:['subscription_id','article_hash']
 const key=names.join(','),params=names.map(()=>'?').join(',')
 const [rows]=await c.execute('SELECT '+key+',article_json FROM '+table+
  (after?' WHERE ('+key+')>('+params+')':'')+' ORDER BY '+key+' LIMIT 24 FOR UPDATE',after||[])
 for(const row of rows){
  const next=compactSnapshot(row.article_json)
  if(next!==row.article_json)await c.execute('UPDATE '+table+' SET article_json=? WHERE ('+key+')=('+params+')',[next,...names.map(n=>row[n])])
 }
 return rows.length?names.map(n=>rows.at(-1)[n]):null
}

export async function storageSchema(c){
 await c.query('CREATE TABLE IF NOT EXISTS rss_bodies(id BINARY(32) PRIMARY KEY,packed MEDIUMBLOB NOT NULL)')
 for(const table of ['rss_articles','device_documents']){
  const [cols]=await c.query("SHOW COLUMNS FROM "+table+" LIKE 'rss_body_id'")
  if(!cols.length)await c.query('ALTER TABLE '+table+' ADD rss_body_id BINARY(32) NULL, ADD FOREIGN KEY(rss_body_id) REFERENCES rss_bodies(id)')
 }
 await c.query(`CREATE TABLE IF NOT EXISTS rss_retention(
  owner_id VARCHAR(160) PRIMARY KEY,keep_days INT NOT NULL,articles BOOLEAN NOT NULL,history BOOLEAN NOT NULL,
  next_run BIGINT NOT NULL, FOREIGN KEY(owner_id) REFERENCES user(id) ON DELETE CASCADE)`)
}

export async function pack(c,content){
 if(!content)return null
 const data=Buffer.from(JSON.stringify(content))
 const id=createHash('sha256').update(data).digest()
 await c.execute('INSERT INTO rss_bodies(id,packed) VALUES(?,?) ON DUPLICATE KEY UPDATE id=id',[id,gzipSync(data)])
 return id
}
export function unpack(row){
 return row.packed?JSON.parse(gunzipSync(row.packed).toString()):row.body_json?JSON.parse(row.body_json):undefined
}
export function documentValue(row){
 const value=JSON.parse(row.payload)
 if(row.packed)value.content=unpack(row)
 return value
}
export const documents='SELECT d.*,b.packed FROM device_documents d LEFT JOIN rss_bodies b ON b.id=d.rss_body_id '
export const archive='SELECT a.*,b.packed FROM rss_articles a LEFT JOIN rss_bodies b ON b.id=a.rss_body_id '

// Migrate without advancing the synchronization cursor. Lock only a small batch.
export async function compactBatch(c,table,after){
 const shared=table==='rss_articles'
 const [batch]=await c.query('SELECT seq,'+(shared?'body_json':'payload')+' FROM '+table+
  ' WHERE seq>? AND rss_body_id IS NULL AND '+(shared?'body_json IS NOT NULL':"doc_key LIKE 'entry:%' AND JSON_TYPE(JSON_EXTRACT(payload,'$.content'))='OBJECT'")+
  ' ORDER BY seq LIMIT 16 FOR UPDATE',[after])
 for(const row of batch){
  const value=shared?null:JSON.parse(row.payload)
  const id=await pack(c,shared?JSON.parse(row.body_json):value.content)
  if(value)delete value.content
  await c.execute('UPDATE '+table+' SET rss_body_id=?,'+(shared?'body_json':'payload')+'=? WHERE seq=?',[id,value?JSON.stringify(value):null,row.seq])
 }
 return batch.at(-1)?.seq??null
}
export async function collectBodies(c){
 await c.query(`DELETE FROM rss_bodies WHERE NOT EXISTS(SELECT 1 FROM rss_articles WHERE rss_body_id=rss_bodies.id)
  AND NOT EXISTS(SELECT 1 FROM device_documents WHERE rss_body_id=rss_bodies.id) LIMIT 128`)
}
export async function rssUsage(c){
 const [[row]]=await c.query(`SELECT
 (SELECT COALESCE(SUM(OCTET_LENGTH(packed)),0) FROM rss_bodies)+
 (SELECT COALESCE(SUM(OCTET_LENGTH(summary_json)+COALESCE(OCTET_LENGTH(body_json),0)),0) FROM rss_articles) AS articles,
 (SELECT COALESCE(SUM(OCTET_LENGTH(article_json)),0) FROM library_rss_article_state)+
 (SELECT COALESCE(SUM(OCTET_LENGTH(article_json)),0) FROM library_rss_archives) AS history,
 (SELECT COALESCE(SUM(OCTET_LENGTH(payload)),0) FROM device_documents) AS sync`)
 return row
}
