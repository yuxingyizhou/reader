import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {digest} from './files.mjs'
import {unzipSync,strFromU8} from 'fflate'
import {withCover} from './cover-sample.mjs'
const {tables,logins,object,coverHash}=withCover(JSON.parse(readFileSync('selfhost/sample/test.json','utf8')))
const origin='http://localhost:17840'
const [upload]=tables.reader_uploads
const scope={bookId:upload.book_id,hash:upload.sha256}
let cookie=''
async function call(path,data,status=200){
 const raw=Buffer.isBuffer(data)
 const r=await fetch(origin+'/api/'+path,{method:raw?'PUT':data?'POST':'GET',
  headers:{origin,cookie,'content-type':raw?'application/epub+zip':'application/json'},
  body:raw?data:data?JSON.stringify(data):undefined})
 if(r.status!==status)throw Error(path+' status '+r.status+' '+(await r.text()).slice(0,120))
 if(r.headers.has('set-cookie'))cookie=r.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ')
 return r
}
for(const [i,{email,password,id}] of logins.entries()){
 cookie=''
 await call('auth/sign-in/email',{email,password})
 assert.equal((await (await call('session')).json()).user.id,id)
 console.log('login',i+1,'ID preserved')
 const shelf=await (await call('rpc',{method:'my_personal_shelf',args:{p_page:1,p_query:'星河'}})).json()
 assert.equal(shelf.data.total,i===0?1:0)
 const coverUrl='book-covers/entries/'+tables.shelf_entries[0].id
 if(i)await call(coverUrl,null,404)
 else assert.equal(digest(Buffer.from(await (await call(coverUrl)).arrayBuffer())),coverHash)
 const url='reader/uploads/'+upload.id+'/content'
 const stateUrl='reader/state?'+new URLSearchParams(scope)
 if(i){
  await call(url,null,404)
  await call(stateUrl,null,404)
  console.log('second account denied file and progress')
  continue
 }
 const file=await call(url)
 assert.equal(Number(file.headers.get('content-length')),upload.bytes)
 const bytes=Buffer.from(await file.arrayBuffer())
 assert.equal(digest(bytes),upload.sha256)
 assert.match(strFromU8(unzipSync(bytes)['text.xhtml']),/读到星河/)
 const state=await (await call(stateUrl)).json()
 assert.deepEqual(state.progress.value,JSON.parse(tables.reader_progress[0].value_json))
 assert.equal(state.annotations[0].value.note,'迁移笔记')
 assert.equal(state.bookmarks[0].value.excerpt,'星河')
 console.log('Chinese search, EPUB, progress, note and bookmark OK')
 if(!process.argv.includes('--read-only')){
  const {id:reserved}=await (await call('reader/uploads',{bookId:scope.bookId,filename:'测试.epub',bytes:bytes.length,sha256:scope.hash},201)).json()
  const result=await (await call('reader/uploads/'+reserved+'/body',Buffer.from(object,'base64'))).json()
  assert.equal(result.id,upload.id)
  console.log('EPUB upload and dedup OK')
 }
}
