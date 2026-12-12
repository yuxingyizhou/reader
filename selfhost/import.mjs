import {transaction} from './db.mjs'
import {digest,files} from './files.mjs'
import {isDeepStrictEqual} from 'node:util'

const keys={
 user:['id'],account:['id'],books:['id'],private_books:['book_id'],shelf_entries:['id'],
 book_covers:['entry_id'],reader_uploads:['id'],reader_progress:['user_id','book_id','hash'],
 reader_annotations:['user_id','book_id','hash','id'],reader_bookmarks:['user_id','book_id','hash','id']
}
const quote=k=>'`'+k+'`'
function normalize(r){
 return Object.fromEntries(Object.entries(r).map(([k,v])=>{
  if(v!=null&&['createdAt','updatedAt','banExpires','refreshTokenExpiresAt','accessTokenExpiresAt'].includes(k)){
   const d=new Date(v)
   if(!Number.isFinite(d.getTime()))throw Error('Invalid date')
   return [k,d]
  }
  return [k,v]
 }))
}
// Limited to the first rehearsal. Reject extra tables and missing or conflicting objects.
export async function importSample({tables,object,cover,coverHash}){
 if(Object.keys(tables).some(k=>!Object.hasOwn(keys,k))||tables.reader_uploads.length!==1)throw Error('Unsupported sample')
 const [upload]=tables.reader_uploads
 const bytes=Buffer.from(object,'base64')
 if(upload.status!=='ready'||upload.bytes!==bytes.length||digest(bytes)!==upload.sha256)throw Error('Incorrect source file')
 return transaction(async c=>{
  await c.query('SET @reader_import=1')
  try{
  let inserted=0
  for(const [table,pk] of Object.entries(keys)){
   const [schema]=await c.query('SHOW COLUMNS FROM '+quote(table))
   const cols=schema.map(x=>x.Field)
   for(const raw of tables[table]){
    const row=normalize(raw)
    if(cols.length!==Object.keys(row).length||cols.some(k=>!Object.hasOwn(row,k)))throw Error('Column mismatch: '+table)
    const find=async()=>{
     const [[old]]=await c.query('SELECT * FROM '+quote(table)+' WHERE '+pk.map(k=>quote(k)+'=?').join(' AND ')+' FOR UPDATE',pk.map(k=>row[k]))
     return old
    }
    if(!await find()){
     await c.query('INSERT INTO '+quote(table)+' SET ?',row)
     inserted++
    }
    if(!isDeepStrictEqual({...await find()},row))throw Error('Conflicting row: '+table)
   }
  }
  for(const [row,data,hash] of [[upload,bytes,upload.sha256],[tables.book_covers[0],Buffer.from(cover,'base64'),coverHash]]){
   if(row.bytes!==data.length||digest(data)!==hash)throw Error('Incorrect source file')
   if(!await files.get(row.object_key))await files.put(row.object_key,data,{onlyIf:true,sha256:hash})
   const saved=await files.get(row.object_key)
   if(saved.size!==data.length||digest(Buffer.from(await saved.arrayBuffer()))!==hash)throw Error('Incorrect stored file')
  }
  return inserted
  }finally{await c.query('SET @reader_import=NULL')}
 })
}
