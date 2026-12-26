import {execFileSync} from 'node:child_process'
import {createHash,randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {basename} from 'node:path'
import assert from 'node:assert/strict'

const samples=process.argv.slice(2)
assert(samples.length>=3,'Pass paths to an EPUB, a PDF and one or more MOBI files')
const random=()=>randomBytes(24).toString('hex')
const project='reader-books-'+random().slice(0,12)
const origin='http://localhost:17859'
const password=random(),email='admin@outlook.com'
const env={...process.env,DB_PASSWORD:random(),AUTH_SECRET:random(),ADMIN_BOOTSTRAP_SECRET:random(),
 APP_ORIGIN:origin,READER_WEB_PORT:'17859',READER_WEB_BIND:'127.0.0.1',NOTIFICATIONS_ENABLED:'0',READER_LAB_FIXTURES:'0'}
function compose(...args){
 return execFileSync('docker',['compose','-p',project,'-f','selfhost/compose.yaml','-f','-',...args],
  {env,input:JSON.stringify({services:{api:{image:'reader-api:android099'}}}),encoding:'utf8'})
}
const sql=q=>compose('exec','-T','db','sh','-c','MYSQL_PWD="$MYSQL_PASSWORD" mysql -ureader reader -e "$1"','sh',q)
const hash=data=>createHash('sha256').update(data).digest('hex')
let cookie=''
async function call(path,data,status=200,headers={}){
 const binary=Buffer.isBuffer(data)
 const r=await fetch(origin+'/api/'+path,{redirect:"error",method:data?'POST':'GET',headers:{origin,cookie,
  'content-type':binary?'application/octet-stream':'application/json',...headers},body:binary?data:JSON.stringify(data)})
 assert.equal(r.status,status,path+' HTTP '+r.status+(r.status!==status?' '+(await r.text()).slice(0,150):''))
 if(r.headers.has('set-cookie'))cookie=r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')
 return path.endsWith('/content')?r:r.json()
}
const sync=(cursor=0,updates=[])=>call('local/library',{cursor,updates})
try{
 compose('up','-d','--wait')
 await call('auth/setup',{email,password:'123456',newPassword:password,secret:env.ADMIN_BOOTSTRAP_SECRET})
 await call('auth/sign-in/email',{email,password})
 const uploads=[]
 for(const path of samples){
  const data=readFileSync(path),filename=basename(path),ext=filename.split('.').pop().toLowerCase()
  const upload=name=>call('local/epub',data,name===filename?200:400,{
   'x-reader-book':Buffer.from(JSON.stringify({filename:name,title:'Sample',author:'Reader',hash:hash(data),isbn:'9780306406157'})).toString('base64')})
  await upload(ext==='pdf'?'bad.mobi':'bad.pdf')
  const result=await upload(filename)
  assert.deepEqual(await upload(filename),result)
  const {uploadId,entryId,bookId}=result
  assert(uploadId&&bookId&&entryId)
  const download=await call('reader/uploads/'+uploadId+'/content')
  assert.equal(download.headers.get('content-type'),{epub:'application/epub+zip',pdf:'application/pdf',mobi:'application/x-mobipocket-ebook'}[ext])
  assert.equal(hash(await download.bytes()),hash(data))
  const key='book:'+entryId
  const snapshot=await sync()
  assert.equal(snapshot.changes.find(c=>c.key===key)?.value.filename,filename)
  if(ext!=='epub'){
   const k='epub:'+hash(bookId+':'+hash(data)).slice(0,32)
   const v={bookId,hash:hash(data),progress:0.5,sectionHref:ext+'/1',index:1,offset:23}
   const updated=await sync(snapshot.cursor,[{key:k,rev:0,value:v}])
   assert.equal(updated.results[0]?.accepted,true)
   assert.equal((await sync()).changes.find(c=>c.key===k)?.value.offset,23)
  }
  uploads.push(result)
  console.log('PASS',filename)
 }
 const {bookId,entryId}=uploads[0]
 assert.equal((await call('reader/uploads?bookId='+bookId)).total,samples.length)
 const before=await sync()
 sql("UPDATE reader_uploads SET status='pending'")
 const after=await sync(before.cursor)
 const book=s=>s.changes.find(c=>c.key==='book:'+entryId)?.value
 assert.equal(book(after).title,'Sample')
 assert(!('filename' in book(after)))
 sql("UPDATE reader_uploads SET status='ready',object_key=CONCAT('epub/missing-',id)")
 assert(!('filename' in book(await sync())))
 sql("DELETE FROM reader_uploads")
 assert(!('filename' in book(await sync())))
 console.log('PASS versions, pending, incremental removal, missing files and metadata only')
}finally{compose('down','-v')}
