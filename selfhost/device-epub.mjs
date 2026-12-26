import {verifyDocument} from './verify-document.mjs'
import {randomUUID} from 'node:crypto'
import {transaction} from './db.mjs'
import {assertOrigin} from '../src/server/cloudflare/security.ts'
import {fail,json,errorResponse} from '../src/server/cloudflare/errors.ts'
import {verifyStoredEpub} from '../src/server/cloudflare/reader/reader-files.ts'
import {registered,FILE_LIMIT,LIBRARY_LIMIT} from '../src/server/cloudflare/reader/reader-file-state.ts'
import {bookIdentity} from '../src/server/cloudflare/catalog/books.ts'
import {metadataInput,shelfIdentity} from '../src/server/cloudflare/shelf/shelf-store.ts'

// The object has a random private key and cannot be read through Reader until commit.
export async function deviceEpub(request,env){
 let object_key
 let stored=false,committing=false
 try{
  if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405)
  assertOrigin(request,env)
  const actor=registered(await env.AUTH_RUNTIME.get().resolveActor(request))
  const user=actor.userId,bytes=Number(request.headers.get('content-length'))
  if(!request.body||!Number.isSafeInteger(bytes)||bytes<=0||bytes>FILE_LIMIT)fail('INVALID_INPUT')
  const header=request.headers.get('x-reader-book')||''
  if(header.length>6000)fail('INVALID_INPUT')
  let input
  try{input=JSON.parse(Buffer.from(header,'base64').toString())}catch{fail('INVALID_INPUT')}
  const {filename,hash,title,author}=input??{}
  if(typeof filename!=='string'||filename.length>240||!/\.(epub|pdf|mobi)$/i.test(filename)||
    /[\x00-\x1f/\\]/.test(filename)||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))fail('INVALID_INPUT')
  const format=filename.split('.').pop().toLowerCase()
  object_key='epub/'+randomUUID()+'.'+format
  const metadata=metadataInput({title,author,isbn:input.isbn||null})
  try{
   await env.READER_FILES.put(object_key,request.body,{sha256:hash,onlyIf:{etagDoesNotMatch:'*'}})
   stored=true
   if(format==='epub')await verifyStoredEpub(env.READER_FILES,{bytes,object_key})
   else {
    const read=async(offset,length)=>Buffer.from(await (await env.READER_FILES.get(object_key,{range:{offset,length}})).arrayBuffer())
    await verifyDocument(format,bytes,read)
   }
  }catch{fail('INVALID_EPUB')}
  const result=await transaction(async c=>{
   await c.query("INSERT IGNORE INTO mutation_versions(scope,version) VALUES('business',0)")
   const [[lock]]=await c.query("SELECT version FROM mutation_versions WHERE scope='business' FOR UPDATE")
   const [[session]]=await c.execute('SELECT id FROM session WHERE userId=? AND id=? AND expiresAt>NOW() FOR UPDATE',[user,actor.sessionId])
   if(!session)fail('UNAUTHENTICATED',401)
   const [[old]]=await c.execute(`SELECT e.id entryId,e.book_id bookId,u.id uploadId FROM reader_uploads u JOIN shelf_entries e ON e.user_id=u.owner_id AND e.book_id=u.book_id
    WHERE u.owner_id=? AND u.sha256=? AND u.status='ready' AND e.hidden=0 LIMIT 1`,[user,hash])
   if(old)return old
   const [[size]]=await c.query('SELECT (SELECT COALESCE(SUM(bytes),0) FROM reader_uploads)+(SELECT COALESCE(SUM(bytes),0) FROM reader_file_cleanup) bytes')
   if(Number(size.bytes)+bytes>LIBRARY_LIMIT)fail('LIBRARY_FULL',409)
   const identity=shelfIdentity(metadata),now=Date.now()
   const [[entry]]=await c.execute('SELECT id,book_id FROM shelf_entries WHERE user_id=? AND identity_key=? AND hidden=0 ORDER BY added_at,id LIMIT 1 FOR UPDATE',[user,identity])
   const entryId=entry?.id??randomUUID(),uploadId=randomUUID()
   let bookId=entry?.book_id
   if(!bookId){
    const key='private:'+user+':'+bookIdentity(title,author)
    const [[book]]=await c.execute('SELECT id FROM books WHERE identity_key=?',[key])
    bookId=book?.id??randomUUID()
    if(!book){
     await c.execute('INSERT INTO books(id,title,author,identity_key,created_at) VALUES(?,?,?,?,?)',[bookId,title,author,key,now])
     await c.execute('INSERT INTO private_books(book_id,user_id) VALUES(?,?)',[bookId,user])
    }
   }
   if(entry)await c.execute('UPDATE shelf_entries SET book_id=? WHERE id=? AND user_id=?',[bookId,entryId,user])
   else await c.execute("INSERT INTO shelf_entries(id,user_id,book_id,metadata,identity_key,status,source,added_at) VALUES(?,?,?,?,?,'want','file',?)",[entryId,user,bookId,JSON.stringify(metadata),identity,now])
   await c.execute("INSERT INTO reader_uploads(id,book_id,owner_id,object_key,filename,bytes,sha256,status,created_at,expires_at) VALUES(?,?,?,?,?,?,?,'ready',?,0)",[uploadId,bookId,user,object_key,filename,bytes,hash,now])
   if(lock)await c.query("UPDATE mutation_versions SET version=version+1 WHERE scope='business'")
   committing=true
   return {entryId,bookId,uploadId}
  })
  return json(result)
 }catch(e){return errorResponse(e)}
 finally{if(stored&&!committing)await env.READER_FILES.delete(object_key).catch(()=>{})}
}
