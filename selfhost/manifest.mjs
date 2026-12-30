// Run from stdin in a stopped lab's one-off API container. Emit hashes only.
import mysql from 'mysql2/promise'
import {createHash} from 'node:crypto'
import {readdir,readFile} from 'node:fs/promises'
const hash=value=>createHash('sha256').update(value).digest('hex')
const db=await mysql.createConnection({host:'db',user:'reader',password:process.env.DB_PASSWORD,database:'reader',
 dateStrings:true,bigNumberStrings:true,supportBigNumbers:true,jsonStrings:true,charset:'utf8mb4_0900_bin'})
const tables={},files={}
try{
 const [list]=await db.query("SELECT table_name AS name FROM information_schema.tables WHERE table_schema=DATABASE() ORDER BY table_name")
 for(const {name} of list){
  if(!/^\w+$/.test(name))throw Error('Unexpected table')
  const [rows]=await db.query('SELECT * FROM '+mysql.escapeId(name))
  const sums=rows.map(r=>hash(JSON.stringify(r))).sort()
  tables[name]={count:rows.length,sha256:hash(sums.join(''))}
 }
 for(const name of (await readdir('/data')).sort()){
  const bytes=await readFile('/data/'+name)
  files[name]={bytes:bytes.length,sha256:hash(bytes)}
 }
 const [objects]=await db.query("SELECT object_key,bytes,sha256 FROM reader_uploads WHERE status='ready' UNION ALL SELECT object_key,bytes,NULL FROM book_covers WHERE object_key IS NOT NULL")
 for(const row of objects){
  const saved=files[hash(row.object_key)]
  if(!saved||saved.bytes!==Number(row.bytes)||row.sha256&&saved.sha256!==row.sha256)throw Error('Object mismatch')
 }
 const referenced=new Set(objects.map(row=>hash(row.object_key)))
 for(const row of objects)if(row.object_key.startsWith('covers/'))referenced.add(hash('covers/thumb/'+hash(row.object_key)))
 console.log(JSON.stringify({tables,files,unreferenced:Object.keys(files).filter(key=>!referenced.has(key)).length}))
}finally{await db.end()}
